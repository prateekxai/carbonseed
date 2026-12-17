# 1. Product overview

## The problem

Under CPCB / SPCB norms an industry has to keep records of what it emits and periodically
report it. Today this is manual: stack readings in logbooks, electricity bills converted to CO2
by hand, and an annual compliance report assembled under deadline. It is tedious, error-prone
and only ever looks backwards.

## What Carbonseed does

We measure **only CO2**, and we do four things with it: **sense, compare, alert, report**.

```
           ┌──────────────── Scope 1 (direct) ────────────────┐
 Stack ──► │ ESP32 node: CO2 %, flue temp, flue velocity       │ ──► kg CO2/h, every 5 min
           └───────────────────────────────────────────────────┘
           ┌──────────────── Scope 2 (indirect) ──────────────┐
 Bill  ──► │ Monthly kWh entered by the industry × grid factor │ ──► t CO2 per month
           └───────────────────────────────────────────────────┘
                                  │
                 Total CO2 = Scope 1 + Scope 2
                                  │
     day-over-day · week-over-week · month-over-month comparisons
     threshold alerts · annual-limit projection
     daily / weekly / monthly reports · yearly compliance report (one click)
```

### Scope 1 – direct emissions (measured)
A node is installed **only on emission stacks** (chimney, kiln exhaust, boiler / furnace stack).
A factory can have several stacks, so several nodes (Node 1, Node 2, …). Every node posts a
reading every sampling interval (default 5 min). The cloud converts each reading to a CO2 mass
rate and integrates it over time. All nodes of a factory are consolidated into one picture.

### Scope 2 – indirect emissions (entered monthly)
Grinders, motors, compressors etc. run on grid electricity. At the end of each month the industry
enters the kWh from its electricity bill; the platform multiplies it by the national grid emission
factor (CEA CO2 Baseline Database, default 0.727 kg CO2/kWh). No live bill integration is needed.

### Total
`Total CO2 = Scope 1 + Scope 2`. Day and week views use Scope 1 (Scope 2 is only known per month);
month and year views use both.

## The two panels

### Industry panel (`/dashboard`) — one industry's admin
| Section | What it does |
|---|---|
| Overview | Live CO2 rate, today / this week / this month vs the same span of the previous period, 30-day chart by device, live CO2 chart, annual limit with year-end projection, device status, recent alerts, reminder when last month's electricity is missing |
| Analytics | Daily / weekly / monthly series with % change line and threshold line, "so far" and "last complete period" comparisons, period table, share by device |
| Devices | List of devices (name, IP, Working / Not sending data / Switched off, last data). Add a device with just name + IP address + chimney diameter; edit, switch ON/OFF, delete |
| Electricity | Enter / edit monthly kWh (kWh or MWh), live preview of Scope 2, history chart and table |
| Alerts | Active / acknowledged / resolved alerts, acknowledge & resolve, the rules in force |
| Reports | Daily, weekly, monthly and annual compliance report: preview, PDF (print) and CSV; generation log |
| Settings | Day / week / month alert thresholds, industry details printed on reports (CTO no., CPCB category); annual limit is read-only for the industry |

Roles: **factory_owner** manages everything of their industry; **operator** / **viewer** are read-only
(operators can acknowledge alerts). Only the owner adds, edits, switches or deletes devices.

### Super-admin console (`/admin`) — Carbonseed's own team
| Section | What it does |
|---|---|
| Overview | All industries side by side: today, week-to-date and month-to-date with change, FYTD Scope 1 + 2, projected use of annual limit, devices working, alerts, simulation state |
| Industry view | "Open" an industry: its CO2 summary (today / week / month, 30-day chart, annual compliance, devices working count, recent alerts), its reports, and the annual limit, alert thresholds and simulation switch set by the admin. Devices are not listed or managed here — that is the industry's job |
| Industries | Onboard a new industry together with its owner login, limit and thresholds |
| Simulation | Master switch, tick interval, per-industry stream switches, loop status, push a tick now |
| Settings | Grid emission factor and its source; methodology summary |
| Users | All users, change roles |

## End-to-end flow

1. **Onboard** – super admin creates the industry + owner login and sets the annual permitted CO2.
2. **Install** – the industry adds a device per chimney in *Devices* (name, IP address, chimney
   diameter). The device shows *Working* at its first reading.
3. **Sense** – every 5 min each device posts its IP, CO2 %, flue temperature, flue velocity and
   ambient pressure to `POST /ingest`.
4. **Compute** – the backend normalises the flow, computes kg CO2/h, integrates the interval and
   adds it to the hourly roll-up.
5. **Compare & alert** – day / week / month comparisons run continuously; increases above the
   industry's thresholds, stack spikes and annual-limit risk raise alerts.
6. **Month end** – the industry enters electricity kWh → Scope 2.
7. **Report** – any report (day, week, month, financial year) is generated on demand from the
   stored data, as PDF or CSV. No manual compilation.

Until the hardware is installed, the super admin switches on **simulation**, which feeds every node
with synthetic readings in exactly the ESP32 format (see [07](07-simulation-and-demo-data.md)).
