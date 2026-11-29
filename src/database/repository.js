const INSERT_CHUNK_SIZE = 12;

function rowToDataset(row) {
  return {
    id: row.id,
    filename: row.filename,
    originalSizeBytes: row.original_size_bytes,
    lineCount: row.line_count,
    parsedCount: row.parsed_count,
    unknownCount: row.unknown_count,
    createdAt: row.created_at
  };
}

export async function insertDataset(db, dataset) {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const statements = [
    db.prepare(
      `INSERT INTO datasets
        (id, filename, original_size_bytes, line_count, parsed_count, unknown_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id,
      dataset.filename,
      dataset.originalSizeBytes,
      dataset.summary.lineCount,
      dataset.summary.parsedCount,
      dataset.summary.unknownCount,
      createdAt
    )
  ];

  for (let start = 0; start < dataset.records.length; start += INSERT_CHUNK_SIZE) {
    const records = dataset.records.slice(start, start + INSERT_CHUNK_SIZE);
    const rowPlaceholders = records.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
    const values = [];

    records.forEach((record) => {
      values.push(
        crypto.randomUUID(),
        id,
        record.timestamp,
        record.level,
        record.source,
        record.message,
        record.rawLine,
        record.lineNumber
      );
    });

    statements.push(
      db.prepare(
        `INSERT INTO log_records
          (id, dataset_id, timestamp, level, source, message, raw_line, line_number)
         VALUES ${rowPlaceholders}`
      ).bind(...values)
    );
  }

  await db.batch(statements);
  return rowToDataset({
    id,
    filename: dataset.filename,
    original_size_bytes: dataset.originalSizeBytes,
    line_count: dataset.summary.lineCount,
    parsed_count: dataset.summary.parsedCount,
    unknown_count: dataset.summary.unknownCount,
    created_at: createdAt
  });
}

export async function findDatasets(db) {
  const result = await db.prepare(
    `SELECT id, filename, original_size_bytes, line_count, parsed_count, unknown_count, created_at
     FROM datasets
     ORDER BY created_at DESC
     LIMIT 100`
  ).all();
  return result.results.map(rowToDataset);
}

export async function findDataset(db, id) {
  const row = await db.prepare(
    `SELECT id, filename, original_size_bytes, line_count, parsed_count, unknown_count, created_at
     FROM datasets
     WHERE id = ?`
  ).bind(id).first();
  return row ? rowToDataset(row) : null;
}

export async function removeDataset(db, id) {
  const result = await db.prepare("DELETE FROM datasets WHERE id = ?").bind(id).run();
  return result.meta.changes > 0;
}

function buildRecordConditions(datasetId, filters) {
  const conditions = ["dataset_id = ?"];
  const parameters = [datasetId];

  if (filters.level) {
    conditions.push("level = ?");
    parameters.push(filters.level);
  }
  if (filters.query) {
    conditions.push("(instr(lower(message), lower(?)) > 0 OR instr(lower(COALESCE(source, '')), lower(?)) > 0)");
    parameters.push(filters.query, filters.query);
  }
  if (filters.from) {
    conditions.push("timestamp >= ?");
    parameters.push(`${filters.from} 00:00:00`);
  }
  if (filters.to) {
    conditions.push("timestamp < ?");
    parameters.push(`${filters.toNextDay} 00:00:00`);
  }

  return { whereClause: conditions.join(" AND "), parameters };
}

export async function findLogs(db, datasetId, filters) {
  const { whereClause, parameters } = buildRecordConditions(datasetId, filters);
  const countResult = await db.prepare(
    `SELECT COUNT(*) AS total
     FROM log_records
     WHERE ${whereClause}`
  ).bind(...parameters).first();

  const records = await db.prepare(
    `SELECT id, dataset_id, timestamp, level, source, message, raw_line, line_number
     FROM log_records
     WHERE ${whereClause}
     ORDER BY timestamp DESC, line_number DESC
     LIMIT ? OFFSET ?`
  ).bind(...parameters, filters.limit, filters.offset).all();

  return {
    records: records.results.map((row) => ({
      id: row.id,
      datasetId: row.dataset_id,
      timestamp: row.timestamp,
      level: row.level,
      source: row.source,
      message: row.message,
      rawLine: row.raw_line,
      lineNumber: row.line_number
    })),
    total: countResult.total,
    limit: filters.limit,
    offset: filters.offset
  };
}

export async function findAnalyticsRecords(db, datasetId, filters = {}) {
  const { whereClause, parameters } = buildRecordConditions(datasetId, filters);
  const result = await db.prepare(
    `SELECT timestamp, level, source, message, line_number
     FROM log_records
     WHERE ${whereClause}
     ORDER BY timestamp ASC, line_number ASC
     LIMIT 1000`
  ).bind(...parameters).all();

  return result.results.map((row) => ({
    timestamp: row.timestamp,
    level: row.level,
    source: row.source,
    message: row.message,
    lineNumber: row.line_number
  }));
}
