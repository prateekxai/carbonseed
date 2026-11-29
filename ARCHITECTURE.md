# Architecture

## Overview

```
 Browser ──HTTPS──▶ Cloudflare Pages "carbonseed" (carbonseed.pages.dev)
                     ├─ static: prerendered /, /pilot, /privacy, /terms; SPA shell for app/admin/auth routes
                     └─ Pages Function functions/api/[[path]].ts   (only /api/*, via _routes.json)
                              │  env.API.fetch(request)   — service binding, no public hop
                              ▼
                    Worker "carbonseed-api" (Hono; workers_dev + preview URLs disabled)
                     ├─ fetch:     /api/* routes
                     ├─ queue:     carbonseed-jobs consumer (extraction, Tally/meter imports, reports)
                     ├─ scheduled: daily 02:30 UTC (08:00 IST) reminders
                     ├─ HYPERDRIVE ──▶ Neon Postgres (Prisma 7 + @prisma/adapter-pg)
                     ├─ FILES (R2) ──▶ private bucket carbonseed-files
                     ├─ JOBS (Queue producer)
                     └─ RL_AUTH_IP / RL_AUTH_ACCOUNT / RL_FORM_IP (Workers Rate Limiting)
```

The browser only ever talks to `carbonseed.pages.dev`. Cookies are first-party, and no CORS configuration exists. The Pages Function has no business logic; it forwards the request (including `CF-Connecting-IP`) to the Worker.

## Packages

| Package | Responsibility |
|---|---|
| `packages/shared` | Platform-neutral code used by the Worker, the web app and the seed: zod schemas, roles/permissions, PBKDF2 hashing, audit-chain hashing/verification, extraction field definitions and the extraction → activity mapping, utilities. |
| `packages/db` | Prisma schema (two generators: `workerd` for the Worker, `nodejs` for scripts), migrations (including the append-only custom SQL migration), setup/seed scripts. |
| `apps/api` | Hono app (`src/app.ts` exports `AppType`), middleware, services, queue/cron handlers. `tsc` emits `dist-types` so the web app gets a typed RPC client. |
| `apps/web` | React SPA + prerender + Pages Function + E2E tests. |

## Request pipeline (API)

`baseContext` (request id, client IP, per-request Prisma client, security headers) → `originCheck` (unsafe methods must be same-origin) → `loadSession` (hash cookie token → session → user) → route.

- `requireDb` — 503 `database_not_configured` when neither Hyperdrive nor `DATABASE_URL` is bound.
- `requireAuth` / `requirePlatform(action)` — session and platform role.
- `requireCompany` — mounted on `/api/c/:companyId/*`. Loads the caller's membership; non-members get 404. Guests carry a site + period scope and an expiry. Platform users without membership get read-only view-as, and each request writes an `admin.view_as` audit event.
- `requirePermission(action)` — role → action matrix in `packages/shared/src/roles.ts`.

Errors are `{ error: code, message, details? }`. Validation failures are `400 validation_error` with per-field issues; messages are codes the web app translates.

## Data model (main entities)

`User`, `Session` (token SHA-256), `Invite` / `PasswordReset` (one-time token SHA-256), `Company` (pending → lead/pilot/active/paused), `Membership` (role, guest scope), `Site`, `Product` (CN code), `Lead` + `LeadNote`, `Document` (R2 key, SHA-256), `Extraction` (original fields never updated, per-field confidence, status), `Correction` (append-only), `ActivityData` (append-only versions via `supersedesId`), `MeterImport`, `EmissionFactor` (versioned; placeholders have no value), `CalculationRun` (snapshot, factor versions, outputs, hash, draft/reviewed/locked), `ComplianceRecord`, `Report` (files in R2 with SHA-256), `Job`, `Reminder`, `Template` (versioned), `AuditEvent` (hash chain), `RateLimit` (fallback limiter).

## Data flow

1. **Upload** (`POST /api/c/:id/documents`): checks size, type, extension and magic bytes → SHA-256 (duplicates refused) → private R2 → `Document` → `Job` + queue message.
2. **Queue consumer** runs the job by id with up to 3 attempts. Exhausted jobs are marked failed and audited, and admins can retry them.
   - bills/invoices → `ExtractionProvider` (only `MockProvider` in v1, deterministic per file hash)
   - Tally XML/Excel → ledger/stock-item rules from the `tally_ledger_preset` template → one extraction per energy entry
   - meter CSV → one extraction per meter per month
3. **Review**: approve (with per-field edits, each requiring a reason, stored as `Correction`) or reject. Approval maps effective fields to `ActivityData` in one transaction with the audit event. Locked periods are refused.
4. **Calculation** (`services/calc.ts`, pure). For each activity, the engine selects the factor version valid for its period (demo factors only for demo companies), converts units, and computes tCO2e and its scope. Process emissions are allocated to products by production weight per process; site-wide emissions by total weight. It then computes per-tonne figures per product and CN code, monthly series, lineage per line, and data-quality flags.
5. **Runs** snapshot inputs + factor versions + outputs with a SHA-256 hash. The workflow is draft → reviewed → locked. Locking is refused while reviews are open, if the hash no longer matches, or if data changed since the run.
6. **Reports** (queue): CBAM pack (XLSX + PDF), monitoring plan draft (DOCX + watermarked PDF), BRSR supplier sheet (XLSX), monthly energy report (PDF), verification pack (ZIP + SHA-256 manifest). Files go to R2 and are downloaded via signed URLs.

## Audit chain

Events are written by `appendAudit(tx, …)` inside the same transaction as the change.

- **Chain:** one per company plus `platform`.
- **Lock:** `pg_advisory_xact_lock(hashtext('audit:'+chain))` serialises writers.
- **Hash:** `hash = SHA-256(prevHash + "\n" + canonicalJson(event))`, genesis = 64 zeros.
- **Database rules:** a custom migration adds triggers that reject UPDATE/DELETE/TRUNCATE on `audit_events` (and UPDATE/DELETE on `corrections`), plus CHECK constraints on hash format.
- **Verification:** `GET /api/c/:id/audit/verify`, `/api/admin/audit/verify?chain=…`, and inside every verification pack.

## Auth

- **Password hashing:** PBKDF2-SHA-256, 100,000 iterations (WebCrypto, the Workers maximum), 16-byte salt per user. A pepper (HMAC-SHA-256 with the `PASSWORD_PEPPER` secret) is applied first, and the algorithm and iteration count are stored per user. Input size is checked before hashing.
- **Seeded users** get an unpeppered PBKDF2 hash (the seed can't know the pepper). It is re-hashed with the pepper on first login.
- **Sessions:** a random 32-byte token in the `cs_session` cookie (HttpOnly, Secure, SameSite=Lax, host-only). Only the token's SHA-256 is stored. Sessions expire after 14 days and are revoked on logout, password change and reset.
- **Rate limits:** login, signup, /pilot, invites and resets are limited per IP and per account before any hashing. The Workers Rate Limiting binding is used first, with a Postgres fixed-window or in-memory fallback.
- **No email in v1:** invites and password resets are one-time links that an admin copies and shares.

## Web app

- **Routing:** public pages are prerendered by `scripts/prerender.mjs` (Vite SSR build + `renderToString`, per-page title/meta/OG) and hydrated. App, admin and auth routes are rewritten to an empty `noindex` SPA shell (`_redirects`).
- **Data:** a typed Hono RPC client (`hc<AppType>`) feeds TanStack Query. Forms use the shared zod schemas through react-hook-form.
- **i18n:** `en.ts` is the typed source of truth and `hi.ts` must match its shape (enforced by TypeScript and a parity test). The language is stored in `localStorage`.
- **Lazy loading:** app and admin pages are lazy-loaded, so charts and admin code stay out of the public bundle.

## Environments

| | Worker | Database | Files | Queue |
|---|---|---|---|---|
| production | `carbonseed-api` | Hyperdrive → Neon (after `cf:connect-db`) | R2 `carbonseed-files` (once enabled) | `carbonseed-jobs` |
| local dev | `wrangler dev` (`--env ''`) | `DATABASE_URL` from `apps/api/.dev.vars` | simulated R2 | simulated queue |
| local test | `wrangler dev --env test` | throwaway `carbonseed_test_*` | simulated, isolated state | simulated |

## Known limits

- Worker bundle ≈ 2.1 MB gzipped (Prisma query compiler, docx, pdf-lib, SheetJS); the free-plan limit is 3 MB.
- PBKDF2 at 100k iterations costs tens of milliseconds of CPU per login/signup. On the Workers Free plan (10 ms CPU per request) these requests may be rejected; Workers Paid removes the limit. Not measurable tonight because the database isn't connected.
- A verification pack is built in Worker memory, so evidence is capped at 60 MB per pack.
