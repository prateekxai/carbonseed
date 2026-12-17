# Carbonseed documentation

Carbonseed is an automated CO2 **sense → report → comply** platform for Indian industries.
ESP32 nodes on emission stacks measure direct (Scope 1) CO2; monthly electricity entries give
indirect (Scope 2) CO2; the platform compares day / week / month, raises threshold alerts and
generates daily, weekly, monthly and yearly compliance reports automatically.

| # | Document | What it covers |
|---|----------|----------------|
| 1 | [Product overview](01-product-overview.md) | Problem, plan, users, the two panels, end-to-end flow |
| 2 | [Architecture](02-architecture.md) | Components, data flow, folders, background simulation loop |
| 3 | [Emission methodology](03-emission-methodology.md) | Scope 1 / Scope 2 formulas, units, roll-ups, periods, financial year |
| 4 | [Comparisons & alerts](04-comparisons-and-alerts.md) | Day / week / month logic, thresholds, alert rules and lifecycle |
| 5 | [Reports & compliance](05-reports-and-compliance.md) | Daily / weekly / monthly / annual reports, formats, contents |
| 6 | [Device protocol (ESP32)](06-device-protocol.md) | Payload contract a stack node must send, node lifecycle |
| 7 | [Simulation & demo data](07-simulation-and-demo-data.md) | Synthetic data model, simulator API, seed script |
| 8 | [API reference](08-api-reference.md) | Every endpoint, grouped by panel |
| 9 | [Data model](09-data-model.md) | Tables and columns |
| 10 | [Setup & operations](10-setup-and-operations.md) | Running locally, environment, seeding, deployment notes |
| 11 | [Roadmap](11-roadmap.md) | What is deliberately not built yet and what comes next |

## Demo logins (unchanged)

| Role | Email | Password | Lands on |
|------|-------|----------|----------|
| Super admin | admin@carbonseed.io | admin123 | `/admin` |
| Industry admin – Steel Forge Industries | owner@steelforge.in | password123 | `/dashboard` |
| Operator – Steel Forge Industries (read-only) | operator@steelforge.in | password123 | `/dashboard` |
| Industry admin – Chemical Processing Ltd | owner@chemprocessing.in | password123 | `/dashboard` |
| Industry admin – Aravali Clinker Works (cement) | owner@aravaliclinker.in | password123 | `/dashboard` |
| Industry admin – Noyyal Textile Processors | owner@noyyaltextiles.in | password123 | `/dashboard` |

The last two logins and their industries are new demo data added by `backend-fastapi/seed.py`.
