<div align="center">

# ☁️ CloudLog

### A lightweight dashboard for understanding server logs

Turn plain-text logs into searchable records, useful trends, and clear alerts — with a small JavaScript app backed by Cloudflare Workers and D1.

<p>
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-ES%20modules-f7df1e?logo=javascript&logoColor=111">
  <img alt="Node.js 22 or newer" src="https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=nodedotjs&logoColor=white">
  <img alt="Cloudflare Workers and D1" src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-f38020?logo=cloudflare&logoColor=white">
  <img alt="Tests passing" src="https://img.shields.io/badge/tests-22%20passing-16a34a">
</p>

<p>
  <a href="#-get-started">Get started</a> ·
  <a href="#-features">Features</a> ·
  <a href="#-architecture">Architecture</a> ·
  <a href="#-documentation">Documentation</a>
</p>

</div>

---

## What is CloudLog?

CloudLog is a beginner-friendly log analytics project. Upload a `.log` or `.txt` file to explore records in a responsive dashboard, filter noisy output, and spot repeated errors or unusual activity.

**Project status:** Local development and automated tests are ready. Remote Cloudflare deployment is documented, but has not yet been performed. There is no public demo URL.

## ✨ Features

| Explore | Understand | Manage |
|---|---|---|
| Search by message or source | Summary cards by log level | Upload `.log` and `.txt` files |
| Filter by level and date | Hourly UTC timelines | Keep datasets separate |
| Browse paginated records | Repeated errors and common warnings | Delete datasets and their records |
| Export filtered records to CSV | Explainable, threshold-based anomaly alerts | Validate inputs and protect CSV exports |

The parser recognizes timestamp-first, bracketed, and level-first log lines. Unrecognized non-empty lines are preserved as `UNKNOWN` records instead of being silently dropped.

## 🏁 Get started

### Requirements

- Node.js 22 or newer
- npm (included with Node.js)

### Run locally

```powershell
git clone https://github.com/fathima-6677/cloudlog.git
cd cloudlog
npm ci
npm run db:migrate:local
npm run dev
```

Open **http://localhost:8787**. The local Worker serves both the dashboard and API, and Wrangler uses a local D1 database for development. No Cloudflare login or remote database is needed for local use.

To try an example, upload [`tests/fixtures/valid.log`](./tests/fixtures/valid.log) from the dashboard.

## 🧭 Architecture

```mermaid
flowchart LR
    Browser["Browser dashboard"]
    Worker["Cloudflare Worker"]
    Assets["Static HTML, CSS and JS"]
    API["REST API"]
    Parser["Log parser"]
    Analytics["Analytics rules"]
    D1[("D1 database")]

    Browser <-->|"Page and assets"| Assets
    Browser <-->|"/api/*"| API
    Assets --- Worker
    API --- Worker
    Worker --> Parser
    Worker --> Analytics
    Parser --> D1
    Analytics <--> D1
```

The same-origin Worker routes `/api/*` requests to the API and serves the dashboard assets for other paths. Uploaded datasets and parsed records are stored in D1; analytics use deterministic JavaScript rules rather than machine learning.

## 📊 Dashboard at a glance

- **Activity:** log frequency by UTC hour and severity distribution
- **Records:** searchable, paginated table with date and level filters
- **Errors:** repeated error groups, common warnings, and critical events
- **Anomalies:** rule-based alerts for repeated errors, elevated error percentage, critical volume, and hourly spikes
- **Export:** CSV for the currently filtered records, with spreadsheet-formula values escaped

Anomaly alerts are explainable heuristics, not predictions. See [analytics details](./docs/analytics.md) for the exact thresholds and limitations.

## 🔌 API

| Endpoint | Description |
|---|---|
| `GET /api/health` | Check API health |
| `POST /api/parse` | Parse a file without saving it |
| `GET /api/datasets` | List datasets |
| `POST /api/datasets` | Parse and save a dataset |
| `GET /api/datasets/{id}/stats` | Get record totals and level counts |
| `GET /api/datasets/{id}/logs` | Search, filter, and paginate records |
| `GET /api/datasets/{id}/errors` | Summarize repeated errors, warnings, and critical events |
| `GET /api/datasets/{id}/timeline` | Get hourly UTC counts |
| `GET /api/datasets/{id}/anomalies` | Get rule-based alerts |
| `DELETE /api/datasets/{id}` | Delete a dataset and its records |

Uploads are limited to 5 MiB, 1,000 non-empty records, and 512 KiB per line. The API accepts `.log` and `.txt` files. See the [API guide](./docs/api.md) for request formats, filters, and error responses.

## 🧪 Tests

Run the unit and Worker API tests:

```powershell
npm test
```

Run the local Worker/D1 integration tests in two terminals:

```powershell
# Terminal 1
npm run db:migrate:local
npm run dev
```

```powershell
# Terminal 2
npm run test:integration
```

The integration test writes to the local D1 emulator and removes the datasets it creates. It does not write to a remote database. More details and a browser checklist are in [docs/testing.md](./docs/testing.md).

## 🗂️ Project layout

```text
public/       Dashboard HTML, CSS, and browser JavaScript
src/
  analytics/  Error summaries, timelines, and anomaly rules
  database/   D1 queries and dataset persistence
  parser/     Log parsing and file validation
migrations/   D1 schema migrations
tests/        Unit, API, fixture, and local integration tests
docs/         API, parser, database, analytics, testing, and deployment guides
```

## 🚀 Deployment

The app is configured for one Cloudflare Worker and a D1 database. Deployment requires a Cloudflare account and Wrangler authentication; remote resource creation is separate from local setup. The project is intended to stay within the Cloudflare Free plan—do not enable a paid plan for this guide.

See [docs/deployment.md](./docs/deployment.md) for free-plan safeguards, remote database setup, migration, deploy, and verification steps. Check Cloudflare's current limits before deploying.

## 📚 Documentation

- [API reference](./docs/api.md)
- [Parser formats and behavior](./docs/parser.md)
- [D1 schema and local database](./docs/database.md)
- [Analytics and anomaly thresholds](./docs/analytics.md)
- [Testing guide](./docs/testing.md)
- [Deployment guide](./docs/deployment.md)

---

<div align="center">
Built with vanilla JavaScript, Cloudflare Workers, and D1.
</div>
