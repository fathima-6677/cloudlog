CREATE TABLE IF NOT EXISTS datasets (
  id TEXT PRIMARY KEY NOT NULL,
  filename TEXT NOT NULL,
  original_size_bytes INTEGER NOT NULL,
  line_count INTEGER NOT NULL,
  parsed_count INTEGER NOT NULL,
  unknown_count INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS log_records (
  id TEXT PRIMARY KEY NOT NULL,
  dataset_id TEXT NOT NULL,
  timestamp TEXT,
  level TEXT NOT NULL CHECK (level IN ('DEBUG', 'INFO', 'WARN', 'ERROR', 'CRITICAL', 'UNKNOWN')),
  source TEXT,
  message TEXT NOT NULL,
  raw_line TEXT NOT NULL,
  line_number INTEGER NOT NULL,
  FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_datasets_created_at
  ON datasets(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_log_records_dataset
  ON log_records(dataset_id);

CREATE INDEX IF NOT EXISTS idx_log_records_dataset_level
  ON log_records(dataset_id, level);

CREATE INDEX IF NOT EXISTS idx_log_records_dataset_timestamp
  ON log_records(dataset_id, timestamp);
