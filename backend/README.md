# Carbonseed API (Hono · Cloudflare Workers)

CO2 monitoring, reporting and compliance API: device ingestion, Scope 1 + Scope 2 engine, comparisons,
alerts, reports, super-admin console and data simulation (cron trigger, every minute).

* Live: https://carbonseed-api.workspace-infoga.workers.dev (Worker `carbonseed-api`)
* Database: Neon Postgres over HTTP (`@neondatabase/serverless`)

```bash
npm install
printf 'DATABASE_URL=postgresql://...\nSECRET_KEY=...\n' > .dev.vars   # local secrets (gitignored)
npm run dev          # http://localhost:8787
npm run typecheck
npm run deploy       # wrangler deploy; secrets via: npx wrangler secret put DATABASE_URL / SECRET_KEY
```

Docs: [architecture](../docs/02-architecture.md) · [API reference](../docs/08-api-reference.md) ·
[device protocol](../docs/06-device-protocol.md) · [setup & operations](../docs/10-setup-and-operations.md).
