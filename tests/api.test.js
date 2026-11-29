import assert from "node:assert/strict";
import test from "node:test";
import worker, { handleRequest } from "../src/index.js";

test("health endpoint returns a structured success response", async () => {
  const response = await worker.fetch(new Request("https://cloudlog.test/api/health"), {});
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.data.status, "ok");
});

test("parse endpoint accepts JSON log content and returns parsed records", async () => {
  const request = new Request("https://cloudlog.test/api/parse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      filename: "api.log",
      content: "2026-11-28 08:02:14 INFO [api] Started\nunrecognized record"
    })
  });
  const response = await worker.fetch(request, {});
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.data.persisted, false);
  assert.equal(body.data.summary.parsedCount, 2);
  assert.equal(body.data.records[0].level, "INFO");
  assert.equal(body.data.records[1].level, "UNKNOWN");
});

test("parse endpoint accepts multipart file uploads", async () => {
  const form = new FormData();
  form.append("file", new Blob(["INFO Worker started"]), "worker.txt");
  const response = await worker.fetch(new Request("https://cloudlog.test/api/parse", {
    method: "POST",
    body: form
  }), {});
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.data.filename, "worker.txt");
  assert.equal(body.data.records[0].level, "INFO");
});

test("parse endpoint reports unsupported file extensions", async () => {
  const form = new FormData();
  form.append("file", new Blob(["data"]), "records.csv");
  const response = await worker.fetch(new Request("https://cloudlog.test/api/parse", {
    method: "POST",
    body: form
  }), {});
  const body = await response.json();

  assert.equal(response.status, 415);
  assert.equal(body.success, false);
  assert.equal(body.error.code, "INVALID_FILE");
});

test("parse endpoint rejects empty files and malformed JSON", async () => {
  const emptyForm = new FormData();
  emptyForm.append("file", new Blob([""]), "empty.log");
  const emptyResponse = await worker.fetch(new Request("https://cloudlog.test/api/parse", {
    method: "POST",
    body: emptyForm
  }), {});
  assert.equal(emptyResponse.status, 400);
  assert.equal((await emptyResponse.json()).error.code, "EMPTY_FILE");

  const invalidJson = await worker.fetch(new Request("https://cloudlog.test/api/parse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{"
  }), {});
  assert.equal(invalidJson.status, 400);
  assert.equal((await invalidJson.json()).error.code, "INVALID_JSON");
});

test("unknown API routes and unsupported methods return client errors", async () => {
  const notFound = await handleRequest(new Request("https://cloudlog.test/api/missing"), {});
  const methodNotAllowed = await handleRequest(new Request("https://cloudlog.test/api/parse"), {});

  assert.equal(notFound.status, 404);
  assert.equal(methodNotAllowed.status, 405);
});

test("dataset routes report a missing D1 binding instead of simulating persistence", async () => {
  const response = await worker.fetch(new Request("https://cloudlog.test/api/datasets"), {});
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.equal(body.error.code, "DATABASE_UNAVAILABLE");
});

test("parse endpoint returns 413 for oversized uploads and excessive record counts", async () => {
  const oversized = await worker.fetch(new Request("https://cloudlog.test/api/parse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      filename: "large.log",
      content: "x".repeat(5 * 1024 * 1024 + 1)
    })
  }), {});
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error.code, "FILE_TOO_LARGE");

  const tooManyRecords = await worker.fetch(new Request("https://cloudlog.test/api/parse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      filename: "large.log",
      content: Array.from({ length: 1001 }, (_, index) => `INFO record ${index}`).join("\n")
    })
  }), {});
  assert.equal(tooManyRecords.status, 413);
  assert.equal((await tooManyRecords.json()).error.code, "TOO_MANY_RECORDS");
});
