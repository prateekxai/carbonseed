# 8. API reference

Base URL: `https://carbonseed-api.workspace-infoga.workers.dev` (local: `http://localhost:8787`). All endpoints except `/auth/login`,
`/auth/signup` and `/ingest` need `Authorization: Bearer <token>`.

**`factory_id` rule:** industry users always get their own factory (the parameter is ignored);
the super admin must pass `factory_id` to address an industry.

## Auth
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login` | `{email,password}` → `{access_token, user, redirect_url}`; admin → `/admin`, others → `/dashboard` |
| GET | `/auth/me` | current user |
| POST | `/auth/signup` | public signup (viewer, no industry) |
| GET | `/auth/users` | admin |
| PUT | `/auth/users/{id}/role?role=` | admin |

## Device ingestion
| Method | Path | Notes |
|---|---|---|
| POST | `/ingest` | device payload (identified by `ip_address`), see [06](06-device-protocol.md) |

## Devices
| Method | Path | Notes |
|---|---|---|
| GET | `/devices` | the industry's devices: `{id, device_name, ip_address, stack_diameter_m, is_active, status: online\|offline\|off, last_seen}` |
| POST | `/devices` | owner; `{device_name, ip_address, stack_diameter_m}`; switched ON straight away. 409 if the IP is taken, 422 if it is not an IP |
| PUT | `/devices/{id}` | owner; any of `device_name`, `ip_address`, `stack_diameter_m` |
| POST | `/devices/{id}/toggle[?enabled=true\|false]` | owner; switch ON/OFF |
| DELETE | `/devices/{id}` | owner; removed from the panel (history kept for reports if it has any) |

## Emissions (industry panel)
| Method | Path | Returns |
|---|---|---|
| GET | `/emissions/overview` | live rate, `today`/`week`/`month` (to date), `yesterday`/`last_week`/`last_month` (complete), `annual` projection, nodes, active alerts, pending Scope 2 month, grid factor |
| GET | `/emissions/series?period=daily\|weekly\|monthly\|yearly&count=` | per period: `scope1_kg`, `scope2_kg`, `total_kg`, `change_pct`, `is_current`, `nodes{name:kg}` |
| GET | `/emissions/comparisons` | `{day,week,month}: {to_date, complete}` |
| GET | `/emissions/live?minutes=60[&device_id=]` | CO2 kg/h points per device for the live chart |

Comparison object: `{kind, mode, current_label, previous_label, current_kg, previous_kg, change_pct, threshold_pct, status: above_threshold|increase|decrease|no_baseline}`.

## Electricity (Scope 2)
| Method | Path | Notes |
|---|---|---|
| GET | `/electricity` | entries, newest first |
| POST | `/electricity` | upsert `{period_month:"YYYY-MM", kwh, bill_reference?, notes?, factory_id?}`; future months rejected |
| DELETE | `/electricity/{id}` | |

## Alerts
| Method | Path | Notes |
|---|---|---|
| GET | `/alerts?status=active\|acknowledged\|resolved&limit=` | newest first |
| POST | `/alerts/{id}/acknowledge` | |
| POST | `/alerts/{id}/resolve` | |

## Reports
| Method | Path | Notes |
|---|---|---|
| GET | `/reports/{daily\|weekly\|monthly\|annual}?date=&format=json\|csv\|html` | see [05](05-reports-and-compliance.md); `compliance` is an alias of `annual` |
| GET | `/reports/history` | generation log |

## Factories
| Method | Path | Notes |
|---|---|---|
| GET | `/factories` | admin: all; others: own (with thresholds, limit, CTO, counts) |
| PUT | `/factories/{id}` | owner: details & thresholds; admin: also `annual_co2_limit_t` |
| POST / DELETE | `/factories`, `/factories/{id}` | admin |

## Super admin
| Method | Path | Notes |
|---|---|---|
| GET | `/admin/overview` | totals + one row per industry (today / WTD / MTD with change, FYTD S1/S2, projection, nodes, alerts, simulation) |
| GET / PUT | `/admin/config` | `grid_emission_factor`, `emission_factor_source`, `simulation_enabled`, `simulation_interval_sec` |
| POST | `/admin/industries` | onboard industry + owner login |
| POST | `/admin/industries/{id}/simulation?enabled=` | per-industry stream switch |

## Simulator
See [07](07-simulation-and-demo-data.md#simulator-api).

## Removed
The pre-CO2 endpoints `/insights`, `/signals/*`, `/data/latest`, `/data/timeseries`, `/data/bulk`,
`/factories/{id}/dashboard`, `/devices/register`, `/devices/{id}/status` and `/emissions/readings`
were removed.
