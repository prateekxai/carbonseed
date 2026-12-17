# 6. Device protocol (ESP32 stack node)

> The firmware in `esp32/` is **unchanged** and still sends the old payload (temperature, gas index,
> vibration). It is accepted, but carries no CO2. The contract below is what the CO2 firmware must
> send; the simulator already sends exactly this.

## Request

`POST /ingest` · `Content-Type: application/json` · one reading per request

```json
{
  "device_id": "ESP32-SF-001",
  "timestamp": "2026-12-16T17:53:04Z",
  "co2_pct": 8.601,
  "flue_temp_c": 207.5,
  "velocity_ms": 15.27,
  "pressure": 1006.2,
  "temperature": 24.1,
  "humidity": 62.0,
  "firmware_version": "v2.0.0"
}
```

| Field | Required | Unit | Notes |
|---|---|---|---|
| `device_id` | yes | – | Hardware ID registered in *Nodes* (upper case) |
| `timestamp` | no | ISO-8601 UTC | Omit to use server time. Send it when replaying buffered readings |
| `co2_pct` | yes* | % v/v | Stack CO2 from the NDIR sensor |
| `flue_temp_c` | yes* | °C | Used for flow normalisation |
| `velocity_ms` | yes* | m/s | Flue velocity; with the node's stack diameter gives the flow |
| `flow_nm3h` | alt. | Nm³/h | Send instead of `velocity_ms` if the node has a flow meter |
| `pressure` | no | hPa | Ambient/stack static pressure; default 1013.25 |
| `temperature`, `humidity` | no | °C, % | Ambient, informational |
| `firmware_version` | no | – | Updates the node record |
| `gas_index`, `vibration_*`, `power_consumption` | no | – | Legacy fields, stored but unused |

\* without CO2 % and a flow (velocity or `flow_nm3h`) the reading is stored but contributes no CO2.

## Responses

| Status | Meaning |
|---|---|
| `201` | `{"status":"success","co2_kg_h":3360.3,"flow_nm3h":19761.4,"sampling_interval_sec":300}` |
| `404` | Hardware ID not registered → add the node in the dashboard first |
| `409` | Node is switched OFF in the dashboard → stop sending / keep buffering |
| `422` | Validation error (e.g. `co2_pct` outside 0–100) |

The firmware should read `sampling_interval_sec` from the response and adopt it, so the interval can
be changed from the dashboard without re-flashing.

## Behaviour expected from the firmware
1. Read sensors every `sampling_interval_sec` (default 300 s).
2. POST immediately when online.
3. When offline, buffer readings (with `timestamp`) in flash and replay them oldest-first on reconnect.
   The backend integrates each reading over the gap to the previous one (capped at 2 × interval).
4. Retry with back-off on 5xx; drop on 404/409/422 after logging.

## Node lifecycle in the dashboard

| State | Shown as | Condition |
|---|---|---|
| ON, data within max(3 × interval, 15 min) | **Online** | normal |
| ON, no recent data | **No data** | power / network / sensor problem |
| OFF | **Switched off** | turned off by the industry; `/ingest` returns 409 |

Removing a node that already has emission history only switches it off (history is needed for
reports); a node without history is deleted.

## Next firmware steps (not done yet)
* Replace DHT22 / MQ-135 / MPU6050 reading code with NDIR CO2 + thermocouple + DP/pitot sensors.
* Per-device API key header (see [Roadmap](11-roadmap.md)).
* Flash buffer + replay, response-driven sampling interval.
