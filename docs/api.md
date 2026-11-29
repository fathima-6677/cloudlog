# CloudLog API

The Worker serves the static dashboard and REST API from one origin. Dataset uploads are stored in D1. The standalone `/api/parse` endpoint remains a non-persistent parser preview.

## Local development

Use Node.js 22 or newer, install dependencies, apply the local D1 migration and start Wrangler:

```powershell
npm install
npm run db:migrate:local
npm run dev
```

Wrangler serves the site and API at `http://localhost:8787`.

## `GET /api/health`

Checks that the API is available.

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "service": "CloudLog API"
  }
}
```

## `POST /api/parse`

Parses a log file and returns extracted records. Accepted formats:

- `multipart/form-data` with a `.log` or `.txt` file field named `file`
- `application/json` with string fields `filename` and `content`

Uploads must be non-empty, no larger than 5 MiB, and contain no more than 1,000 non-empty records. Each record line is limited to 512 KiB. The endpoint returns `201 Created` with parser summary and record data. `persisted` is `false`.

## Dataset endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/datasets` | List up to 100 newest datasets |
| `POST` | `/api/datasets` | Parse and save a `.log` or `.txt` upload |
| `GET` | `/api/datasets/{id}` | Read dataset metadata |
| `DELETE` | `/api/datasets/{id}` | Delete a dataset and its log records |
| `GET` | `/api/datasets/{id}/stats` | Read total records and counts by level |
| `GET` | `/api/datasets/{id}/logs` | Search and page through records |
| `GET` | `/api/datasets/{id}/errors` | Find repeated errors, common warnings and critical events |
| `GET` | `/api/datasets/{id}/timeline` | Get UTC hourly counts |
| `GET` | `/api/datasets/{id}/anomalies` | Get rule-based anomaly alerts |

Dataset uploads use the same multipart or JSON formats as `/api/parse`. The application caps each upload at 1,000 records to keep D1 writes and free Worker CPU usage bounded.

Log query parameters:

| Parameter | Meaning |
|---|---|
| `q` | Case-insensitive substring search in message and source |
| `level` | `DEBUG`, `INFO`, `WARN`, `WARNING`, `ERROR`, `CRITICAL` or `UNKNOWN` |
| `from` | Inclusive start date in `YYYY-MM-DD` form |
| `to` | Inclusive end date in `YYYY-MM-DD` form |
| `limit` | Page size, default 50, maximum 100 |
| `offset` | Number of matching records to skip |

`q`, `level`, `from` and `to` are also accepted by the stats, errors, timeline and anomalies endpoints, so dashboard analytics reflect the current filters.

Example:

```text
GET /api/datasets/{id}/logs?level=ERROR&q=timeout&from=2026-11-01&limit=25
```

Example PowerShell request:

```powershell
curl.exe -X POST http://localhost:8787/api/parse `
  -F "file=@.\tests\fixtures\valid.log"
```

Example JSON body:

```json
{
  "filename": "example.log",
  "content": "2026-11-28 08:02:14 INFO [api] Service started"
}
```

## Error responses

Errors use a consistent JSON shape:

```json
{
  "success": false,
  "error": {
    "code": "INVALID_FILE",
    "message": "Only .log and .txt files are supported."
  }
}
```

| HTTP status | Meaning |
|---|---|
| `400` | Invalid request, malformed JSON, or empty content |
| `404` | Unknown API route |
| `405` | Unsupported method |
| `413` | File exceeds the 5 MiB application limit |
| `415` | Unsupported file extension or content type |
| `503` | D1 database binding is missing |
| `500` | Unexpected server error |

Requests to `/api/*` are routed through the Worker. Other paths serve static assets.
