# 7. Simulation & demo data

ESP32 hardware is not installed yet. Two mechanisms make the product behave exactly as if it were.

## 1. Demo history (`backend-fastapi/seed.py`)

| Data | Range | Resolution |
|---|---|---|
| Raw stack readings | last 28 days | every 5 min per node (~8 000 per node) |
| Hourly CO2 roll-ups | 1 April (FY start) → now | hourly |
| Electricity (Scope 2) | April → last month | monthly |
| Alerts | replayed once per day over the last 3 weeks + stack spikes | – |

Demo industries and devices (each industry has "Device 1" and "Device 2"; the source and fuel below
are only the simulator profile and are not shown in the panels):

| Industry | Pattern | Device 1 ; Device 2 (source · fuel · design flow · CO2) |
|---|---|---|
| Steel Forge Industries, Pune | continuous | Reheating furnace · furnace oil · 18 000 Nm³/h · 8.5 % ; Boiler · coal · 6 500 · 11.5 % |
| Chemical Processing Ltd, Vadodara | continuous | Thermic fluid heater · coal · 9 000 · 12 % ; Gas boiler · natural gas · 7 000 · 8 % (switched off 4 days ago) |
| Aravali Clinker Works, Chittorgarh (cement) | continuous | Kiln main stack · pet coke · 60 000 · 22 % ; Captive power plant · coal · 28 000 · 13 % |
| Noyyal Textile Processors, Tiruppur | two shifts, low on Sundays | Coal boiler · coal · 9 000 · 12 % ; Thermic fluid heater · biomass · 4 000 · 10 % |

Built-in scenarios so every screen has something to show:
* **Steel** – current week ≈ +13 % vs last week → weekly alert; projected at ~94 % of limit (*Approaching*).
* **Chemicals** – falling week (one device off) → green; ~78 % of limit.
* **Cement** – yesterday +20 % → daily alert; projected ~104 % of limit → critical *Projected to exceed*.
* **Textiles** – +6–7 % week (below threshold); ~71 % of limit.

Annual limits are calibrated from the generated data so these states hold on whatever date the
seed is run.

```bash
cd backend
python seed.py            # create / top up (never deletes users or other data)
python seed.py --reset    # regenerate the demo industries' emission data
python seed.py --no-sim   # do not switch the live simulation on
```
The seed keeps the original demo logins and creates the two new ones. Industries that already have
data are skipped unless `--reset` is given.

## 2. Live simulation (super admin → Simulation)

* **Master switch** (`platform_config.simulation_enabled`) and a **per-industry switch**
  (`factories.simulation_enabled`). Both must be ON.
* A Cloudflare cron trigger runs the simulation **every minute**. Each run generates readings at
  `simulation_interval_sec` spacing (default 15 s → 4 readings per device per minute, 5–300 s) for
  every switched-ON device of each selected industry and pushes them through the normal ingestion
  pipeline (roll-up, spike check). Period / annual alert rules run for one industry per minute
  (round-robin). *Push one tick now* runs one round immediately.
* **Catch-up:** if a device has been silent for more than 2 × its sampling interval (simulation was
  off) the gap is back-filled at the sampling interval (max 3 days, up to one day per run) — the same
  thing a real device does when it replays its offline buffer. This keeps daily totals continuous.
* Switching a device OFF in *Devices* stops its stream; switching it ON starts a fresh window (no back-fill
  for the time it was deliberately off).
* Raw readings older than 45 days are pruned; roll-ups stay.

## Synthetic model (`backend/src/synthetic.ts`)

```
load(t)   continuous: 0.93 + 0.04·sin(2π(h−15)/24), Sunday ×0.97
          two-shift : 0.95 between 06–22 h, 0.30 at night, linear ramps, Sunday ×0.45
trend(d)  week-level scenario multiplier (table above); older weeks: seasonal ±5 % + random ±4 %
noise     AR(1) (τ = 30 min, σ ≈ 2 %) + white noise
upset     ~0.15 per node per day: 10–25 min at +35…60 % CO2 rate
flow      = design_flow · load · trend · √upset · (1 + AR)
CO2 %     = design_CO2 · (0.9 + 0.1·load) · √upset
flue T    = fuel base temperature · (0.85 + 0.15·load)
velocity  = flow at flue conditions / stack area      (the backend converts it back)
```

## Simulator API

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /simulator/synthetic?device_id=&minutes=&interval_sec=` | any user with access to the device (`device_id` = internal device code) | Returns the payloads the device would send over the window (not stored), with the derived flow and kg/h |
| `POST /simulator/tick` | super admin | Run one simulation round immediately |
| `GET /simulator/status` | super admin | Switches, interval, loop counters, per-industry state |
| `POST /simulator/ingest-batch` | owner / admin | Push hand-written payloads through the real pipeline |
| `PUT /admin/config` | super admin | `simulation_enabled`, `simulation_interval_sec` |
| `POST /admin/industries/{id}/simulation?enabled=` | super admin | Per-industry switch |

Simulated rows are tagged `sensor_readings.source = 'simulator'` (seed rows `'seed'`, hardware
`'device'`), so they can be removed later with one query once real hardware is live.
