# 5. Reports & compliance

Reports are generated on demand from stored data — there is nothing to compile by hand.

`GET /reports/{kind}?date=YYYY-MM-DD&format=json|csv|html[&factory_id=]`

| kind | Period | Default (no `date`) | Breakdown |
|---|---|---|---|
| `daily` | one IST day | yesterday | 24 hours |
| `weekly` | Monday–Sunday | last complete week | 7 days |
| `monthly` | calendar month | last complete month | days |
| `annual` | financial year (Apr–Mar) | current FY to date | months, Scope 1 + kWh + Scope 2 |

`date` can be any day inside the wanted period. A period that is still running is reported "to date"
and compared with the same elapsed span of the previous period; a complete period is compared with
the full previous period.

## Contents (all kinds)
* Industry block – name, location, industry, CPCB category, SPCB consent (CTO) number
* Summary – Scope 1, Scope 2 (month / year), total, change vs previous period, threshold & breach flag
* Compliance – annual limit, pro-rata allowance for the period, utilisation, status
  (`WITHIN ALLOWANCE` / `ABOVE PRO-RATA ALLOWANCE`; for annual `WITHIN LIMIT` /
  `AT RISK – PROJECTED TO EXCEED` / `LIMIT EXCEEDED`)
* Per node – CO2 t, share, average CO2 %, average flow, average flue temperature, peak rate,
  data availability
* Breakdown table (+ bar chart in the PDF)
* Alerts raised in the period
* Methodology
* **Annual only:** declaration and signature block for the authorised signatory

## Formats
* **JSON** – used by the dashboard preview.
* **CSV** – same figures, for spreadsheets / auditors.
* **HTML** – self-contained, print-ready. The dashboard opens it in a new tab and calls the browser's
  print dialog → *Save as PDF*. No PDF library is needed on the server.

Every generation is logged in `reports` and shown under *Reports → Generation log*
(`GET /reports/history`).

## Regulatory note
The annual report is structured for an industry's own CO2 compliance record under its SPCB consent
and for CCTS / BRSR style disclosures. Carbonseed does not file anything with a regulator; the
industry downloads, signs and submits. Exact formats differ by state board and scheme — the report
template is in `backend/app/services/report_builder.py` and can be adapted per board.
