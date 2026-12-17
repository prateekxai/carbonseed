# 2. Architecture

```mermaid
flowchart LR
  subgraph Plant
    N1[ESP32 node · stack 1]
    N2[ESP32 node · stack 2]
  end
  SIM[Simulation loop<br/>synthetic ESP32 payloads]
  N1 -- POST /ingest --> API
  N2 -- POST /ingest --> API
  SIM -- same pipeline --> PIPE
  subgraph API[FastAPI backend]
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
| API | FastAPI, SQLAlchemy 2, PostgreSQL (Neon / any Postgres; SQLite also works for the engine) | `backend/app` |
| Frontend | Next.js 14 (app router), Tailwind, framer-motion, Recharts | `frontend/src` |

## Backend layout

```
backend/app/
  main.py              app, CORS, schema sync on start, starts the simulation loop
  models.py            SQLAlchemy models (see 09-data-model)
  schemas.py           Pydantic request/response models
  schema_sync.py       additive schema migration (adds new columns, never drops)
  deps.py              access helpers: which factory a request may touch
  routers/
    auth.py            login (role-based redirect), signup, users
    devices.py         stack nodes: add / configure / toggle / remove
    data.py            POST /ingest (ESP32), bulk upload, legacy data endpoints
    emissions.py       overview, series, comparisons, live stream, raw readings
    electricity.py     Scope 2 monthly entries
    alerts.py          alerts list / acknowledge / resolve
    reports.py         daily / weekly / monthly / annual reports, history
    admin.py           super-admin overview, platform config, onboarding, simulation switches
    simulator.py       synthetic data API, manual tick, status
    factories.py       factory CRUD (thresholds, limit, details)
  services/
    emissions.py       physics, ingestion pipeline, roll-up upsert, aggregation, comparisons, alert rules
    synthetic.py       synthetic stack-emission generator (ESP32 payload format)
    simulation.py      background loop, back-fill, raw-data retention
    report_builder.py  report assembly + CSV + print-ready HTML
    timeutil.py        IST periods, financial year
```

## Key design decisions

* **One ingestion pipeline.** Real ESP32 data, simulated data, batch uploads and seed data all go
  through `services/emissions.ingest_reading`. Nothing downstream can tell them apart, so what is
  demonstrated today is what runs with hardware tomorrow.
* **Hourly roll-up as the source of truth for analytics.** Every reading is folded into
  `emission_hourly` with an atomic `INSERT … ON CONFLICT DO UPDATE`. Comparisons, alerts and a
  whole financial-year report read a few thousand rows instead of hundreds of thousands. Raw
  readings are kept 45 days for drill-down; roll-ups are kept forever.
* **IST-aligned buckets.** Roll-up hours are IST hours (xx:30 UTC) so IST day / week / month /
  financial-year boundaries never split a bucket.
* **Additive schema sync.** `schema_sync.py` creates new tables and adds missing columns on startup,
  so an existing database upgrades in place without losing data.
* **Server-side simulation.** The simulator is an asyncio task in the API process: switching it on
  in the admin console is enough, no browser needs to stay open. When running several API workers
  set `DISABLE_SIMULATION_LOOP=1` on all but one.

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
