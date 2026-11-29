# Decisions taken without you

Each entry: what was ambiguous → what I chose → why. Newest decisions are appended at the end of each section.

## Environment and tooling

1. **Active `gh` account.** This terminal's active gh account is `prateekhbtu`, which cannot see the private `prateekxai/carbonseed` repo. I did **not** switch the global active account. Git pushes go through the existing `git@github-stable:prateekxai/…` SSH rewrite in your global git config; `gh` calls use `GH_TOKEN=$(gh auth token --user prateekxai)` per command.
2. **Reference repo safety.** `../_reference/carbonseed-testing` was cloned with `--depth 1` and its push URL set to `DISABLED_reference_only`, so nothing can be pushed there by accident.
3. **Local Postgres.** The system `postgresql` service is disabled and starting it needs sudo, and there was no `.env` with `LOCAL_PG_ADMIN_URL`. I started a throwaway user-level PostgreSQL 18 cluster (same binaries, `initdb` into the session scratch directory, TCP only on `127.0.0.1:54329`) and wrote `LOCAL_PG_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:54329/postgres` into your gitignored `.env`. `.env.example` uses the conventional `127.0.0.1:5432` — point it at your own local server. Nothing ever touched Neon.
4. **Pinned versions.** npm's `latest` tags were newer than the spec in places:
   - `prisma@latest` is `8.0.0-rc.36`; the spec says Prisma 7, so Prisma / `@prisma/client` / `@prisma/adapter-pg` are pinned to **7.10.1**.
   - `typescript@latest` is 7.0 (native port); `typescript-eslint` requires `<6.1`, so TypeScript is **~6.0.3**.
   - `react-router@latest` is 8.x; I used the stable **7.x** line.
   - Everything else is current: Vite 8, Vitest 5, React 19.3, Tailwind 4.3, Hono 4.13, zod 4, wrangler 4.169.
5. **`npm audit`** reports 3 high-severity advisories, all in `effect`, a transitive dependency of the Prisma **CLI** (dev-time only, never bundled into the Worker). The suggested fix downgrades Prisma to 6.x, so I left it.

## Database and Prisma

6. **Two generated clients from one schema.** Prisma 7's `prisma-client` generator emits a runtime-specific client. The Worker needs `runtime = "workerd"` (the query compiler WASM is imported as a module, which wrangler bundles), while the Node setup/seed scripts need `runtime = "nodejs"`. The schema has two generators: `packages/db/src/generated/workerd` and `.../node`. Both are gitignored and regenerated on `npm install` (postinstall).
7. **Datasource URL** lives in `packages/db/prisma.config.ts` (Prisma 7 removed `url` from the schema). It loads the repo-root `.env`; when `DATABASE_URL` is empty a placeholder URL keeps `prisma generate` working in CI. `scripts/setup.ts` refuses to run without a real `DATABASE_URL`.
8. **`prisma migrate dev` guard.** `npm run migrate:dev -w @carbonseed/db` refuses any host other than localhost/127.0.0.1/::1, because `migrate dev` may reset the target database. You only ever run `db:setup` (which uses `migrate deploy`) against Neon.
9. **Table names** are snake_case plurals via `@@map` (`audit_events`, `activity_data`, …); column names stay camelCase (Prisma default).
10. **Numbers are `Float` (double precision)**, not `Decimal`, to keep JSON/RPC types simple. Values are rounded at display and report time.
11. **Extra models** beyond the spec list: `Template` (CBAM column mapping, Tally ledger presets, HSN→CN overrides, report templates), `Reminder` (output of the daily cron), `LeadNote` (admin notes on leads).
12. **Append-only rules in a custom SQL migration** (`20261128231037_audit_events_append_only`): triggers block `UPDATE`, `DELETE` and `TRUNCATE` on `audit_events`, plus CHECK constraints on the hash format. I applied the same append-only trigger to `corrections`, since the spec says originals are never updated.
13. **Corrections to approved activity data** never edit rows: a correction inserts a new `activity_data` row with `supersedesId` pointing at the old one, plus a `corrections` row. Current data means "rows that nothing supersedes".
14. **Audit chain.** One hash chain per company plus a `platform` chain. `hash = SHA-256(prevHash + "\n" + canonical JSON of the event)`, genesis `prevHash` = 64 zeros. Writers take `pg_advisory_xact_lock(hashtext('audit:'+chain))` inside the transaction, so concurrent writes cannot fork a chain. The same code (`packages/shared/src/audit.ts`) is used by the Worker, the seed and the verifier.

## Seeding

15. **Seed admin password vs. the Worker's pepper.** `db:setup` runs on your laptop and cannot know the Worker secret `PASSWORD_PEPPER`. Since the algorithm is stored with every hash, the seed writes `pbkdf2-sha256` (100k iterations, per-user salt, no pepper), and the Worker transparently **re-hashes to `pbkdf2-sha256+hmac-pepper` on the first successful login**. If you put `PASSWORD_PEPPER` in `.env`, the seed peppers immediately. The integration tests cover this upgrade path.
16. **Emission factors.** No numbers are seeded. The base seed creates placeholder rows (`value = null`, `isPlaceholder = true`) naming the source to use: CEA CO2 Baseline Database (grid electricity), IPCC 2006 Vol. 2 (fuels), European Commission CBAM default values (two example HS headings). The calculation engine flags activities whose factor has no value.
17. **Demo factors.** In `DEMO_MODE` only, a separate factor version `demo-1.0` with the value **1.0**, labelled "DEMO ONLY — illustrative value 1.0, not a published emission factor", lets the demo companies show a complete calculation. Factors flagged `isDemo` are only ever applied to companies flagged `isDemo`.
18. **HSN→CN overrides** seed HS6 headings only (e.g. 7318 15 screws and bolts), with `cn8 = null` and status `confirm_8_digit_cn`. I did not guess 8-digit CN codes.
19. **Demo data** covers April–October 2026. April–September are approved; October bills and invoices are left pending so the review queue has work. Demo documents have no R2 object (`r2Key` starts with `demo/`); the API renders a labelled placeholder PDF on demand. Demo users share `DEMO_PASSWORD`, or a random password printed once when it is unset.

## API

20. **Env is an explicit module type** (`apps/api/src/env.ts`), not a generated global, so the web app's typed Hono RPC client can import `AppType` from the API's emitted declarations (`apps/api/dist-types`, built by `npm run typecheck`).
21. **Company scoping.** All company routes live under `/api/c/:companyId/*`. A middleware loads the caller's membership; a non-member gets 404, not 403, so the existence of other companies is not revealed. Platform users (super_admin/staff) without membership get read-only "view as company"; **every** such request appends an `admin.view_as` audit event. The one write they can make is review decisions (done-for-you service).
22. **Pending companies.** Until a super_admin approves a signup, the owner can read only the bare company record; every other company route returns `403 company_pending`.
23. **Session cookie** `cs_session`: HttpOnly, Secure, SameSite=Lax, Path=/, no `Domain` attribute. A host-only cookie is scoped to exactly `carbonseed.pages.dev`, which is stricter than setting `Domain`. Unsafe methods also require a same-origin `Origin` header (CSRF defence in depth).
24. **Rate limits.** Workers Rate Limiting bindings: `RL_AUTH_IP` 30/min, `RL_AUTH_ACCOUNT` 10/min, `RL_FORM_IP` 5/min. Login, signup and /pilot are checked per IP and per account before any hashing. When the binding is missing, a Postgres fixed-window limiter (`rate_limits` table) is used; with neither binding nor DB (local dev), an in-isolate memory limiter. A `[env.test]` section in `wrangler.toml` (never deployed) raises per-IP limits so local E2E runs aren't throttled.
25. **Unknown-account logins** still run one PBKDF2 verification against a dummy hash, so response timing doesn't reveal whether an email exists.
26. **`GET /api/auth/session` always returns 200** (`user: null` when signed out or when there is no database), so public pages never log console errors.

## Data in and review (step 4)

27. **Signed URLs without R2 API credentials.** R2 presigned URLs need an S3 API token (an extra secret). Instead the API issues its own short-lived links: `/api/files/:kind/:id?exp=…&sig=…`, HMAC-SHA-256 with `SESSION_SECRET`, valid for 5 minutes, bound to the resource and file index. The Worker streams the object from the private bucket binding. The bucket is never public.
28. **Uploads go through the API** (multipart, max 15 MB) rather than direct-to-R2, so type, extension and magic bytes are all checked before anything is stored. Re-uploading an identical file (same SHA-256 in the same company) returns `409 duplicate_document`, so the same data can't be counted twice.
29. **Everything goes through review.** Tally vouchers, meter CSV summaries and manual entries become pending extractions like AI-read bills; only approval creates activity data. A Tally ledger-only match (for example an electricity payment) has no quantity: the reviewer must enter kWh from the bill before approving.
30. **Meter CSV template**: `date, meter_id, kwh, max_demand_kva, power_factor`, one row per day per meter, summarised into one pending entry per meter per month. Bad rows are reported (row number + reason) without failing the whole file.
31. **MockProvider** derives values deterministically from the file's SHA-256 (the same file always gives the same "extraction"), uses the uploader's period and the site's DISCOM/contract demand when known, and is labelled "Simulated extraction" in the review screen.
32. **Edits need reasons.** In the review screen every changed value must have a reason of at least 3 characters before Approve is enabled; the server enforces the same rule.

## Calculation (step 5)

33. **Factor selection**: same key as the activity category, valid for the activity period (`validFrom ≤ start`, `validTo` empty or `≥ end`), with a value. Real factors are preferred over demo factors, then the newest `validFrom`. Factor units are `kgCO2e/<activity unit>` (or `tCO2e/…`). Activity units are converted where safe (t↔kg, MWh↔kWh, kL↔litre); anything else is flagged `unit_mismatch` and left out of the totals.
34. **Allocation**: each process's emissions are shared across the products recorded for that process, in proportion to production weight. Site-wide activity (no process) is shared by total production weight. If a process has no production of its own, its emissions are shared across all products and the run is flagged.
35. **Runs** move through draft → reviewed → locked (owner or compliance officer reviews; only the owner locks). A run can't be locked while any extraction overlapping its period is pending, if its stored hash no longer matches its contents, or if approved data changed since it was created. Once a period is locked, approvals and corrections inside it are refused (`409 period_locked`).
36. **Default period** on the emissions and insights pages is the current Indian fiscal year (1 April – 31 March).
37. **Insight thresholds** are company settings, with defaults PF 0.90, contract demand under-use below 75% for 3 consecutive months, and a ±5% price change. The text never quotes tariff rules, only the numbers from the company's own bills.
38. **Chart colours**: blue `#257de0` = electricity / Scope 2, orange `#f47230` = fuel / Scope 1, on every chart. The pair was checked with the dataviz palette validator (CVD ΔE 26.6, pass). Orange is below 3:1 contrast on white, so every chart has a legend and a table of the same numbers.

## Reports and records (step 6)

39. **Report language.** Generated reports (XLSX/PDF/DOCX/ZIP) are in English, since they go to EU importers, verifiers and listed customers. The app UI stays bilingual.
40. **Which numbers a report uses.** If a calculation run is chosen, the report uses it; otherwise the latest *locked* run for exactly that period; otherwise live approved data. The report states which. The CBAM pack PDF is watermarked "NOT LOCKED" when it isn't based on a locked run.
41. **Monitoring plan**: an editable DOCX (`docx`) with "DRAFT FOR VERIFIER REVIEW" in every page header and footer, plus a PDF (`pdf-lib`) with a diagonal "Draft for verifier review" watermark on every page. The `docx` library has no true watermark API, so the DOCX uses header text instead.
42. **BRSR supplier sheet** converts electricity to GJ exactly (1 kWh = 0.0036 GJ). Fuel energy in GJ is left blank with a note, because it needs supplier calorific values, which we do not invent.
43. **Verification pack** contents: `data/*.csv` (all activity versions, extractions, corrections, factors), `calculation_runs/*.json`, `audit/` (CSV, JSONL and chain verification result), `evidence/` (source files, capped at 60 MB per pack with an index noting anything left out) and `manifest.json` + `MANIFEST.sha256`, which can be checked with `sha256sum -c`. Demo documents are rendered as labelled placeholder PDFs.
44. **Compliance records** are ordinary editable records labelled "Record-keeping support" (unlike activity data, they are not append-only), and every create or edit is audit-logged. The daily cron creates reminders for SPCB consents expiring within 30 days and pilots ending within 14 days. The overview also checks consent expiry live, so reminders show before the cron first runs.
45. **Worker bundle size** is about 2.1 MB gzipped (Prisma query compiler, `docx`, `pdf-lib`, SheetJS). That is inside the Workers free-plan limit of 3 MB, but it leaves limited headroom.

## Admin panel (step 7)

46. **Cross-company review queue.** The admin queue lists pending extractions from every company. Opening one goes to that company's review screen in view-as mode, where platform users may approve or reject (the only write view-as allows) and every request is audit-logged.
47. **Templates are versioned.** Saving a template in the admin JSON editor creates version n+1 and deactivates the old one, so earlier reports can always be traced to the template they used.
48. **Factor versions in use are frozen.** Editing is allowed only for versions not referenced by any calculation run (checked with a JSON query over `calculation_runs.factorVersions`); otherwise the admin adds a new version. Demo factors can't be edited.
49. **Admin invite and reset links** are shown once in a copy box, and only the token's SHA-256 is stored. Staff cannot create reset links for super_admins.

## Deployment and docs (steps 9–11)

50. **Deploying without R2.** R2 is not enabled on the Cloudflare account (`code: 10042`), and a Worker can't deploy with a binding to a bucket that doesn't exist. `wrangler.toml` keeps the canonical `FILES` binding (local dev and tests use simulated R2); `npm run deploy:api` (`scripts/deploy-api.mjs`) probes the bucket and, when it is missing, deploys from a temporary copy of the config without that one binding, printing a warning. The code treats `FILES` as optional: file routes return `503 storage_not_configured`, and `/api/health` reports `storage`. Once the bucket exists, the next deploy includes the binding automatically.
51. **`cf:connect-db` also handles R2.** Besides creating or updating Hyperdrive `carbonseed-db` and writing its id into `wrangler.toml`, it creates the private R2 bucket when R2 is enabled, so your listed morning steps produce a complete setup.
52. **Report files.** `docs/REPORT.md` is the status report required by §13; `docs/OVERNIGHT_REPORT.md` is the step-by-step log; `docs/reference-notes.md` lists what was reused from the old repo.
53. **Open Graph image** (`apps/web/public/og.png`, 1200×630) was rendered from an HTML card with Playwright, using the site's own palette and copy.
