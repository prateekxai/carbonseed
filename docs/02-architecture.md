# 2. Architecture

```mermaid
flowchart LR
  subgraph Plant
    N1[ESP32 node · stack 1]
    N2[ESP32 node · stack 2]
  end
  SIM[Simulation · cron every minute<br/>synthetic device payloads]
  N1 -- POST /ingest --> API
  N2 -- POST /ingest --> API
  SIM -- same pipeline --> PIPE
  subgraph API[Hono API · Cloudflare Worker]
    PIPE[Ingestion pipeline<br/>flow normalisation · kg CO2/h · interval integration]
    ROLL[(emission_hourly<br/>roll-up)]
    RAW[(sensor_readings<br/>raw, 45 days)]
    ENG[Analytics engine<br/>comparisons · projection]
    AL[Alert rules]
    REP[Report builder<br/>JSON · CSV · HTML/PDF]
    PIPE --> RAW
    PIPE --> ROLL
    ROLL --> ENG --> AL
    ROLL --> REP
    ELEC[(electricity_entries<br/>Scope 2)] --> ENG
    ELEC --> REP
  end
  API -- REST/JSON --> FE[Next.js frontend<br/>/dashboard · /admin]
```

## Components

| Layer | Tech | Location |
|---|---|---|
| Edge | ESP32 + NDIR CO2 sensor + flue temperature + pitot/DP velocity sensor | `esp32/` (old firmware, to be rewritten; contract in [06](06-device-protocol.md)) |
| API | Hono on Cloudflare Workers, Neon Postgres via `@neondatabase/serverless` (HTTP) | `backend/src` |
| Frontend | Next.js 14 (app router, static export), Tailwind, framer-motion, Recharts — Cloudflare Pages | `frontend/src` |

## Backend layout

```
backend/
  wrangler.jsonc        Worker config: name carbonseed-api, cron "* * * * *", smart placement
  src/
    index.ts            app, CORS, error handling, cron (simulation) handler
    db.ts               Neon HTTP client (query, one, transaction)
    auth.ts             JWT (HS256), password hashing (PBKDF2; old bcrypt hashes upgraded on login),
                        access helpers: which factory a request may touch
    time.ts             IST periods, financial year, labels
    emissions.ts        physics, ingestion pipeline (batched insert + hourly upsert), SQL aggregation,
                        comparisons, series, annual projection, overview, alert rules
    synthetic.ts        synthetic chimney-emission generator (device payload format)
    simulation.ts       one simulation run (cron / "push a tick"), back-fill, raw-data retention
    reports.ts          report assembly + CSV + print-ready HTML
    routes/
      auth.ts           login (role-based redirect), signup, users
      factories.ts      industry CRUD (thresholds, limit, details)
      devices.ts        devices: add (name + IP + chimney diameter) / edit / toggle / delete
      data.ts           POST /ingest (identified by IP), alerts list / acknowledge / resolve
      emissions.ts      overview, series, comparisons, live; electricity (Scope 2); reports
      admin.ts          super-admin overview, platform config, onboarding, simulation switches; simulator API
```

## Key design decisions

* **One ingestion pipeline.** Real device data, simulated data and batch uploads all go through
  `Ingestor` in `emissions.ts`. Nothing downstream can tell them apart, so what is demonstrated
  today is what runs with hardware tomorrow.
* **Hourly roll-up as the source of truth for analytics.** Every reading is folded into
  `emission_hourly` with an atomic `INSERT … ON CONFLICT DO UPDATE`. Raw readings are kept 45 days;
  roll-ups are kept forever.
* **Aggregation in SQL.** Workers have little CPU per request, so period sums (with pro-rated
  boundary hours), series buckets and report breakdowns are computed by Postgres; the Worker only
  receives a few rows per device.
* **IST-aligned buckets.** Roll-up hours are IST hours (xx:30 UTC) so IST day / week / month /
  financial-year boundaries never split a bucket.
* **Simulation from a cron trigger.** Every minute the Worker's `scheduled` handler runs one
  simulation round (readings at `simulation_interval_sec` spacing inside the minute, back-fill after a
  gap, one industry's alert rules, raw-data pruning every 6 h). No server needs to stay up.
* **Schema.** The tables were created by the earlier FastAPI version (`backend-fastapi/app/schema_sync.py`);
  the Worker uses them as they are.

## Frontend layout

```
frontend/src/
  lib/api.ts                      fetch wrapper (token, errors), shared types, CSV / PDF helpers
  lib/format.ts                   Indian number formatting, IST dates, colours
  app/page.tsx + components/*     marketing homepage (content updated, animations unchanged)
  app/login, app/signup           auth (login redirects admin → /admin, others → /dashboard)
  app/dashboard/page.tsx          industry panel
  app/admin/page.tsx              super-admin console (platform sections)
  app/admin/IndustryView.tsx      super-admin view of one industry (summary, reports, limits; no device list)
  app/components/panel/
    Shell.tsx                     sidebar + header layout, icons
    ui.tsx                        cards, stats, pills, toggle, modal, limit bar …
    IndustryWorkspace.tsx         the industry panel tabs (/dashboard)
    tabs/*.tsx                    Overview, Analytics, Devices, Electricity, Alerts, Reports, Settings
```
