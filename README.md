# Carbonseed

Energy and carbon data platform for Indian MSMEs (Uttar Pradesh first: Kanpur, Lucknow). Software only — no hardware, meters or IoT.

Upload electricity bills, fuel invoices, Tally exports and meter CSVs → AI extracts (MockProvider in v1) → a person approves → Carbonseed calculates energy cost, Scope 1 and 2 emissions and emissions per tonne by CN code → CBAM, BRSR and energy reports with a tamper-evident audit trail.

**Live:** https://carbonseed.pages.dev · API health: https://carbonseed.pages.dev/api/health

Status, test results and the steps to connect the database are in **[docs/REPORT.md](docs/REPORT.md)**. Every choice made without the product owner is in [docs/decisions.md](docs/decisions.md). System design is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Stack

| Layer | Choice |
|---|---|
| Web | React 19 + TypeScript + Vite 8 SPA, React Router 7, Tailwind CSS 4, TanStack Query, react-hook-form + zod, Recharts, lucide-react, English/Hindi i18n. Public pages prerendered at build. Cloudflare Pages project `carbonseed`. |
| Proxy | Pages Function `functions/api/[[path]].ts` → service binding `API` → Worker. Same origin, no CORS. |
| API | Hono 4 on Cloudflare Worker `carbonseed-api` (no workers.dev URL), typed RPC client shared with the web app. |
| Data | Neon Postgres via Hyperdrive; Prisma 7 (`prisma-client` generator, Rust-free) with `@prisma/adapter-pg`. |
| Files | Private R2 bucket `carbonseed-files`, served only through short-lived signed URLs. |
| Jobs | Cloudflare Queue `carbonseed-jobs` (extraction, imports, reports) + daily Cron Trigger (reminders). |
| Auth | Own implementation: PBKDF2-SHA-256 (100k) + pepper, hashed session tokens in HttpOnly cookies, Workers Rate Limiting. |
| Reports | SheetJS (XLSX), pdf-lib (PDF), docx (DOCX), fflate (ZIP). |

## Repository

```
apps/web         React app, Pages Function proxy, prerender script, Playwright E2E
apps/api         Hono Worker: routes, middleware, services, queue + cron handlers, tests
packages/db      Prisma schema, migrations, generated clients, setup/seed scripts
packages/shared  zod schemas, roles/permissions, password hashing, audit chain, extraction fields
scripts/         test-local, deploy-api, connect-db
docs/            REPORT, decisions, reference notes, overnight log
```

## Getting started (local)

Requirements: Node 22+, npm 10+, a local PostgreSQL for development and tests.

```bash
npm install                       # also generates the Prisma clients
cp .env.example .env              # fill LOCAL_PG_ADMIN_URL (local only); DATABASE_URL is for Neon
cp apps/api/.dev.vars.example apps/api/.dev.vars   # local DATABASE_URL + dev-only secrets
createdb carbonseed_dev           # or any local database named in apps/api/.dev.vars
DATABASE_URL=postgresql://…/carbonseed_dev DEMO_MODE=true DEMO_PASSWORD=choose-one \
  SEED_ADMIN_EMAIL=you@example.com SEED_ADMIN_PASSWORD=choose-one npm run db:setup
npm run dev                       # Vite on :5173 (proxies /api) + wrangler dev on :8787
```

Open http://localhost:5173. Demo logins (with `DEMO_MODE=true`): `owner@demo-fasteners.example`, `compliance@demo-fasteners.example`, `operator@demo-fasteners.example`, `viewer@demo-fasteners.example`, `owner@demo-tannery.example`, `demo-admin@carbonseed.example` — all with `DEMO_PASSWORD`.

> After `npm run cf:connect-db` adds the Hyperdrive binding, `wrangler dev` also needs
> `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgresql://…local…` in your shell.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server (proxying `/api`) + `wrangler dev` for the API |
| `npm run db:setup` | **The one command for Neon.** Prints target host/db, `prisma migrate deploy`, idempotent base seed (super_admin, factor placeholders, CBAM mapping, Tally presets, HSN→CN overrides); demo companies when `DEMO_MODE=true`. Safe to re-run. |
| `npm run db:migrate` / `npm run db:seed` | The two halves of `db:setup` |
| `npm run db:studio` | Prisma Studio on `DATABASE_URL` |
| `npm run db:test-local` | Throwaway `carbonseed_test_<timestamp>` on `LOCAL_PG_ADMIN_URL` → setup with demo data → API integration tests → Playwright E2E (375px + 1280px) → drop. Screenshots in `test-results/`. |
| `npm run cf:connect-db` | Hyperdrive config from `DATABASE_URL` → id into `apps/api/wrangler.toml` → R2 bucket (if R2 is enabled) → redeploy API |
| `npm run deploy:api` / `npm run deploy:web` | Deploy the Worker (R2-aware) / the Pages site (`npm run build` first) |
| `npm test` · `npm run lint` · `npm run typecheck` · `npm run build` | Unit tests · ESLint · TypeScript (strict) · production builds |
| `npm run migrate:dev -w @carbonseed/db -- --name x` | New migration — refuses any non-local database |

## Deploying

- Push to `main` runs CI (typecheck, lint, test, build) and the Deploy workflow (API, then Pages). The Deploy workflow skips with a notice until the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets exist — see docs/REPORT.md.
- Worker secrets (`PASSWORD_PEPPER`, `SESSION_SECRET`) live only in Cloudflare (`wrangler secret put`). Never change `PASSWORD_PEPPER` once users exist: every password would stop verifying.

## Security notes

- Secrets only in Cloudflare secrets and local `.env` / `.dev.vars` (gitignored).
- Session cookie `cs_session`: HttpOnly, Secure, SameSite=Lax, host-only; only its SHA-256 is stored; revoked on logout and password change.
- Every company query is scoped by membership; other companies return 404.
- Uploads: type, extension and magic-byte checks, 15 MB cap, SHA-256 dedupe; R2 objects private.
- Audit log is hash-chained and append-only at the database level (trigger blocks UPDATE/DELETE/TRUNCATE).
- CSP, HSTS and `frame-ancestors 'none'` on the site (`apps/web/public/_headers`).
