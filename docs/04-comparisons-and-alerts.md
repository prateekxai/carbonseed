# 4. Comparisons & alerts

## Two kinds of comparison

| Kind | Meaning | Example on Wednesday 16 Dec, 23:00 |
|---|---|---|
| **To date (like-for-like)** | Current period so far vs the **same elapsed span** of the previous period | Mon 14 Dec 00:00 → now vs Mon 7 Dec 00:00 → Wed 9 Dec 23:00 |
| **Complete** | Last complete period vs the one before | Yesterday vs the day before; last week vs the week before; November vs October |

Comparing "this week so far" with "all of last week" would always show a fall early in the week;
like-for-like avoids that. Both are shown in *Overview* and *Analytics*. In charts the current
(in-progress) bar is drawn faded and its change is the like-for-like value.

All comparisons are on Scope 1 (Scope 2 is monthly; the monthly series shows both).

## Thresholds (per industry, editable in Settings)

| Threshold | Default | Applied to |
|---|---|---|
| `daily_threshold_pct` | 15 % | last complete day vs the day before |
| `weekly_threshold_pct` | 10 % | week to date vs same span of last week (after ≥ 24 h of the week) |
| `monthly_threshold_pct` | 10 % | month to date vs same days of last month (after ≥ 3 days) |

If the increase is **above** the threshold an alert is raised; below it is fine. Decreases are
shown green.

## Alert rules

| Type | Severity | Trigger | Raised at most |
|---|---|---|---|
| `daily_increase` | warning | day-over-day > daily threshold | once per day |
| `weekly_increase` | warning | week-to-date > weekly threshold | once per ISO week |
| `monthly_increase` | warning | month-to-date > monthly threshold | once per month |
| `annual_limit` | warning / critical | projected FY total ≥ 90 % / > 100 % of the annual limit | once per level per month |
| `emission_spike` | warning | a reading's CO2 rate > 130 % of the node's 7-day typical rate | once per node per 6 h |

De-duplication uses `alerts.dedupe_key` (e.g. `weekly:2026-12-14`, `spike:5:2026-12-16:3`).

**When rules run:** spike check on every ingested reading; period and annual rules for each
simulated industry every one to two minutes (one industry per simulation tick, round-robin), after every
electricity entry (in the background), and by the seed script (replayed once per day over history so
the alert centre has realistic history).

## Lifecycle

`active` → `acknowledged` (someone has seen it) → `resolved` (action taken). Both transitions are
available in the Alerts tab (`POST /alerts/{id}/acknowledge`, `POST /alerts/{id}/resolve`).
The number of active alerts is shown as a badge in the sidebar.
