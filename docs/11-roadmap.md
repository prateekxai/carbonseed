# 11. Roadmap

## Deliberately not done in this iteration
* **ESP32 firmware** – `esp32/` is the old firmware and will be rewritten for the CO2 sensor set and
  the payload in [06](06-device-protocol.md).
* **Device authentication** – `/ingest` trusts the device IP. Add a per-device API key (generated when
  the device is added, sent as a header) before any public deployment.
* **Alembic migrations** – schema changes are applied by the additive `schema_sync.py`. Move to
  proper Alembic revisions once the model stabilises.

## Next
1. CO2 firmware: NDIR stack sensor, thermocouple, DP/pitot velocity, flash buffer + replay, OTA.
2. Sensor calibration records per node (zero / span dates) printed on reports; flag readings taken
   while out of calibration.
3. Alert notifications by email / SMS / WhatsApp with per-user preferences.
4. Board-specific report templates (state PCB formats, CCTS monitoring report, BRSR Core annexure)
   and server-side PDF with digital signature.
5. Scope 2 refinements: open-access / captive renewable power with its own factor, multiple meters.
6. Fuel-based cross-check of Scope 1 (fuel consumed × IPCC factor vs measured stack CO2).
7. Industry-level user management (owner invites operators).
8. TimescaleDB hypertable / continuous aggregate if raw volume grows.
