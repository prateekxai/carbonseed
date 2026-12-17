# Carbonseed

**Automated CO2 monitoring, reporting and compliance for Indian industry.**

ESP32 nodes on emission stacks measure direct CO2 (Scope 1). Each month the industry enters its
electricity consumption, which × the grid emission factor gives indirect CO2 (Scope 2).
Carbonseed adds them up, compares day / week / month, raises alerts when increases cross the
industry's thresholds or the annual limit is at risk, and generates daily, weekly, monthly and
yearly compliance reports in one click.

📚 **Full documentation: [`docs/`](docs/README.md)** — product, architecture, methodology, alerts,
reports, device protocol, simulation, API, data model, setup, roadmap.

## Structure
```
backend/          Hono API on Cloudflare Workers + Neon Postgres – ingestion, CO2 engine, alerts,
                  reports, simulation (cron every minute)
frontend/         Next.js 14 static export on Cloudflare Pages – homepage, industry panel
                  (/dashboard), super-admin console (/admin)
backend-fastapi/  previous FastAPI version, kept for the demo-data seed script (seed.py)
esp32/      old Arduino firmware, to be rewritten for CO2 (contract: docs/06)
docs/       Documentation
```

## Live
* Frontend: https://carbonseed.pages.dev (Cloudflare Pages, built from `frontend/` on every push to `main`)
* API: https://carbonseed-api.workspace-infoga.workers.dev (Cloudflare Worker `carbonseed-api`)

## Quick start
```bash
# backend (Hono on a local Worker runtime)
cd backend && npm install
printf 'DATABASE_URL=postgresql://...\nSECRET_KEY=...\n' > .dev.vars
npm run dev                     # http://localhost:8787
npm run deploy                  # wrangler deploy (secrets: wrangler secret put DATABASE_URL / SECRET_KEY)

# frontend
cd frontend && npm install && npm run dev   # http://localhost:3000 (talks to localhost:8787)

# demo data (once, Python 3.11) – see docs/07
cd backend-fastapi && pip install -r requirements.txt && python seed.py
```

## Demo logins
| Role | Email | Password |
|------|-------|----------|
| Super admin | admin@carbonseed.io | admin123 |
| Industry admin (Steel Forge Industries) | owner@steelforge.in | password123 |
| Operator (Steel Forge Industries) | operator@steelforge.in | password123 |
| Industry admin (Chemical Processing Ltd) | owner@chemprocessing.in | password123 |
| Industry admin (Aravali Clinker Works) | owner@aravaliclinker.in | password123 |
| Industry admin (Noyyal Textile Processors) | owner@noyyaltextiles.in | password123 |

## How it works
```
Stack ─► ESP32 node (CO2 %, flue temp, velocity) ─► POST /ingest ─► kg CO2/h ─► hourly roll-up ┐
Electricity bill ─► monthly kWh × grid factor ─────────────────────────────────────────────────┤
                                                                                              ▼
                   comparisons · threshold alerts · annual-limit projection · reports (PDF / CSV)
```
Until the hardware is installed the super admin switches on **simulation**, which feeds every
device with synthetic readings in exactly the device format through the same pipeline (a Cloudflare
cron trigger runs it every minute).

## License
Proprietary - Carbonseed 2026
