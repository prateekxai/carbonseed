# Overnight log — 28–29 November 2026

Step-by-step record of the work order (spec §12). The status report, test results, open issues and your morning steps are in **[REPORT.md](REPORT.md)**; decisions are in [decisions.md](decisions.md).

| # | Work-order step | Commit | Outcome |
|---|---|---|---|
| 0 | Setup | — | Cloned `prateekxai/carbonseed` into `carbonseed-v2` (it had one README commit). Cloned the old repo read-only to `../_reference/carbonseed-testing` (push disabled). Found the active gh account is `prateekhbtu`, so `prateekxai` is used per command. Started a throwaway local Postgres 18 on `127.0.0.1:54329` because the system service needed sudo. |
| 1 | Monorepo, CI, shared + db packages, Prisma schema, first migration | `9ebca7b` | npm workspaces; Prisma 7.10.1 with two Rust-free clients (workerd + node); `init` migration plus a custom append-only migration, both generated with `migrate dev` against a throwaway local database; `db:setup` checked twice on a fresh local DB (idempotent) and checked to fail clearly without `DATABASE_URL`. |
| 2 | API: health, auth, roles, scoping, leads; unit tests | `c402661` | Hono Worker; PBKDF2 + pepper auth with hashed sessions and rate limits; company scoping; admin basics. Checked by hand with `wrangler dev` + local Postgres (login, hash upgrade, isolation, approve flow, rate limit). |
| 3 | Web: public site, i18n, /pilot, auth, shells | `4065099` | Prerendered public pages, EN/HI dictionaries with enforced parity, app and admin shells. Checked locally with `wrangler pages dev` (redirects, headers, Function → service binding → Worker) and screenshots at 375/1280; fixed one mobile overflow. |
| 4 | Upload to R2, Queue + MockProvider, review, activity data, audit chain | `a5494de` | Full pipeline checked against local R2 and Queue simulation; fixed an absolutely positioned screen-reader label that caused overflow on mobile. |
| 5 | Emission factors, calculation engine, emissions, insights | `8f6dc04` | Pure engine with 16 unit tests (engine + insights); runs draft → reviewed → locked; insights caught every pattern planted in the demo data. |
| 6 | Reports, verification pack, compliance, evidence library | `4707fbb` | All five report types generated through the queue; files checked (`file`, unzip, `sha256sum -c MANIFEST.sha256`, rendered PDF watermark). Team and settings pages also built in this step. |
| 7 | Admin panel complete | `94df5a7` | Overview, leads, companies, review queue, factors, templates, jobs, audit, users. |
| 8 | Local verification | `fe2ccac` | `npm run db:test-local`: 31 integration + 20 E2E passing. E2E found a real bug (the lead → company invite link was hidden), which was fixed. |
| 9 | Cloudflare resources + deploy | `a084873` | Queue `carbonseed-jobs` ✓; Worker `carbonseed-api` ✓ (secrets `PASSWORD_PEPPER`, `SESSION_SECRET` set from generated values, never printed); Pages project `carbonseed` ✓ at `carbonseed.pages.dev`; **R2 bucket ✗**: R2 isn't enabled on the account (code 10042), so the Worker deploys without the binding until it is. |
| 10 | Live smoke test | — | Public pages + /login at 375/1280 (and Hindi): no console errors; `/api/health` → `database: not configured` through the proxy; workers.dev URL returns 404. |
| 11 | README, ARCHITECTURE, reports | this commit | `README.md`, `ARCHITECTURE.md`, `docs/REPORT.md`, `docs/OVERNIGHT_REPORT.md`, `docs/reference-notes.md`. |

## Cloudflare resources

Names only; no secret values are recorded anywhere.

| Resource | Name | State |
|---|---|---|
| Pages project | `carbonseed` (production branch `main`) | deployed, https://carbonseed.pages.dev |
| Worker | `carbonseed-api` | deployed; workers.dev and previews disabled; cron `30 2 * * *` |
| Worker secrets | `PASSWORD_PEPPER`, `SESSION_SECRET` | set |
| Queue | `carbonseed-jobs` | created; producer + consumer attached to `carbonseed-api` |
| Rate limiting | `RL_AUTH_IP` (30/min), `RL_AUTH_ACCOUNT` (10/min), `RL_FORM_IP` (5/min) | bound |
| R2 bucket | `carbonseed-files` | **not created** — R2 not enabled on the account (code 10042) |
| Hyperdrive | `carbonseed-db` | created in the morning by `npm run cf:connect-db` |

## Local state left behind

- `.env` (gitignored) has `LOCAL_PG_ADMIN_URL` pointing to the throwaway cluster on port 54329; the cluster is still running. `DATABASE_URL` is empty.
- All throwaway databases (`carbonseed_migrations`, `carbonseed_setup_check`, every `carbonseed_test_*`) were dropped.
- `test-results/` (gitignored) holds the E2E screenshots, the Playwright HTML report and the live-smoke screenshots.
- Dev servers were stopped. No other local folder was touched.
