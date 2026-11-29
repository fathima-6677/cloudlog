import { parseLogText, validateLogFile } from "./parser/log-parser.js";
import {
  buildTimeline,
  detectAnomalies,
  summarizeErrors
} from "./analytics/log-analytics.js";
import {
  findDataset,
  findAnalyticsRecords,
  findDatasets,
  findLogs,
  insertDataset,
  removeDataset
} from "./database/repository.js";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_RECORDS_PER_DATASET = 1000;
const MAX_LOG_LINE_BYTES = 512 * 1024;
const MAX_PAGE_SIZE = 100;
const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS
  });
}

function success(data, status = 200) {
  return jsonResponse(status, { success: true, data });
}

function failure(status, code, message) {
  return jsonResponse(status, {
    success: false,
    error: { code, message }
  });
}

function validationStatus(code) {
  if (code === "INVALID_FILE") return 415;
  if (code === "FILE_TOO_LARGE") return 413;
  return 400;
}

async function parseFileUpload(request) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("multipart/form-data")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Upload a file using multipart/form-data.");
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError(400, "INVALID_MULTIPART_BODY", "The multipart upload could not be read.");
  }

  const file = form.get("file");
  if (!file || typeof file !== "object" || typeof file.text !== "function") {
    throw new ApiError(400, "FILE_REQUIRED", "Provide a log file in the 'file' form field.");
  }

  const validation = validateLogFile(file.name, file.size);
  if (!validation.valid) {
    throw new ApiError(validationStatus(validation.code), validation.code, validation.message);
  }

  const content = await file.text();
  if (new TextEncoder().encode(content).byteLength > MAX_FILE_SIZE) {
    throw new ApiError(413, "FILE_TOO_LARGE", "Log files must be 5 MB or smaller.");
  }
  if (!content.trim()) {
    throw new ApiError(400, "EMPTY_FILE", "The selected file contains no log records.");
  }

  return {
    filename: file.name,
    content
  };
}

async function parseJsonUpload(request) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send JSON with the application/json content type.");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "INVALID_JSON", "The request body must be valid JSON.");
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "INVALID_BODY", "The request body must be a JSON object.");
  }

  if (typeof body.filename !== "string" || typeof body.content !== "string") {
    throw new ApiError(400, "INVALID_BODY", "Provide string values for 'filename' and 'content'.");
  }

  const contentSize = new TextEncoder().encode(body.content).byteLength;
  const validation = validateLogFile(body.filename, contentSize);
  if (!validation.valid) {
    throw new ApiError(validationStatus(validation.code), validation.code, validation.message);
  }
  if (contentSize > MAX_FILE_SIZE) {
    throw new ApiError(413, "FILE_TOO_LARGE", "Log files must be 5 MB or smaller.");
  }
  if (!body.content.trim()) {
    throw new ApiError(400, "EMPTY_FILE", "The selected file contains no log records.");
  }

  return {
    filename: body.filename,
    content: body.content
  };
}

async function parseRequest(request) {
  const contentType = request.headers.get("content-type")?.toLowerCase() || "";
  const upload = contentType.includes("multipart/form-data")
    ? await parseFileUpload(request)
    : await parseJsonUpload(request);
  const parsed = parseUploadContent(upload.content);

  return success({
    filename: upload.filename,
    persisted: false,
    summary: parsed.summary,
    records: parsed.records
  }, 201);
}

function parseUploadContent(content) {
  let parsed;
  try {
    parsed = parseLogText(content, { maxRecords: MAX_RECORDS_PER_DATASET });
  } catch (error) {
    if (error instanceof RangeError && error.code === "TOO_MANY_RECORDS") {
      throw new ApiError(
        413,
        "TOO_MANY_RECORDS",
        `A file can contain at most ${MAX_RECORDS_PER_DATASET} non-empty records.`
      );
    }
    throw error;
  }

  const encoder = new TextEncoder();
  if (parsed.records.some((record) => encoder.encode(record.rawLine).byteLength > MAX_LOG_LINE_BYTES)) {
    throw new ApiError(413, "LINE_TOO_LARGE", "Each log line must be 512 KiB or smaller.");
  }

  return parsed;
}

function getDatabase(env) {
  if (!env?.DB) {
    throw new ApiError(503, "DATABASE_UNAVAILABLE", "The D1 database binding is not configured.");
  }
  return env.DB;
}

async function getUpload(request) {
  const contentType = request.headers.get("content-type")?.toLowerCase() || "";
  const upload = contentType.includes("multipart/form-data")
    ? await parseFileUpload(request)
    : await parseJsonUpload(request);
  const parsed = parseUploadContent(upload.content);

  return {
    filename: upload.filename,
    originalSizeBytes: new TextEncoder().encode(upload.content).byteLength,
    parsed
  };
}

function parseIntegerParameter(value, defaultValue, maximum) {
  if (value === null) return defaultValue;
  if (!/^\d+$/.test(value)) {
    throw new ApiError(400, "INVALID_QUERY", "Pagination values must be non-negative integers.");
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new ApiError(400, "INVALID_QUERY", `Pagination values cannot exceed ${maximum}.`);
  }
  return parsed;
}

function parseDateParameter(value) {
  if (value === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(400, "INVALID_DATE", "Date filters must use YYYY-MM-DD.");
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ApiError(400, "INVALID_DATE", "The date filter is not a valid calendar date.");
  }
  return value;
}

function nextCalendarDay(date) {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

function parseLogFilters(url) {
  const levelParam = url.searchParams.get("level");
  let level = null;
  if (levelParam !== null) {
    level = levelParam.toUpperCase();
    if (level === "WARNING") level = "WARN";
    if (!["DEBUG", "INFO", "WARN", "ERROR", "CRITICAL", "UNKNOWN"].includes(level)) {
      throw new ApiError(400, "INVALID_LEVEL", "The requested log level is not supported.");
    }
  }

  const query = url.searchParams.get("q")?.trim() || null;
  if (query && query.length > 200) {
    throw new ApiError(400, "INVALID_QUERY", "Search terms must be 200 characters or fewer.");
  }

  const from = parseDateParameter(url.searchParams.get("from"));
  const to = parseDateParameter(url.searchParams.get("to"));
  if (from && to && from > to) {
    throw new ApiError(400, "INVALID_DATE_RANGE", "The 'from' date must be on or before the 'to' date.");
  }

  return {
    level,
    query,
    from,
    toNextDay: to ? nextCalendarDay(to) : null,
    limit: parseIntegerParameter(url.searchParams.get("limit"), 50, MAX_PAGE_SIZE),
    offset: parseIntegerParameter(url.searchParams.get("offset"), 0, 50000)
  };
}

function datasetPath(pathname) {
  const match = pathname.match(/^\/api\/datasets\/([A-Za-z0-9_-]+)(?:\/(logs|stats|errors|timeline|anomalies))?$/);
  return match ? { id: match[1], resource: match[2] || null } : null;
}

async function routeDatasets(request, env, url) {
  const db = getDatabase(env);

  if (url.pathname === "/api/datasets") {
    if (request.method === "GET") {
      return success({ datasets: await findDatasets(db) });
    }
    if (request.method === "POST") {
      const upload = await getUpload(request);
      const dataset = await insertDataset(db, {
        filename: upload.filename,
        originalSizeBytes: upload.originalSizeBytes,
        summary: upload.parsed.summary,
        records: upload.parsed.records
      });
      return success({ dataset }, 201);
    }
    return failure(405, "METHOD_NOT_ALLOWED", "Use GET or POST for this endpoint.");
  }

  const path = datasetPath(url.pathname);
  if (!path) {
    return failure(404, "NOT_FOUND", "The requested API endpoint does not exist.");
  }

  if (path.resource === "logs") {
    if (request.method !== "GET") {
      return failure(405, "METHOD_NOT_ALLOWED", "Use GET for this endpoint.");
    }
    if (!(await findDataset(db, path.id))) {
      throw new ApiError(404, "DATASET_NOT_FOUND", "The requested dataset does not exist.");
    }
    return success(await findLogs(db, path.id, parseLogFilters(url)));
  }

  if (path.resource === "stats") {
    if (request.method !== "GET") {
      return failure(405, "METHOD_NOT_ALLOWED", "Use GET for this endpoint.");
    }
    if (!(await findDataset(db, path.id))) {
      throw new ApiError(404, "DATASET_NOT_FOUND", "The requested dataset does not exist.");
    }
    const records = await findAnalyticsRecords(db, path.id, parseLogFilters(url));
    const byLevel = { DEBUG: 0, INFO: 0, WARN: 0, ERROR: 0, CRITICAL: 0, UNKNOWN: 0 };
    records.forEach((record) => {
      byLevel[record.level] = (byLevel[record.level] || 0) + 1;
    });
    const totalRecords = records.length;
    return success({
      totalRecords,
      byLevel,
      errorPercentage: totalRecords ? (100 * byLevel.ERROR) / totalRecords : 0,
      criticalPercentage: totalRecords ? (100 * byLevel.CRITICAL) / totalRecords : 0
    });
  }

  if (["errors", "timeline", "anomalies"].includes(path.resource)) {
    if (request.method !== "GET") {
      return failure(405, "METHOD_NOT_ALLOWED", "Use GET for this endpoint.");
    }
    if (!(await findDataset(db, path.id))) {
      throw new ApiError(404, "DATASET_NOT_FOUND", "The requested dataset does not exist.");
    }
    const records = await findAnalyticsRecords(db, path.id, parseLogFilters(url));

    if (path.resource === "errors") return success(summarizeErrors(records));
    if (path.resource === "timeline") return success(buildTimeline(records));
    return success({ anomalies: detectAnomalies(records) });
  }

  if (request.method === "GET") {
    const dataset = await findDataset(db, path.id);
    if (!dataset) {
      throw new ApiError(404, "DATASET_NOT_FOUND", "The requested dataset does not exist.");
    }
    return success({ dataset });
  }

  if (request.method === "DELETE") {
    const deleted = await removeDataset(db, path.id);
    if (!deleted) {
      throw new ApiError(404, "DATASET_NOT_FOUND", "The requested dataset does not exist.");
    }
    return success({ id: path.id, deleted: true });
  }

  return failure(405, "METHOD_NOT_ALLOWED", "Use GET or DELETE for this endpoint.");
}

async function routeApi(request, env, url) {
  if (url.pathname === "/api/health") {
    if (request.method !== "GET") {
      return failure(405, "METHOD_NOT_ALLOWED", "Use GET for this endpoint.");
    }
    return success({ status: "ok", service: "CloudLog API" });
  }

  if (url.pathname === "/api/parse") {
    if (request.method !== "POST") {
      return failure(405, "METHOD_NOT_ALLOWED", "Use POST for this endpoint.");
    }
    return parseRequest(request);
  }

  if (url.pathname === "/api/datasets" || url.pathname.startsWith("/api/datasets/")) {
    return routeDatasets(request, env, url);
  }

  return failure(404, "NOT_FOUND", "The requested API endpoint does not exist.");
}

export async function handleRequest(request, env) {
  const url = new URL(request.url);

  if (url.pathname.startsWith("/api/")) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          allow: "GET, POST, OPTIONS",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "content-type"
        }
      });
    }

    try {
      return await routeApi(request, env, url);
    } catch (error) {
      if (error instanceof ApiError) {
        return failure(error.status, error.code, error.message);
      }

      console.error("CloudLog API request failed", error);
      return failure(500, "INTERNAL_ERROR", "An unexpected server error occurred.");
    }
  }

  if (!env?.ASSETS) {
    return failure(404, "NOT_FOUND", "The requested resource does not exist.");
  }
  return env.ASSETS.fetch(request);
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  }
};
