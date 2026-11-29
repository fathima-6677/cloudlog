function csvCell(value) {
  let text = String(value ?? "");
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function buildLogCsv(records) {
  const rows = [
    ["Timestamp", "Level", "Source", "Message"],
    ...records.map((record) => [
      record.timestamp || "",
      record.level,
      record.source || "",
      record.message
    ])
  ];

  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
