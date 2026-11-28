# CloudLog Log Parser

## Default format

The primary format is:

```text
2026-11-28 08:02:14 INFO [api-server] Server started successfully
```

The parser also accepts:

- ISO timestamps such as `2026-11-28T08:10:02Z`
- Bracketed timestamps, levels and sources
- Level-first lines such as `ERROR [database] Connection failed`
- `WARN` and `WARNING` severity values
- Plain unrecognized text

## Extracted fields

Every non-empty line becomes a log record with:

- `lineNumber`: Original line number
- `timestamp`: Timestamp string or `null`
- `level`: `DEBUG`, `INFO`, `WARN`, `ERROR`, `CRITICAL` or `UNKNOWN`
- `source`: Component name or `null`
- `message`: Extracted message
- `rawLine`: Original line text

## Unsupported formats

Unsupported lines are not discarded. They receive `UNKNOWN` severity and preserve the original text as the message. Blank lines are counted but are not stored as records.
