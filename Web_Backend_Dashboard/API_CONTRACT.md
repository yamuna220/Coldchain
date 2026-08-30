# ColdChain AUC — REST API Contract (Phase 5)

> This document defines the HTTP API contract between the ESP8266
> hardware firmware and the backend server, and between the backend
> server and the dashboard's `HardwareProvider`.
>
> Phase 4 implemented `HardwareProvider` to consume this contract.
> Phase 5 will implement the actual backend + ESP8266 firmware.

---

## Architecture

```text
DS18B20
   ↓ (1-Wire)
ESP8266
   ↓ HTTP POST  /api/telemetry
Backend Server
   ↓ store in DB
Database
   ↑ HTTP GET   /api/telemetry?deviceId=ESP-001
HardwareProvider (dashboard)
   ↓
Telemetry Engine → AUC → UI
```

---

## Endpoints

### POST /api/telemetry

ESP8266 sends a reading to the backend after every DS18B20 measurement.

**Request**

```http
POST /api/telemetry
Content-Type: application/json
```

```json
{
  "deviceId":      "ESP-001",
  "temperature":   7.2,
  "timestamp":     1693320000000,
  "batteryLevel":  86,
  "signalStrength": -48
}
```

**Field validation**

| Field           | Type   | Required | Notes                                 |
|-----------------|--------|----------|---------------------------------------|
| `deviceId`      | string | ✅ Yes   | Unique device identifier              |
| `temperature`   | number | ✅ Yes   | Celsius, from DS18B20                 |
| `timestamp`     | number | ✅ Yes   | Unix epoch milliseconds (Date.now())  |
| `batteryLevel`  | number | ❌ No    | 0–100 (%)                             |
| `signalStrength`| number | ❌ No    | dBm (e.g. -48)                        |

**Response — 200 OK**

```json
{ "status": "ok" }
```

**Response — 400 Bad Request** (missing required fields)

```json
{ "error": "Missing required fields: deviceId, temperature, timestamp" }
```

---

### GET /api/telemetry?deviceId=ESP-001

Dashboard's `HardwareProvider` polls this endpoint every second.
Returns the most recent reading for the given device.

**Request**

```http
GET /api/telemetry?deviceId=ESP-001
Accept: application/json
```

**Response — 200 OK**

```json
{
  "deviceId":       "ESP-001",
  "temperature":    7.2,
  "timestamp":      1693320000000,
  "batteryLevel":   86,
  "signalStrength": -48
}
```

**Response — 404 Not Found** (no readings yet for this deviceId)

```json
{ "error": "No telemetry found for device ESP-001" }
```

**Response — 503 Service Unavailable** (DB down, etc.)

```json
{ "error": "Database unavailable" }
```

---

## Dashboard error handling

`HardwareProvider` (`js/providers/hardware-provider.js`) will:

- Throw on any non-200 response
- The `tick()` function in `telemetry.js` catches this and fires
  a visible **"API Disconnected"** alert (throttled to once per 10s)
- The dashboard **will not** silently fall back to simulated data

---

## Switching providers (Phase 4 → Phase 5)

Provider selection is a configuration in `appState.activeProvider`.

During Phase 4 (simulation):
```javascript
appState.activeProvider = window.SimulatedProvider;   // default
```

When Phase 5 hardware is ready, open the browser console and run:
```javascript
switchToHardware();    // REST polling starts immediately
switchToSimulation();  // back to demo mode
```

A future Phase 5+ UI toggle in the Settings/Devices view will expose
this without needing the console.

---

## AUC formula (unchanged in Phase 4)

```
Damage Points = ∫ max(0, T(t) − 8.0) dt
```

At 1-second polling:
```
damageDelta = max(0, temperature − 8.0) × 1 second
```

Example at 25°C:
```
damageDelta = max(0, 25 − 8) × 1 = 17 DM/second
```

Budget: **500 DM** → batch compromised at 500 DM cumulative.

This formula is implemented in `js/auc-engine.js` and `js/telemetry.js`
and **must not be changed** when switching from SimulatedProvider to
HardwareProvider.
