import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  normalizeLogLevel,
  parseLogText,
  validateLogFile
} from "../src/parser/log-parser.js";

test("validates supported log file types and empty files", () => {
  assert.equal(validateLogFile("server.log", 1024).valid, true);
  assert.equal(validateLogFile("server.txt", 1024).valid, true);
  assert.equal(validateLogFile("server.csv", 1024).code, "INVALID_FILE");
  assert.equal(validateLogFile("server.log", 0).code, "EMPTY_FILE");
  assert.equal(validateLogFile("server.log", 5 * 1024 * 1024 + 1).code, "FILE_TOO_LARGE");
});

test("normalizes warning aliases and rejects unknown levels", () => {
  assert.equal(normalizeLogLevel("WARNING"), "WARN");
  assert.equal(normalizeLogLevel("error"), "ERROR");
  assert.equal(normalizeLogLevel("NOTICE"), "UNKNOWN");
});

test("parses standard, ISO, bracketed and level-first formats", async () => {
  const text = await readFile(new URL("./fixtures/valid.log", import.meta.url), "utf8");
  const result = parseLogText(text);

  assert.equal(result.records.length, 5);
  assert.equal(result.records[0].timestamp, "2026-11-28 08:02:14");
  assert.equal(result.records[0].level, "INFO");
  assert.equal(result.records[0].source, "api-server");
  assert.equal(result.records[1].level, "WARN");
  assert.equal(result.records[2].timestamp, "2026-11-28 08:10:02Z");
  assert.equal(result.records[3].level, "CRITICAL");
  assert.equal(result.records[3].source, "database");
  assert.equal(result.records[4].level, "DEBUG");
  assert.equal(result.records[4].source, "worker");
});

test("preserves malformed lines as UNKNOWN records", async () => {
  const text = await readFile(new URL("./fixtures/malformed.log", import.meta.url), "utf8");
  const result = parseLogText(text);

  assert.equal(result.records.length, 3);
  assert.equal(result.records[0].level, "UNKNOWN");
  assert.equal(result.records[1].level, "UNKNOWN");
  assert.equal(result.records[2].level, "UNKNOWN");
  assert.equal(result.summary.unknownCount, 3);
});

test("handles empty text without creating records", async () => {
  const text = await readFile(new URL("./fixtures/empty.log", import.meta.url), "utf8");
  const result = parseLogText(text);

  assert.equal(result.records.length, 0);
  assert.equal(result.summary.parsedCount, 0);
  assert.equal(result.summary.blankLineCount, 1);
});

test("enforces a caller-provided record limit while parsing", () => {
  assert.throws(
    () => parseLogText("INFO first\nINFO second", { maxRecords: 1 }),
    (error) => error.code === "TOO_MANY_RECORDS"
  );
});
