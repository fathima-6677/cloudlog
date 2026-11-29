import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const baseUrl = process.env.CLOUDLOG_URL || "http://127.0.0.1:8787";
const createdDatasetIds = [];

async function request(path, options) {
  let response;
  try {
    response = await fetch(new URL(path, baseUrl), options);
  } catch (error) {
    throw new Error(`Could not reach ${baseUrl}. Start the local Worker with "npm run dev" first. ${error.message}`);
  }
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`${path} returned a non-JSON response (HTTP ${response.status}).`);
  }
  return { response, body };
}

async function upload(filename, content) {
  const form = new FormData();
  form.append("file", new Blob([content]), filename);
  return request("/api/datasets", { method: "POST", body: form });
}

async function deleteCreatedDatasets() {
  for (const id of createdDatasetIds) {
    await fetch(new URL(`/api/datasets/${id}`, baseUrl), { method: "DELETE" });
  }
}

function makePrimaryDataset() {
  const lines = [];
  for (let index = 0; index < 100; index += 1) {
    const hour = String(7 + Math.floor(index / 34)).padStart(2, "0");
    const minute = String(index % 60).padStart(2, "0");
    lines.push(`2026-11-28 ${hour}:${minute}:00 INFO [api] Routine request ${index}`);
  }
  lines.push(
    "2026-11-28 10:01:00 ERROR [database] Connection timed out request 123",
    "2026-11-28 10:02:00 ERROR [database] Connection timed out request 456",
    "2026-11-28 10:03:00 ERROR [database] Connection timed out request 789",
    "2026-11-28 10:04:00 WARN [cache] Cache is slow",
    "2026-11-28 10:05:00 WARN [cache] Cache is slow",
    "2026-11-28 10:06:00 CRITICAL [database] Primary unavailable",
    "2026-11-28 10:07:00 CRITICAL [database] Replica unavailable"
  );
  return lines.join("\n");
}

async function run() {
  const health = await request("/api/health");
  assert.equal(health.response.status, 200);
  assert.equal(health.body.data.status, "ok");

  const initialList = await request("/api/datasets");
  assert.equal(initialList.response.status, 200);
  assert.ok(Array.isArray(initialList.body.data.datasets));

  const filename = `integration-${randomUUID()}.log`;
  const created = await upload(filename, makePrimaryDataset());
  assert.equal(created.response.status, 201);
  const dataset = created.body.data.dataset;
  createdDatasetIds.push(dataset.id);
  assert.equal(dataset.parsedCount, 107);

  const listed = await request("/api/datasets");
  assert.ok(listed.body.data.datasets.some((item) => item.id === dataset.id));

  const detail = await request(`/api/datasets/${dataset.id}`);
  assert.equal(detail.response.status, 200);
  assert.equal(detail.body.data.dataset.filename, filename);

  const stats = await request(`/api/datasets/${dataset.id}/stats`);
  assert.equal(stats.body.data.totalRecords, 107);
  assert.equal(stats.body.data.byLevel.INFO, 100);
  assert.equal(stats.body.data.byLevel.ERROR, 3);
  assert.equal(stats.body.data.byLevel.WARN, 2);
  assert.equal(stats.body.data.byLevel.CRITICAL, 2);

  const firstPage = await request(`/api/datasets/${dataset.id}/logs?limit=100&offset=0`);
  const secondPage = await request(`/api/datasets/${dataset.id}/logs?limit=100&offset=100`);
  assert.equal(firstPage.body.data.records.length, 100);
  assert.equal(firstPage.body.data.total, 107);
  assert.equal(secondPage.body.data.records.length, 7);

  const filteredLogs = await request(
    `/api/datasets/${dataset.id}/logs?level=ERROR&q=timed%20out&from=2026-11-28&to=2026-11-28`
  );
  assert.equal(filteredLogs.body.data.total, 3);

  const filteredStats = await request(
    `/api/datasets/${dataset.id}/stats?level=ERROR&q=timed%20out`
  );
  assert.equal(filteredStats.body.data.totalRecords, 3);

  const errors = await request(`/api/datasets/${dataset.id}/errors`);
  assert.equal(errors.body.data.repeatedErrors[0].count, 3);
  assert.equal(errors.body.data.commonWarnings[0].count, 2);
  assert.equal(errors.body.data.criticalCount, 2);

  const timeline = await request(`/api/datasets/${dataset.id}/timeline`);
  assert.ok(timeline.body.data.buckets.length >= 4);
  assert.equal(timeline.body.data.untimedCount, 0);

  const anomalies = await request(`/api/datasets/${dataset.id}/anomalies`);
  const anomalyRules = anomalies.body.data.anomalies.map((item) => item.rule);
  assert.ok(anomalyRules.includes("repeated-error"));
  assert.ok(anomalyRules.includes("critical-volume"));

  const isolated = await upload(`isolation-${randomUUID()}.txt`, "legacy unrecognized record");
  assert.equal(isolated.response.status, 201);
  createdDatasetIds.push(isolated.body.data.dataset.id);
  assert.equal(isolated.body.data.dataset.unknownCount, 1);
  const isolatedLogs = await request(`/api/datasets/${isolated.body.data.dataset.id}/logs`);
  assert.equal(isolatedLogs.body.data.total, 1);
  assert.equal(isolatedLogs.body.data.records[0].level, "UNKNOWN");
  assert.equal(firstPage.body.data.total, 107);

  const invalidFile = await upload("not-a-log.csv", "content");
  assert.equal(invalidFile.response.status, 415);
  assert.equal(invalidFile.body.error.code, "INVALID_FILE");

  const emptyFile = await upload("empty.log", "");
  assert.equal(emptyFile.response.status, 400);
  assert.equal(emptyFile.body.error.code, "EMPTY_FILE");

  const tooManyRecords = await request("/api/parse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      filename: "too-many.log",
      content: Array.from({ length: 1001 }, (_, index) => `INFO line ${index}`).join("\n")
    })
  });
  assert.equal(tooManyRecords.response.status, 413);
  assert.equal(tooManyRecords.body.error.code, "TOO_MANY_RECORDS");

  const badFilter = await request(`/api/datasets/${dataset.id}/logs?level=NOTICE`);
  assert.equal(badFilter.response.status, 400);
  assert.equal(badFilter.body.error.code, "INVALID_LEVEL");

  const deleted = await request(`/api/datasets/${dataset.id}`, { method: "DELETE" });
  assert.equal(deleted.response.status, 200);
  createdDatasetIds.splice(createdDatasetIds.indexOf(dataset.id), 1);
  const missing = await request(`/api/datasets/${dataset.id}/logs`);
  assert.equal(missing.response.status, 404);
  assert.equal(missing.body.error.code, "DATASET_NOT_FOUND");

  console.log("PASS local Worker/D1 integration: upload, persistence, isolation, stats, paging, filters, analytics, validation and deletion.");
}

try {
  await run();
} finally {
  await deleteCreatedDatasets();
}
