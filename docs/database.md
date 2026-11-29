# CloudLog Database

CloudLog uses one D1 database. Each upload becomes one row in `datasets`; parsed lines are stored in `log_records` with a foreign key back to that dataset. Deleting a dataset cascades to its records.

Schema and indexes are defined in [`migrations/0001_initial.sql`](../migrations/0001_initial.sql).

## Local database

The local database does not create or use a Cloudflare account resource.

```powershell
npm install
npm run db:migrate:local
npm run dev
```

Wrangler applies the SQL migration to its local D1 emulator. Local state is stored under `.wrangler/` and is ignored by Git.

## Optional Cloudflare D1 setup

Cloudflare currently documents these Workers Free D1 limits:

- Up to 10 databases per account.
- 500 MB maximum for one free database and 5 GB of total free D1 storage.
- 5 million rows read and 100,000 rows written per day.
- Free-tier requests fail after a daily usage limit is reached; they do not automatically move the account to a paid plan.
- D1 limits each SQL statement to 100 bound parameters. The insert code uses at most 96 parameters per statement.

Check Cloudflare’s [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) and [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) before creating a remote database. This project does not create a remote resource or activate billing.

Only continue if your account is already on the free Workers plan and Cloudflare does not ask you to add payment details or upgrade:

1. Run `npx wrangler login` and authorize Wrangler.
2. Run `npx wrangler d1 create cloudlog-db`.
3. Copy the `database_id` Wrangler returns into `wrangler.jsonc`, replacing the all-zero local placeholder.
4. Run `npm run db:migrate:remote` to apply the schema to that D1 database.

If Cloudflare prompts for billing information or an upgrade, stop; use the local database instead. Do not run deployment commands as part of this phase.

## Dataset limits and data handling

- Uploads are limited to 5 MiB, 1,000 non-empty records, and 512 KiB per log line.
- These application limits keep inserts below D1’s per-database statement-binding and row-size limits.
- Search results are paginated (50 by default, 100 maximum); records from different datasets are always queried separately.
- Uploaded logs may contain credentials, tokens, personal information or internal addresses. Use synthetic sample logs and remove sensitive details before uploading.
