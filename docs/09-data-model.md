# 9. Data model

New tables are created automatically; new columns on existing tables are added by
`app/schema_sync.py` on startup (additive only).

## factories *(extended)*
| Column | Notes |
|---|---|
| name, location, industry, contact_email, contact_phone | existing |
| `cto_number` | SPCB consent-to-operate number (printed on reports) |
| `pcb_category` | red / orange / green |
| `annual_co2_limit_t` | permitted CO2 per financial year (t); admin only |
| `daily_threshold_pct` / `weekly_threshold_pct` / `monthly_threshold_pct` | alert thresholds (15 / 10 / 10) |
| `simulation_enabled` | per-industry synthetic stream switch |

## devices — CO2 devices on chimneys
| Column | Notes |
|---|---|
| device_id | internal device code, unique (auto `NODE-XXXXXX` for devices added in the panel) |
| `device_name` | e.g. "Device 1", set by the industry |
| `ip_address` | entered by the industry; how the device identifies itself on `/ingest`; unique among non-deleted devices |
| `stack_diameter_m` | chimney diameter, used to turn velocity into flow |
| `is_active` | ON / OFF switch |
| `archived` | deleted by the industry but kept (hidden) because it has emission history |
| last_seen | last reading |
| `sampling_interval_sec` | internal, default 300 |
| `fuel_type`, `design_flow_nm3h`, `design_co2_pct` | internal simulator profile / spike baseline fallback; not shown in the panels |

Old columns from the pre-CO2 schema (device_type, machine_name, location, firmware_version,
mac_address, stack_name, stack_height_m) are left in the database but no longer used.

## sensor_readings — raw
`co2_pct`, `flue_temp_c`, `velocity_ms`, `pressure`, `flow_nm3h` (derived), `co2_kg_h` (derived),
`co2_kg` (mass for the interval), `source` (device / simulator / seed). Retained 45 days. Old columns
(temperature, gas_index, vibration_x/y/z, humidity, power_consumption) are left in the database but
no longer written or read. The old `signals` table is likewise unused.

## emission_hourly — roll-up *(new)*
| Column | Notes |
|---|---|
| device_id, factory_id | |
| hour_start | start of the IST hour, stored as UTC; unique with device_id |
| co2_kg | sum of interval masses |
| samples | readings in the hour |
| sum_co2_pct, sum_flow_nm3h, sum_flue_temp_c | for averages |
| max_co2_kg_h | peak rate |

## electricity_entries — Scope 2 *(new)*
`factory_id`, `period_month` (1st of month, unique per factory), `kwh`, `emission_factor` (frozen at
save), `co2_kg`, `bill_reference`, `notes`, `entered_by`, timestamps.

## platform_config — singleton *(new)*
`grid_emission_factor` (0.727), `emission_factor_source`, `simulation_enabled`,
`simulation_interval_sec` (15).

## alerts *(changed)*
`device_id` is now nullable (factory-level alerts). New `dedupe_key`. Types: `daily_increase`,
`weekly_increase`, `monthly_increase`, `annual_limit`, `emission_spike`.

## reports *(reused)*
Generation log: `report_type`, period, `summary` (JSON: label, format, scope totals, change),
`generated_by`.

## Unchanged
`users` (roles admin / factory_owner / operator / viewer), `signals` (legacy).
