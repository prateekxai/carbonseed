# Carbonseed v2 — overnight report

_Written for the product owner, 29 November 2026. Everything below was done from this terminal on the night of 28–29 November._

## 1. Live URLs and what works live

| URL | Status |
|---|---|
| **https://carbonseed.pages.dev** | Production (Pages project `carbonseed`, branch `main`). The subdomain is exactly `carbonseed.pages.dev`. |
| https://carbonseed.pages.dev/api/health | `{"status":"ok","database":"not configured","storage":"not configured","queue":"ok",…}` through the Pages Function → service binding → Worker |
| Worker `carbonseed-api` | No public URL: `workers_dev` and preview URLs are disabled. `https://carbonseed-api.workspace-infoga.workers.dev` returns 404 (checked). |

**Works live tonight:**
- `/`, `/pilot`, `/privacy`, `/terms` are prerendered HTML with title, description, canonical, Open Graph and Twitter tags, plus `og.png`, `robots.txt` and `sitemap.xml`.
- The EN/हिंदी toggle works and the choice is remembered.
- `/login`, `/signup`, `/app/*` and `/admin/*` load from the SPA shell (`noindex`).
- Security headers are live: CSP, HSTS, `X-Frame-Options: DENY`, `frame-ancestors 'none'`.
- Live smoke test: `/`, `/pilot`, `/privacy`, `/terms` and `/login` at 375px and 1280px, plus `/` and `/pilot` in Hindi, all load with **zero console errors** and no horizontal scrolling. Screenshots are in `test-results/live-smoke/`.
- `/api/health` answers `database: not configured`.
- Database routes (login, signup, /pilot submit, company and admin routes) return `503 {"error":"database_not_configured","message":"The database is not configured yet. Run npm run db:setup and npm run cf:connect-db …"}`. The /pilot form shows a friendly "couldn't save, email us at contact@carbonseed.io" message.
- Cross-origin POSTs are refused with `403 bad_origin`.

**Not testable live until the morning steps (by design):** anything that needs the database, and uploads/reports, which also need R2 (see §4).

## 2. What was built

A full rebuild in the fixed architecture (spec §2), in 10 commits on `main`, each pushed with CI green.

- **Monorepo** (npm workspaces): `apps/web`, `apps/api`, `packages/db`, `packages/shared`, `scripts/`, CI and deploy workflows.
- **Database** (Prisma 7.10.1, Rust-free `prisma-client` generator + `@prisma/adapter-pg`, config in `prisma.config.ts`): every model from spec §10 plus `Template`, `Reminder` and `LeadNote`. Migrations include a custom SQL one that makes `audit_events` (and `corrections`) append-only with triggers.
- **`npm run db:setup`:** idempotent, fails clearly without `DATABASE_URL`, and prints the target host and database. It seeds the super_admin, emission-factor **placeholders with no numbers**, the CBAM column mapping, Tally ledger presets and HSN→CN overrides, and the demo companies only when `DEMO_MODE=true`.
- **API** (Hono on Workers):
  - Auth: PBKDF2 + pepper, hashed sessions, rate limits, one-time invite and reset links, company scoping, guest scopes, platform view-as with every request audit-logged.
  - Data in: leads; R2 uploads with signed URLs; queue jobs for MockProvider extraction, Tally XML/Excel import and meter CSV import.
  - Review and data: approval with reasoned edits stored as corrections; append-only activity data.
  - Calculations: engine, hashed runs with locking, explainable bill insights.
  - Outputs: five report types generated in the queue; compliance records; daily reminder cron.
  - Admin: full admin API.
- **Web:** the full public site (spec §6, every string in English and Hindi), `/pilot`, auth pages, the company workspace (all spec §9 pages) and the admin panel (all spec §8 sections).

Feature map against the spec:

| Spec | Where |
|---|---|
| §6 public site, pricing from config, Why now (only the 5 sourced facts), FAQ, footer | `apps/web/src/pages/public/*`, `config/site.ts`, `i18n/en.ts` + `hi.ts`, `i18n/legal.ts` |
| §7 roles | `packages/shared/src/roles.ts`, `apps/api/src/middleware/company.ts` |
| §8 admin panel | `apps/web/src/pages/admin/*`, `apps/api/src/routes/admin/*` |
| §9 workspace | `apps/web/src/pages/app/*`, `apps/api/src/routes/company/*` |
| §10 calculation | `apps/api/src/services/calc.ts`, `runs.ts`, `insights.ts` |
| Reports | `apps/api/src/services/reports/*` |
| Audit chain | `packages/shared/src/audit.ts`, `apps/api/src/lib/audit.ts`, migration `…_audit_events_append_only` |

## 3. Test results

| Suite | Result | Command |
|---|---|---|
| Unit — `packages/shared` | **20 passed** (roles, schemas, PBKDF2 + pepper, salt, rehash, input limits, audit chain tamper/delete detection) | `npm test` |
| Unit — `apps/api` | **52 passed** (no-DB 503s, origin check, headers, tokens, signed URLs, rate limit, permissions, CSV/Tally XML/Excel parsers, upload checks, MockProvider, calculation engine incl. allocation/factor validity/demo isolation, bill insights, report generators) | `npm test` |
| Unit — `apps/web` | **4 passed** (Hindi/English dictionary parity, bilingual config and legal text, exactly five sourced Why-now facts) | `npm test` |
| Integration — API against `wrangler dev --env test` + throwaway Postgres | **31 passed** | `npm run db:test-local` |
| E2E — Playwright, 10 flows × {375px, 1280px} | **20 passed**, each failing on any console error or horizontal overflow | `npm run db:test-local` |
| Live smoke test | 5 pages × 2 widths + 2 Hindi pages: no console errors, health `database: not configured` | (§1) |

The final `npm run db:test-local` run created `carbonseed_test_20261129003625`, seeded it with `DEMO_MODE=true`, passed 31/31 integration and 20/20 E2E, and dropped the database.

**Integration tests cover:**
- Auth and sessions: the seed admin logs in and its unpeppered hash is upgraded to peppered; cookie flags are correct and only the token's hash is stored; signup → pending → admin approval → access; duplicate email is refused.
- Access control: cross-company access returns 404; the operator can't approve and the viewer can't upload; view-as is read-only and audit-logged; the cross-origin block works.
- Data in and review: upload → queue → extraction; the signed URL works and tampering returns 403; duplicate and disguised files are refused; an edit without a reason returns 400; approval stores a correction, leaves the original fields untouched and creates activity data; a correction creates a new version.
- Imports: Tally XML import, meter CSV import with row errors, manual entry requiring same-company evidence.
- Runs: draft → reviewed → locked (owner only); locking is refused while reviews are open; locked periods refuse edits; demo factors apply only to the demo company.
- Reports, access and links: a verification pack whose manifest SHA-256s match its files and whose audit chain verifies; viewers can download but not generate; a guest verifier sees only its period, can't upload, and the invite is single-use; lead → company conversion → owner invite; an admin reset link sets a password and revokes sessions.
- Integrity and limits: every audit chain verifies; the database refuses UPDATE/DELETE/TRUNCATE on `audit_events`; the 11th login for one account returns 429; the cron creates SPCB-consent and pilot-end reminders.

**E2E flows (each at both widths):**
1. Landing (prerender check, all sections, five source links, footer).
2. EN↔HI toggle, persisted across reload.
3. Privacy, terms and login pages.
4. /pilot validation and submit → thank-you.
5. Signup → pending → super_admin approves → login lands in the workspace.
6. Upload a bill → queue → review screen → edit with a required reason → approve → activity data.
7. Emissions (totals, per-tonne by CN code, quality flags, lineage drawer) and insights.
8. CBAM data pack generation → ready → XLSX + PDF.
9. Pilot lead → admin converts it to a company → one-time owner invite link → company page → view-as banner.
10. Every admin page renders without overflow.

**Screenshots** (gitignored):
- `test-results/screenshots/`: 56 full-page screenshots, named `mobile-375__*.png` / `desktop-1280__*.png`.
- `test-results/live-smoke/`: the live site.
- `test-results/playwright-report/`: the HTML report.

One real bug was caught by E2E and fixed: after converting a lead, the admin page hid the one-time owner invite link behind the refreshed "already converted" state.

## 4. Skipped or failed (with exact errors)

1. **R2 bucket `carbonseed-files` — not created.** R2 is not enabled on the Cloudflare account. Exact error from `npx wrangler r2 bucket create carbonseed-files`:
   ```
   ✘ [ERROR] A request to the Cloudflare API (/accounts/eae79b594a02bfa145b55c8df6cfbd50/r2/buckets) failed.
     Please enable R2 through the Cloudflare Dashboard. [code: 10042]
   ```
   Mitigation: the Worker runs without the `FILES` binding. `/api/health` shows `storage: not configured`; uploads and report downloads return `503 storage_not_configured` with instructions. `npm run deploy:api` adds the binding automatically once the bucket exists, and `npm run cf:connect-db` creates the bucket as soon as R2 is enabled (morning step 1).
2. **Neon / Hyperdrive — not connected, by design.** No Neon URL tonight. Nothing was ever run against Neon or any non-local database.
3. **GitHub Deploy workflow — skips (by design)** until the `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` secrets exist. It logs a notice instead of failing. CI is green on every commit.
4. **Local Postgres service** was disabled and needed sudo (`sudo: a password is required`), and `.env` didn't exist. Workaround: a throwaway user-level PostgreSQL 18 cluster on `127.0.0.1:54329` (see §6).
5. **`npm audit`: 3 high-severity advisories**, all in `effect`, a transitive dependency of the Prisma CLI (dev-time only, not in the Worker bundle). The only "fix" downgrades Prisma to 6.x, so it was left.
6. **Wrangler warning** on every command: `Wrangler is missing some expected Oauth scopes … billing:write`. Harmless for everything done tonight.
7. **Not verified live: login CPU time on the Workers Free plan.** PBKDF2 with 100,000 iterations (as specified) takes tens of milliseconds of CPU. If the account is on the Workers Free plan (10 ms CPU per request), logins and signups may fail with Cloudflare error 1102. I couldn't measure it tonight without a database. If it happens, the fix is the Workers Paid plan (a paid change for you to decide), not weakening the hash.

## 5. Decisions taken without you

All 53 are in **[docs/decisions.md](decisions.md)**, with the reason for each. The ones you are most likely to care about:

- **Versions.** Prisma pinned to **7.10.1** (npm `latest` is an 8.0 RC), React Router 7, TypeScript 6.0 (for typescript-eslint).
- **Seed admin password.** The seed can't know the Worker pepper, so it writes an unpeppered PBKDF2 hash that the Worker **re-hashes with the pepper on first login** (the algorithm is stored per hash). Setting `PASSWORD_PEPPER` in `.env` is optional; nobody knows its value, by design.
- **Emission factors.** **No numbers are seeded**; placeholders name the source (CEA CO2 Baseline Database, IPCC 2006, EU CBAM defaults) and are never used. **Demo mode only:** a `demo-1.0` factor version with the illustrative value **1.0**, labelled "DEMO ONLY", applied only to demo companies so the demo shows a full calculation.
- **Signed URLs** are the API's own HMAC links (5 minutes) instead of R2 S3 presigned URLs, which would need an extra R2 API token.
- **Corrections never edit rows.** A new activity version supersedes the old one, and `corrections` is append-only in the database too.
- **Calculation runs** go draft → reviewed → locked (only the owner locks). Locking also checks that the data hasn't changed since the run. Locked periods reject edits.
- **Pricing** comes from `apps/web/src/config/site.ts`: one free 3-month Pilot (`isFree: true`). Flip `isFree` and set `priceInr` to go paid.
- **Reports are in English**; the app is bilingual. The monitoring plan comes as an editable DOCX with "DRAFT FOR VERIFIER REVIEW" in the page headers, plus a PDF with a diagonal watermark.
- **Docs.** `docs/REPORT.md` (this file) is the status report; `docs/OVERNIGHT_REPORT.md` is the step-by-step log of the night.

## 6. Your morning steps, in order

1. **Enable R2** (needed for uploads and reports): Cloudflare dashboard → **R2 Object Storage** → enable / accept the plan (the free tier needs a payment method on file). You don't need to create the bucket; step 4 does that.
2. **Fill in `.env`** in the repo root:
   ```
   DATABASE_URL=postgresql://USER:PASSWORD@ep-xxxx.REGION.aws.neon.tech/neondb?sslmode=require   # Neon DIRECT (non-pooled) string — host without "-pooler"
   SEED_ADMIN_EMAIL=you@yourdomain.com
   SEED_ADMIN_PASSWORD=a-long-passphrase-you-will-remember
   DEMO_MODE=false        # true also seeds "Demo Fasteners" and "Demo Tannery" (then set DEMO_PASSWORD too)
   ```
3. **`npm run db:setup`** — check that the printed host and database are your Neon ones. It runs `prisma migrate deploy` and the seed, and is safe to run twice.
4. **`npm run cf:connect-db`** — creates the Hyperdrive config `carbonseed-db` from `DATABASE_URL`, writes its id into `apps/api/wrangler.toml`, creates the private R2 bucket (if step 1 is done) and redeploys the API. Then commit and push the `wrangler.toml` change:
   ```bash
   git add apps/api/wrangler.toml && git commit -m "Connect Hyperdrive" && git push
   ```
   Then check https://carbonseed.pages.dev/api/health: it should show `"database":"ok"` (and `"storage":"ok"` after R2).
5. **Log in** at https://carbonseed.pages.dev/login with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`. You land on `/admin`, and the first login upgrades your hash to the peppered one.
   - In **Admin → Emission factors**, add real factor versions (value, unit, source, version, valid-from) from the cited sources before any real customer's emissions are calculated. Until then, real companies' emissions show "No emission factor value yet".
6. **Cloudflare API token + GitHub secrets**, so every push to `main` deploys:
   1. Open https://dash.cloudflare.com/profile/api-tokens → **Create Token** → **Create Custom Token**, named for example `carbonseed-github-deploy`.
   2. Add these permissions, all at **Account** level:
      - Workers Scripts: **Edit**
      - Cloudflare Pages: **Edit**
      - Queues: **Edit**
      - Workers R2 Storage: **Edit**
      - Hyperdrive: **Edit**
      - Account Settings: **Read**
   3. Set **Account Resources** to *Include → your account*. Create the token and copy it; Cloudflare shows it only once.
   4. Add both secrets to the repo:
      ```bash
      GH_TOKEN=$(gh auth token --user prateekxai) gh secret set CLOUDFLARE_API_TOKEN --repo prateekxai/carbonseed
      # paste the token when prompted
      GH_TOKEN=$(gh auth token --user prateekxai) gh secret set CLOUDFLARE_ACCOUNT_ID --repo prateekxai/carbonseed --body eae79b594a02bfa145b55c8df6cfbd50
      ```
      Or use GitHub → repo **Settings → Secrets and variables → Actions → New repository secret**.
   5. Push any commit (or re-run the **Deploy** workflow): it typechecks, lints, tests, builds, deploys the API, then the site.

### Good to know

- **Never change `PASSWORD_PEPPER`** once real users exist; every password would stop verifying. `SESSION_SECRET` can be rotated (it only invalidates open file links).
- **Local tests:** `npm run db:test-local` uses `LOCAL_PG_ADMIN_URL`, which in your `.env` currently points to the throwaway cluster I started (`127.0.0.1:54329`, data in the session scratch directory, gone after a reboot). Point it at your own local Postgres, for example `postgresql://postgres:postgres@127.0.0.1:5432/postgres`. To restart the throwaway one:
  ```bash
  S=/tmp/claude-1000/-home-prateek-Downloads-carbonseed-v2/816bc5ff-7f1f-4f5e-ba98-daff98709ebe/scratchpad
  pg_ctl -D $S/pgdata -o "-p 54329 -c unix_socket_directories='' -c listen_addresses=127.0.0.1" -l $S/pg.log start
  ```
- **Local dev** (`npm run dev`) reads `apps/api/.dev.vars` (copy from `.dev.vars.example`; I deleted my own copy). After step 4, `wrangler dev` also needs `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` set to a **local** database URL.
- **New migrations:** create them only with `npm run migrate:dev -w @carbonseed/db -- --name …`, which refuses non-local hosts. Don't run `npx prisma migrate dev` directly: `prisma.config.ts` reads `DATABASE_URL` from `.env`, which will be Neon.
- **Untouched:** the old `carbonseed` folder and every other local folder. The reference clone is at `../_reference/carbonseed-testing` with pushing disabled.
