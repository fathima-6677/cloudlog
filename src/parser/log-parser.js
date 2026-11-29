export const SUPPORTED_LEVELS = [
  "DEBUG",
  "INFO",
  "WARN",
  "ERROR",
  "CRITICAL",
  "UNKNOWN"
];

export function validateLogFile(filename, sizeBytes) {
  if (typeof filename !== "string" || !/\.(log|txt)$/i.test(filename)) {
    return { valid: false, code: "INVALID_FILE", message: "Only .log and .txt files are supported." };
  }

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { valid: false, code: "EMPTY_FILE", message: "The selected file is empty." };
  }

  if (sizeBytes > 5 * 1024 * 1024) {
    return {
      valid: false,
      code: "FILE_TOO_LARGE",
      message: "Log files must be 5 MB or smaller."
    };
  }

  return { valid: true };
}

export function normalizeLogLevel(value) {
  if (typeof value !== "string") return "UNKNOWN";

  const level = value.trim().toUpperCase();
  if (level === "WARNING") return "WARN";
  if (["DEBUG", "INFO", "WARN", "ERROR", "CRITICAL"].includes(level)) return level;
  return "UNKNOWN";
}

function looksLikeTimestamp(value) {
  return /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(value);
}

function parseBracketedLine(line) {
  const bracketMatch = line.match(/^(?:\[([^\]]+)\]\s*)+/);
  if (!bracketMatch) return null;

  const brackets = [...line.matchAll(/\[([^\]]*)\]/g)].map((match) => match[1].trim());
  let cursor = bracketMatch[0].length;
  let rest = line.slice(cursor).trim();
  let timestamp = null;
  let level = "UNKNOWN";
  let source = null;

  if (brackets.length > 0 && looksLikeTimestamp(brackets[0])) {
    timestamp = brackets.shift();
  }

  if (brackets.length > 0) {
    const normalized = normalizeLogLevel(brackets[0]);
    if (normalized !== "UNKNOWN") {
      level = normalized;
      brackets.shift();
    } else {
      source = brackets.shift();
    }
  }

  if (brackets.length > 0) {
    if (source === null) {
      source = brackets.shift();
    } else {
      const normalized = normalizeLogLevel(brackets[0]);
      if (normalized !== "UNKNOWN" && level === "UNKNOWN") {
        level = normalized;
        brackets.shift();
      }
    }
  }

  if (!timestamp && rest) {
    const timestampPrefix = rest.match(/^(\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(.+)$/);
    if (timestampPrefix) {
      timestamp = timestampPrefix[1].replace("T", " ");
      rest = timestampPrefix[2];
    }
  }

  return {
    timestamp,
    level,
    source,
    message: rest || line.trim()
  };
}

function parseStandardLine(line) {
  const match = line.match(
    /^(\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(DEBUG|INFO|WARN(?:ING)?|ERROR|CRITICAL)\b(?:\s+\[([^\]]+)])?\s*(.*)$/i
  );

  if (!match) return null;

  return {
    timestamp: match[1].replace("T", " "),
    level: normalizeLogLevel(match[2]),
    source: match[3]?.trim() || null,
    message: match[4]?.trim() || line.trim()
  };
}

function parseLevelFirstLine(line) {
  const match = line.match(/^(DEBUG|INFO|WARN(?:ING)?|ERROR|CRITICAL)\b(?:\s+\[([^\]]+)])?(?:\s+|:\s*)(.*)$/i);
  if (!match) return null;

  return {
    timestamp: null,
    level: normalizeLogLevel(match[1]),
    source: match[2]?.trim() || null,
    message: match[3]?.trim() || line.trim()
  };
}

export function parseLogText(text, options = {}) {
  if (typeof text !== "string") {
    throw new TypeError("Log content must be a string.");
  }
  if (options.maxRecords !== undefined &&
      (!Number.isSafeInteger(options.maxRecords) || options.maxRecords < 1)) {
    throw new TypeError("maxRecords must be a positive safe integer.");
  }

  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const records = [];
  let blankLineCount = 0;
  let unknownCount = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index];
    if (!rawLine.trim()) {
      blankLineCount += 1;
      continue;
    }
    if (options.maxRecords !== undefined && records.length >= options.maxRecords) {
      const error = new RangeError(`Log content exceeds the ${options.maxRecords}-record limit.`);
      error.code = "TOO_MANY_RECORDS";
      throw error;
    }

    const line = rawLine.trim();
    let parsed = parseStandardLine(line)
      || parseBracketedLine(line)
      || parseLevelFirstLine(line);

    if (!parsed) {
      parsed = {
        timestamp: null,
        level: "UNKNOWN",
        source: null,
        message: line
      };
    }

    if (parsed.level === "UNKNOWN") unknownCount += 1;

    records.push({
      lineNumber: index + 1,
      timestamp: parsed.timestamp,
      level: parsed.level,
      source: parsed.source,
      message: parsed.message,
      rawLine
    });
  }

  return {
    records,
    summary: {
      lineCount: lines.length,
      parsedCount: records.length,
      blankLineCount,
      unknownCount
    }
  };
}
