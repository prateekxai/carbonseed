# 10. Setup & operations

## Prerequisites
* Node 18+, a Cloudflare account (wrangler logged in), PostgreSQL 14+ (Neon).
* Python **3.11** only for the demo-data seed (`backend-fastapi/seed.py`).

## Backend (Hono on Cloudflare Workers)
```bash
cd backend
npm install
printf 'DATABASE_URL=postgresql://...\nSECRET_KEY=...\n' > .dev.vars   # local secrets (gitignored)
npm run dev                   # wrangler dev → http://localhost:8787
npm run typecheck
```
Deploy:
```bash
npx wrangler secret put DATABASE_URL     # paste the value without quotes
npx wrangler secret put SECRET_KEY       # same key the tokens are signed with
npm run deploy                           # → https://carbonseed-api.workspace-infoga.workers.dev
```
`wrangler.jsonc` sets the cron trigger (`* * * * *`, simulation), smart placement (runs the Worker
near the database) and `FRONTEND_URL`.

### Database and demo data
The tables come from the earlier FastAPI version. For a new database run it once to create the schema
and the demo data:
```bash
cd backend-fastapi && python3.11 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt && cp .env.example .env   # DATABASE_URL
python seed.py                                           # creates tables, demo industries, history
```
> Point `DATABASE_URL` at a database dedicated to Carbonseed: the seed writes to whatever it names.

## Frontend (Next.js static export on Cloudflare Pages)
```bash
cd frontend
npm install
npm run dev                   # http://localhost:3000 → API http://localhost:8787
npm run build                 # static site in frontend/dist
```
The Pages project `carbonseed` builds `frontend/` on every push to `main` (`npm run build`, output
`dist`). The API URL is `NEXT_PUBLIC_API_URL` if set, otherwise `http://localhost:8787` on localhost
and the deployed Worker everywhere else.

## Environment variables
| Variable | Where | Purpose |
|---|---|---|
| `DATABASE_URL` | Worker secret / `.dev.vars` | Neon Postgres URL |
| `SECRET_KEY` | Worker secret / `.dev.vars` | JWT signing key (HS256) |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `wrangler.jsonc` | token lifetime (1440) |
| `FRONTEND_URL` | `wrangler.jsonc` | extra CORS origin (localhost:3000/3001 and `*.carbonseed.pages.dev` are always allowed) |
| `NEXT_PUBLIC_API_URL` | frontend (optional) | API base URL override |

## Operating notes
* **Simulation:** runs only from the Worker's cron trigger. Do not also run the old FastAPI server
  against the same database, or both generate readings. After a gap (simulation switched off) each run
  back-fills up to one day per device, catching up over the following minutes (3 days at most).
* **Storage:** with simulation on, each device gets one row per `simulation_interval_sec` (15 s → ~5 800 rows/day).
  Raise the tick interval in *Simulation* to reduce it; raw rows older than 45 days are pruned.
* **Going live with hardware:** switch simulation off for that industry, then optionally remove
  synthetic rows: `DELETE FROM sensor_readings WHERE source IN ('simulator','seed')` (roll-ups built
  from them remain unless the industry's data is reset with `backend-fastapi/seed.py --reset`).
* **Database latency:** the Neon database is in AWS ap-southeast-2 (Sydney). Smart placement lets
  Cloudflare run the Worker near it once it has seen enough traffic; queries of one request run in
  parallel where possible.
* **Workers free plan:** 10 ms CPU per request. The API keeps CPU low (aggregation in SQL, PBKDF2
  instead of bcrypt). Old bcrypt password hashes cost ~300 ms to check once and are upgraded to PBKDF2
  on that login; if Cloudflare rejects such a login (error 1102), retry or reset that user's password.
  The Workers Paid plan removes this limit.
* **Grid factor:** update it in *Super admin → Settings* when CEA publishes a new baseline version.

## Verification checklist used for the Hono port
* Every endpoint the frontend uses returns 200 against the Neon data (local `wrangler dev` and the
  deployed Worker); auth errors 401/403/404 as before.
* Numbers compared with the FastAPI implementation on the same data: complete-period comparisons,
  FY totals and projection, all daily / weekly / monthly / yearly series buckets, and the four reports
  (summary, compliance, devices, breakdown, alerts) match.
* Device add / bad IP / duplicate IP / edit / OFF → `/ingest` 409 / ON → 201 / delete; electricity
  upsert + future-month rejection; owner cannot change the annual limit; industry onboarding + new
  owner login; forced simulation tick; cron ticks every minute.
