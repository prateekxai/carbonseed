# 10. Setup & operations

## Prerequisites
* Python **3.11** (the pinned requirements do not build on 3.13+), Node 18+, PostgreSQL 14+.

## Backend
```bash
cd backend
python3.11 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # set DATABASE_URL, SECRET_KEY, FRONTEND_URL
python seed.py                # demo industries, nodes, ~4 weeks of readings, FY history, alerts
uvicorn app.main:app --reload # http://localhost:8000  (docs at /docs)
```
On startup the API syncs the schema (creates new tables / adds new columns) and starts the simulation
loop. Seeding takes about a minute against a local database.

> **Database choice.** Point `DATABASE_URL` at a database dedicated to Carbonseed. Schema sync and the
> seed only add tables, columns and rows, but they do write to whatever database the URL names.

Quick local Postgres with Docker/Podman:
```bash
docker run -d --name carbonseed-pg -e POSTGRES_USER=carbonseed -e POSTGRES_PASSWORD=password \
  -e POSTGRES_DB=carbonseed -p 5432:5432 postgres:16-alpine
# DATABASE_URL=postgresql://carbonseed:password@localhost:5432/carbonseed
```

## Frontend
```bash
cd frontend
npm install
cp .env.example .env.local    # NEXT_PUBLIC_API_URL=http://localhost:8000
npm run dev                   # http://localhost:3000
```

## Environment variables
| Variable | Where | Purpose |
|---|---|---|
| `DATABASE_URL` | backend | Postgres URL |
| `SECRET_KEY`, `ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES` | backend | JWT |
| `FRONTEND_URL` | backend | extra CORS origin (localhost:3000/3001 and `*.pages.dev` are always allowed) |
| `DISABLE_SIMULATION_LOOP=1` | backend | do not start the simulation loop in this process |
| `NEXT_PUBLIC_API_URL` | frontend | API base URL |

## Operating notes
* **Multiple workers / replicas:** run the simulation loop in exactly one process
  (`DISABLE_SIMULATION_LOOP=1` everywhere else), otherwise each process generates readings.
* **Sleeping hosts (e.g. free Render tier):** while asleep no readings are generated; on wake-up the
  loop back-fills up to 3 days at each node's sampling interval.
* **Storage:** with simulation on, each node produces one row per tick (15 s → ~5 800 rows/day).
  Raise the tick interval in *Simulation* to reduce it; raw rows older than 45 days are pruned.
* **Going live with hardware:** switch simulation off for that industry, then optionally remove
  synthetic rows: `DELETE FROM sensor_readings WHERE source IN ('simulator','seed')` (roll-ups built
  from them remain unless the industry's data is reset with `seed.py --reset`).
* **Database latency:** every screen needs ~10 queries. Run the API in (or near) the database's region:
  from India to the current Neon database (AWS ap-southeast-2, Sydney) one round trip is ~300 ms and the
  overview takes ~5 s; co-located it is well under a second. Endpoints are plain `def` (run in a thread
  pool) and the simulation loop does all DB work in a worker thread, so slow queries never block
  other requests.
* **Grid factor:** update it in *Super admin → Settings* when CEA publishes a new baseline version.

## Verification checklist used during development
* `python seed.py` on an empty Postgres → 4 industries, 8 nodes, ~63 k raw readings, ~50 k hourly rows.
* API smoke test: login (owner/admin), overview, series, comparisons, live, all four reports in JSON /
  CSV / HTML, electricity upsert + future-month rejection, node add → switch off → `/ingest` 409 →
  delete, legacy ESP32 payload accepted, simulation tick, back-fill after a 1 h gap (11 readings at
  5 min), master switch off → no readings.
* `npx tsc --noEmit` and `next build` pass; every dashboard and admin screen was rendered in headless
  Chrome against the seeded API.
