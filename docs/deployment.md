# CloudLog Deployment

CloudLog is configured as one Cloudflare Worker serving the static dashboard and `/api/*` routes, with D1 for persistent data. Deploying requires a Cloudflare account with Workers Free available and an authenticated Wrangler session.

## Free-plan safeguards

- Keep the account on the Workers Free plan; do not enable a paid plan or add billing for this deployment.
- The Workers Free plan currently includes 100,000 Worker requests per day. Static asset requests are free and unlimited.
- D1 Free currently includes 5 million rows read and 100,000 rows written per day, with 5 GB of total storage across the account.
- If an account-wide limit is reached, requests or database operations may stop working until the limit resets. Check the current [Workers pricing and limits](https://developers.cloudflare.com/workers/platform/pricing/) and [D1 pricing and limits](https://developers.cloudflare.com/d1/platform/pricing/) before deployment.
- The commands below create or update remote Cloudflare resources. Do not run them unless you intend to deploy this project.
- Avoid uploading logs that contain credentials, tokens, or personal data.

## One-time setup

1. Install the project dependencies and authenticate Wrangler:

   ```powershell
   npm ci
   npx wrangler login
   npx wrangler whoami
   ```

2. Check for an existing D1 database named `cloudlog-db`:

   ```powershell
   npx wrangler d1 list
   ```

   Reuse its ID if it already exists. Otherwise create it:

   ```powershell
   npx wrangler d1 create cloudlog-db
   ```

3. Copy the database ID from Wrangler's output into `wrangler.jsonc`, replacing the all-zero local placeholder in the `d1_databases` entry. Keep the binding name `DB` and database name `cloudlog-db`.

4. Apply the schema to the remote database:

   ```powershell
   npm run db:migrate:remote
   ```

## Deploy and verify

Run a local test and deployment dry run before deploying:

```powershell
npm test
npx wrangler deploy --dry-run
```

Then deploy:

```powershell
npm run deploy
```

Wrangler prints the deployed `workers.dev` URL. Check its health endpoint:

```powershell
Invoke-RestMethod https://<your-worker-subdomain>.workers.dev/api/health
```

The response should report a successful health status. Open the same base URL in a browser, upload a small test log, verify the dashboard, then delete the test dataset. Do not use `--remote` for local tests.

## Rollback

To roll back application code, deploy the previous known-good commit using Wrangler from a clean working tree. D1 migrations are not automatically reversed; take care not to remove or overwrite user data. Do not delete the D1 database as a routine rollback step.
