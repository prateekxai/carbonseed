# 3. Emission methodology

## Scope 1 – stack measurement

Each node reports, per reading:

| Quantity | Sensor | Unit |
|---|---|---|
| CO2 concentration | NDIR CO2 sensor (stack range, 0–30 % v/v) | % v/v |
| Flue gas temperature | thermocouple | °C |
| Flue gas velocity | pitot tube / differential pressure | m/s |
| Ambient pressure | barometric sensor | hPa |

### 1. Volumetric flow (normalised)

```
A        = π · D² / 4                                   stack cross-section (m²), D from node config
Q_actual = v · A · 3600                                 m³/h at stack conditions
Q_N      = Q_actual · 273.15 / (273.15 + T_flue) · P / 101.325     Nm³/h (0 °C, 101.325 kPa)
```
If a node already reports `flow_nm3h` (e.g. from a flow meter), that value is used directly.

### 2. CO2 mass rate

```
CO2 (kg/h) = CO2% / 100 · Q_N (Nm³/h) · 1.977 kg/Nm³
```
1.977 kg/Nm³ is the density of CO2 at 0 °C and 101.325 kPa.

### 3. Mass per reading (integration)

```
Δt     = time since the node's previous reading, capped at 2 × sampling interval
CO2_kg = CO2 (kg/h) · Δt / 3600
```
The cap prevents one reading from being stretched over a long outage. Outages therefore show up as
missing data (and lower "data availability" in reports) rather than invented emissions. The first
reading of a node uses one sampling interval.

### 4. Roll-up
Each reading's `CO2_kg` is added to `emission_hourly(device, IST hour)` together with sample count,
sums of CO2 %, flow and flue temperature, and the peak rate. Every total in the product is a sum of
these hourly buckets. Partial hours at the edge of a comparison window are pro-rated; the running hour
is counted as measured so far.

### Worked example (seed: Steel Forge, Node 1)
CO2 = 8.6 %, flue 207 °C, velocity 15.3 m/s, D = 0.9 m, P = 1006 hPa
→ Q_actual = 15.3 · 0.636 · 3600 = 35 030 m³/h → Q_N ≈ 19 800 Nm³/h
→ 0.086 · 19 800 · 1.977 ≈ **3 370 kg CO2/h** → 280 kg per 5-minute reading.

## Scope 2 – electricity

```
Scope 2 (kg) = kWh (monthly bill) · grid emission factor (kg CO2/kWh)
```
* Default factor **0.727 kg CO2/kWh** – weighted average of the Indian grid, CEA CO2 Baseline
  Database v20.0 (FY 2023-24). CEA publishes revised versions; the super admin updates the factor in
  *Settings*. Check the latest CEA version before final regulatory submissions.
* The factor in force when a month is saved is **stored with that month**; changing the factor later
  does not silently rewrite history (re-save a month to recompute it).
* Scope 2 exists per calendar month only, so day and week views show Scope 1; month and year views
  show Scope 1 + Scope 2.

## Periods

* All periods are in **IST**. Day = 00:00–24:00 IST; week = Monday–Sunday (ISO); month = calendar
  month; **financial year = 1 April – 31 March** (e.g. FY 2026-27).
* Storage is UTC; conversion happens in `services/timeutil.py`.

## Annual limit & projection

Each industry can have an **annual permitted CO2** (tonnes per FY), set by the super admin.
```
Scope 1 projected = Scope 1 YTD + (Scope 1 YTD / days with data) · days left in FY
Scope 2 projected = Scope 2 entered + average entered month · months not yet entered
Projected use     = (Scope 1 projected + Scope 2 projected) / annual limit
```
≥ 90 % → *Approaching limit* (warning), > 100 % → *Projected to exceed* (critical).

## Data quality

* **Data availability** per node in reports = hours with data / hours in the period.
* Readings with missing CO2 % or flow are stored but contribute no CO2 (e.g. a device that sends only CO2 %).
* A node switched OFF by the industry is rejected at `/ingest` (HTTP 409) and skipped by the simulator.
