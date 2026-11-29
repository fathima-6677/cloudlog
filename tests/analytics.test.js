import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTimeline,
  detectAnomalies,
  normalizeMessage,
  summarizeErrors
} from "../src/analytics/log-analytics.js";

test("normalizes variable numbers, IP addresses and UUIDs", () => {
  const first = normalizeMessage(
    "Request 123 failed for 10.0.0.1, trace 550e8400-e29b-41d4-a716-446655440000"
  );
  const second = normalizeMessage(
    "Request 999 failed for 10.2.3.4, trace 2c1f04d3-68e9-4c48-9e83-27b4f710cc12"
  );

  assert.equal(first, second);
});

test("groups repeated errors and reports common warnings and critical records", () => {
  const records = [
    { timestamp: "2026-11-28 10:00:00", level: "ERROR", source: "api", message: "Request 100 failed" },
    { timestamp: "2026-11-28 10:01:00", level: "ERROR", source: "api", message: "Request 200 failed" },
    { timestamp: "2026-11-28 10:02:00", level: "WARN", source: "cache", message: "Cache is slow" },
    { timestamp: "2026-11-28 10:03:00", level: "WARN", source: "cache", message: "Cache is slow" },
    { timestamp: "2026-11-28 10:04:00", level: "CRITICAL", source: "db", message: "Primary unavailable", lineNumber: 5 }
  ];

  const result = summarizeErrors(records);
  assert.equal(result.errorCount, 2);
  assert.equal(result.criticalCount, 1);
  assert.equal(result.warningCount, 2);
  assert.equal(result.repeatedErrors[0].count, 2);
  assert.equal(result.commonWarnings[0].count, 2);
  assert.equal(result.criticalEvents[0].message, "Primary unavailable");
});

test("builds ordered UTC hourly buckets and counts untimed records", () => {
  const result = buildTimeline([
    { timestamp: "2026-11-28 11:15:00", level: "ERROR" },
    { timestamp: "2026-11-28T10:45:00Z", level: "INFO" },
    { timestamp: null, level: "DEBUG" }
  ]);

  assert.equal(result.buckets.length, 2);
  assert.equal(result.buckets[0].hour, "2026-11-28T10:00:00Z");
  assert.equal(result.buckets[1].errorCount, 1);
  assert.equal(result.untimedCount, 1);
});

test("detects repeated errors, elevated error rates, critical volume, and hourly spikes", () => {
  const records = [
    { timestamp: "2026-11-28 07:10:00", level: "INFO", message: "healthy" },
    { timestamp: "2026-11-28 08:10:00", level: "INFO", message: "healthy" },
    { timestamp: "2026-11-28 09:10:00", level: "INFO", message: "healthy" },
    { timestamp: "2026-11-28 10:01:00", level: "ERROR", message: "Connection failed" },
    { timestamp: "2026-11-28 10:02:00", level: "ERROR", message: "Connection failed" },
    { timestamp: "2026-11-28 10:03:00", level: "ERROR", message: "Connection failed" },
    { timestamp: "2026-11-28 10:04:00", level: "INFO", message: "retry started" },
    { timestamp: "2026-11-28 10:05:00", level: "INFO", message: "retry completed" },
    { timestamp: "2026-11-28 10:06:00", level: "CRITICAL", message: "Primary unavailable" },
    { timestamp: "2026-11-28 10:07:00", level: "CRITICAL", message: "Replica unavailable" }
  ];

  const rules = detectAnomalies(records).map((finding) => finding.rule);
  assert.ok(rules.includes("repeated-error"));
  assert.ok(rules.includes("error-percentage"));
  assert.ok(rules.includes("critical-volume"));
  assert.ok(rules.includes("log-volume-spike"));
  assert.ok(rules.includes("error-frequency-spike"));
});

test("returns no anomaly alerts for an empty dataset", () => {
  assert.deepEqual(detectAnomalies([]), []);
});
