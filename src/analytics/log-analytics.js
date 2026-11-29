const LEVELS = ["DEBUG", "INFO", "WARN", "ERROR", "CRITICAL", "UNKNOWN"];
const ERROR_LEVELS = new Set(["ERROR", "CRITICAL"]);

export function normalizeMessage(message) {
  return String(message || "")
    .toLowerCase()
    .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "<ip>")
    .replace(/\b0x[0-9a-f]+\b/gi, "<hex>")
    .replace(/\b[0-9a-f]{8,}\b/gi, "<hex>")
    .replace(/\b\d+\b/g, "<n>")
    .replace(/\s+/g, " ")
    .trim();
}

function aggregateGroups(records, levels) {
  const groups = new Map();
  for (const record of records) {
    if (!levels.has(record.level)) continue;
    const normalized = normalizeMessage(record.message);
    if (!normalized) continue;

    let group = groups.get(normalized);
    if (!group) {
      group = {
        normalizedMessage: normalized,
        message: record.message,
        count: 0,
        levelCounts: {},
        firstSeen: record.timestamp || null,
        lastSeen: record.timestamp || null
      };
      groups.set(normalized, group);
    }

    group.count += 1;
    group.levelCounts[record.level] = (group.levelCounts[record.level] || 0) + 1;
    if (record.timestamp && (!group.firstSeen || record.timestamp < group.firstSeen)) {
      group.firstSeen = record.timestamp;
    }
    if (record.timestamp && (!group.lastSeen || record.timestamp > group.lastSeen)) {
      group.lastSeen = record.timestamp;
    }
  }

  return [...groups.values()].sort((left, right) =>
    right.count - left.count || left.message.localeCompare(right.message)
  );
}

export function summarizeErrors(records) {
  const repeatedErrors = aggregateGroups(records, ERROR_LEVELS)
    .filter((group) => group.count > 1)
    .slice(0, 20);
  const commonWarnings = aggregateGroups(records, new Set(["WARN"])).slice(0, 20);
  const criticalRecords = records.filter((record) => record.level === "CRITICAL");
  const criticalEvents = criticalRecords
    .sort((left, right) => (right.timestamp || "").localeCompare(left.timestamp || ""))
    .slice(0, 50)
    .map((record) => ({
      timestamp: record.timestamp,
      source: record.source,
      message: record.message,
      lineNumber: record.lineNumber
    }));

  return {
    errorCount: records.filter((record) => record.level === "ERROR").length,
    criticalCount: criticalRecords.length,
    warningCount: records.filter((record) => record.level === "WARN").length,
    repeatedErrors,
    commonWarnings,
    criticalEvents
  };
}

function toUtcHour(value) {
  if (!value) return null;
  let normalized = value.includes("T") ? value : value.replace(" ", "T");
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized)) normalized += "Z";
  const parsed = new Date(normalized);
  if (!Number.isFinite(parsed.getTime())) return null;
  return `${parsed.toISOString().slice(0, 13)}:00:00Z`;
}

export function buildTimeline(records) {
  const buckets = new Map();
  let untimedCount = 0;

  for (const record of records) {
    const hour = toUtcHour(record.timestamp);
    if (!hour) {
      untimedCount += 1;
      continue;
    }

    let bucket = buckets.get(hour);
    if (!bucket) {
      bucket = {
        hour,
        total: 0,
        errorCount: 0,
        criticalCount: 0,
        byLevel: Object.fromEntries(LEVELS.map((level) => [level, 0]))
      };
      buckets.set(hour, bucket);
    }

    bucket.total += 1;
    bucket.byLevel[record.level] = (bucket.byLevel[record.level] || 0) + 1;
    if (record.level === "ERROR") bucket.errorCount += 1;
    if (record.level === "CRITICAL") bucket.criticalCount += 1;
  }

  return {
    buckets: [...buckets.values()].sort((left, right) => left.hour.localeCompare(right.hour)),
    untimedCount
  };
}

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function detectAnomalies(records) {
  const findings = [];
  const total = records.length;
  const errorCount = records.filter((record) => record.level === "ERROR").length;
  const criticalCount = records.filter((record) => record.level === "CRITICAL").length;
  const errorPercentage = total ? (100 * errorCount) / total : 0;

  for (const group of aggregateGroups(records, ERROR_LEVELS).filter((item) => item.count >= 2).slice(0, 5)) {
    findings.push({
      rule: "repeated-error",
      severity: group.count >= 5 ? "high" : "medium",
      title: "Repeated error message",
      description: `"${group.message}" appears ${group.count} times.`,
      count: group.count
    });
  }

  if (total >= 5 && errorPercentage >= 25) {
    findings.push({
      rule: "error-percentage",
      severity: errorPercentage >= 40 ? "high" : "medium",
      title: "Elevated error percentage",
      description: `${errorPercentage.toFixed(1)}% of records are ERROR level; the alert threshold is 25% with at least 5 records.`,
      value: Number(errorPercentage.toFixed(1))
    });
  }

  if (criticalCount >= 2) {
    findings.push({
      rule: "critical-volume",
      severity: "high",
      title: "Multiple critical events",
      description: `${criticalCount} CRITICAL records were found; the alert threshold is 2.`,
      count: criticalCount
    });
  }

  const timeline = buildTimeline(records).buckets;
  for (let index = 3; index < timeline.length; index += 1) {
    const current = timeline[index];
    const previous = timeline.slice(index - 3, index);
    const averageLogs = average(previous.map((bucket) => bucket.total));
    const averageErrors = average(previous.map((bucket) => bucket.errorCount));

    if (current.total >= 5 && current.total >= averageLogs * 3) {
      findings.push({
        rule: "log-volume-spike",
        severity: "medium",
        title: "Log volume spike",
        description: `${current.total} records in ${current.hour}, at least 3x the previous three populated hourly buckets (average ${averageLogs.toFixed(1)}).`,
        hour: current.hour,
        count: current.total
      });
    }

    if (current.errorCount >= 3 && current.errorCount >= averageErrors * 3) {
      findings.push({
        rule: "error-frequency-spike",
        severity: "high",
        title: "Error frequency spike",
        description: `${current.errorCount} errors in ${current.hour}, at least 3x the previous three populated hourly buckets (average ${averageErrors.toFixed(1)}).`,
        hour: current.hour,
        count: current.errorCount
      });
    }
  }

  const severityOrder = { high: 0, medium: 1, low: 2 };
  findings.sort((left, right) =>
    severityOrder[left.severity] - severityOrder[right.severity]
    || left.rule.localeCompare(right.rule)
    || (right.count || 0) - (left.count || 0)
  );

  return findings.slice(0, 20);
}
