# CloudLog Testing

## Automated unit tests

Use Node.js 22 or newer:

```powershell
npm test
```

These tests cover log parsing and validation, malformed/empty input, analytics grouping and thresholds, API response codes, record limits, and CSV quoting/formula protection.

Expected result: all tests pass, with a final summary such as `tests 22`, `pass 22`, `fail 0`.

## Local Worker and D1 integration test

Use two PowerShell terminals from the project directory.

Terminal 1:

```powershell
npm run db:migrate:local
npm run dev
```

Terminal 2:

```powershell
npm run test:integration
```

The integration test writes uniquely named test datasets to the **local** D1 database and deletes them in cleanup. It checks persistence, dataset separation, statistics, pagination, keyword/level/date filters, error summaries, timeline, anomalies, invalid files, empty files, excessive record counts and deletion.

Expected output:

```text
PASS local Worker/D1 integration: upload, persistence, isolation, stats, paging, filters, analytics, validation and deletion.
```

If the Worker is not running, the test reports that `npm run dev` must be started first.

## Browser checks

With the local Worker running at `http://localhost:8787`, verify:

1. Upload a valid `.log` file; it appears in the dataset selector and records populate the dashboard.
2. Try a `.csv` or empty file; the upload dialog shows an explicit validation error.
3. Search a known message, set a level and date filter; the table and analytics reflect the filters.
4. Change datasets; only that dataset's logs and analytics appear.
5. Open **Datasets**, delete a dataset and confirm it disappears.
6. Open **Anomalies** and review repeated errors, warnings, critical events and triggered rules.
7. Export filtered rows to CSV and confirm the downloaded file has the expected header and records.

## Free-plan-safe testing

All automated D1 integration tests use Wrangler's local D1 emulator. They do not create or write to a remote Cloudflare database. Do not pass `--remote` for these tests.
