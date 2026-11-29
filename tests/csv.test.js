import assert from "node:assert/strict";
import test from "node:test";
import { buildLogCsv } from "../public/js/csv.js";

test("exports quoted log fields and escapes commas, quotes and line breaks", () => {
  const csv = buildLogCsv([{
    timestamp: "2026-11-28 08:02:14",
    level: "ERROR",
    source: "api,worker",
    message: 'Unexpected "quoted"\nmessage'
  }]);

  assert.equal(
    csv,
    '"Timestamp","Level","Source","Message"\r\n"2026-11-28 08:02:14","ERROR","api,worker","Unexpected ""quoted""\nmessage"'
  );
});

test("prefixes spreadsheet formula values and handles missing fields", () => {
  const csv = buildLogCsv([
    { timestamp: null, level: "INFO", source: null, message: "=1+1" },
    { timestamp: "", level: "WARN", source: "", message: "@SUM(A1:A2)" }
  ]);

  assert.equal(
    csv,
    '"Timestamp","Level","Source","Message"\r\n"","INFO","","\'=1+1"\r\n"","WARN","","\'@SUM(A1:A2)"'
  );
});

test("exports only the header for an empty result set", () => {
  assert.equal(buildLogCsv([]), '"Timestamp","Level","Source","Message"');
});
