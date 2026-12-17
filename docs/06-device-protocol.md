# 6. Device protocol (CO2 device on a chimney)

> The code in `esp32/` is the old firmware and will be rewritten. The platform no longer accepts its
> old fields (temperature, gas index, vibration, humidity); they are ignored. The contract below is
> what the new firmware must send. The simulator already sends exactly this.

## Adding a device (industry panel → Devices)

The industry owner enters only three things:

| Field | Example | Why |
|---|---|---|
| Device name | `Device 1` | Shown in the panel, charts, alerts and reports |
| IP address | `192.168.10.21` | How the device identifies itself on `POST /ingest`. Must be unique among devices |
| Chimney diameter (m) | `0.9` | Converts flue-gas velocity into flow, which is needed for kg of CO2 |

The device is live as soon as it is added. The owner can later edit these three fields, switch the
device ON/OFF or delete it. Operators and viewers only see the list. The super admin panel does not
show or manage devices; it only shows how many devices of an industry are working.

## Request

`POST /ingest` · `Content-Type: application/json` · one reading per request

```json
{
  "ip_address": "192.168.10.21",
  "timestamp": "2026-12-16T17:53:04Z",
  "co2_pct": 8.601,
  "flue_temp_c": 207.5,
  "velocity_ms": 15.27,
  "pressure": 1006.2
}
```

| Field | Required | Unit | Notes |
|---|---|---|---|
| `ip_address` | yes** | – | The IP entered for the device in the panel |
| `device_id` | alt.** | – | Internal device code (e.g. `NODE-3C0039`), instead of the IP |
| `timestamp` | no | ISO-8601 UTC | Omit to use server time. Send it when replaying buffered readings |
| `co2_pct` | yes* | % v/v | Chimney CO2 from the NDIR sensor |
| `flue_temp_c` | yes* | °C | Used for flow normalisation |
| `velocity_ms` | yes* | m/s | Flue velocity; with the chimney diameter gives the flow |
| `flow_nm3h` | alt. | Nm³/h | Send instead of `velocity_ms` if the device has a flow meter |
| `pressure` | no | hPa | Ambient pressure; default 1013.25 |

\* without CO2 % and a flow (velocity or `flow_nm3h`) the reading is stored but contributes no CO2.
\** one of `ip_address` / `device_id` is required.

## Responses

| Status | Meaning |
|---|---|
| `201` | `{"status":"success","node":"Device 1","co2_kg_h":3360.3,"flow_nm3h":19761.4,"sampling_interval_sec":300}` |
| `404` | No device with this IP → add it in the industry panel first |
| `409` | Device is switched OFF in the panel → stop sending / keep buffering |
| `422` | Validation error (e.g. `co2_pct` outside 0–100, no IP / device code) |

## Behaviour expected from the firmware
1. Read sensors every `sampling_interval_sec` (300 s).
2. POST immediately when online.
3. When offline, buffer readings (with `timestamp`) in flash and replay them oldest-first on reconnect.
   The backend integrates each reading over the gap to the previous one (capped at 2 × interval).
4. Retry with back-off on 5xx; drop on 404/409/422 after logging.

## Device status in the panel

| State | Shown as | Condition |
|---|---|---|
| ON, data within max(3 × interval, 15 min) | **Working** | normal |
| ON, no recent data | **Not sending data** | power / network / sensor problem |
| OFF | **Switched off** | turned off by the industry; `/ingest` returns 409 |

Deleting a device removes it from the panel. If it already measured CO2, that history is kept
(hidden) so past reports stay correct; its IP can be reused by a new device.
