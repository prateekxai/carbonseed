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
backend/    FastAPI + PostgreSQL – ingestion, CO2 engine, alerts, reports, simulator
frontend/   Next.js 14 – homepage, industry panel (/dashboard), super-admin console (/admin)
esp32/      Arduino firmware (legacy payload; CO2 firmware pending – see docs/06)
docs/       Documentation
```

## Quick start
```bash
# backend (Python 3.11)
cd backend && python3.11 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # set DATABASE_URL to a Carbonseed database
python seed.py                  # demo industries, nodes, 4 weeks of readings, FY history
uvicorn app.main:app --reload   # http://localhost:8000/docs

# frontend
cd frontend && npm install && npm run dev   # http://localhost:3000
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
Until the hardware is installed the super admin switches on **simulation**, which feeds every node
with synthetic readings in exactly the ESP32 format through the same pipeline.

## License
Proprietary - Carbonseed 2026
