# ColdChain Digital Twin Telemetry Publisher

The **Digital Twin** is a virtual IoT node representing a physical storage unit equipped with an ESP8266 Wi-Fi microcontroller and a DS18B20 digital temperature probe.

Rather than running simulation logic inside the browser dashboard, the Digital Twin runs as an **independent external producer** that streams HTTP POST telemetry payloads directly to the ColdChain REST backend (`http://localhost:3001/api/telemetry`).

---

## Architecture

```text
Digital Twin (Virtual Sensor Node)
     ↓
Virtual DS18B20 Probe (Physics model)
     ↓
Virtual ESP8266 MCU (HTTP Client)
     ↓ HTTP POST /api/telemetry
Express Backend Server (Port 3001)
     ↓
SQLite Database (coldchain.db)
     ↑ HTTP GET /api/telemetry?deviceId=ESP-001
HardwareProvider (Dashboard Frontend)
     ↓
Telemetry Engine → AUC Calculation → Live Dashboard UI
```

---

## Startup Workflow

### Terminal 1: Backend Server
```bash
cd backend
npm install
node server.js
```
*(Runs on `http://localhost:3001` with SQLite database)*

### Terminal 2: Digital Twin Telemetry Publisher
```bash
node digital-twin/simulator.js
```
*(Publishes telemetry via POST to `http://localhost:3001/api/telemetry`)*

### Terminal 3: Dashboard Frontend
Open `index.html` in your web browser (or serve via Live Server on port 5500).

---

## Demonstration Sequence

1. Keep the Digital Twin running in **NORMAL** mode (press key `1`).
2. Open the browser developer console on the dashboard and run:
   ```javascript
   switchToHardware();
   ```
3. Observe the top-center header pill flip to **"LIVE API • ESP8266"** (green dot).
4. Verify the dashboard displays the live Digital Twin temperature (~4.0°C), Battery (86%), Signal (-48 dBm), and Device ID (`ESP-001`).
5. In Terminal 2, press key `2` to trigger a **POWER_OUTAGE**.
6. Observe the temperature gradually rising on the dashboard.
7. Observe Prototype Exposure (AUC) accumulating and Prototype Viability index decreasing.
8. In Terminal 2, press key `4` to trigger **RECOVERY**.
9. Observe the temperature returning back down to 4.0°C.
10. **Key Clinical Validation**: Note that returning to 4.0°C does **NOT** erase accumulated AUC exposure or restore viability — thermal damage is permanent.


## Interactive Controls & Scenario Commands

When running in an interactive terminal, use keyboard keys to trigger environmental thermal events:

- `1`: **NORMAL** — Maintains safe operating temperature (~4.0°C, Power ON, Door CLOSED, Ambient 28.0°C)
- `2`: **POWER_OUTAGE** — Power OFF, passive insulation decay (+0.12°C/min up to ambient)
- `3`: **DOOR_OPEN** — Power ON, rapid door seal air exchange (+0.60°C/min up to ambient)
- `4`: **COOLING_FAILURE** — Power ON, compressor failure (+0.30°C/min up to ambient)
- `5`: **HIGH_AMBIENT** — Ambient temperature forced to 38.0°C, degraded cooling (+0.08°C/min)
- `6`: **RECOVERY** — Active cooling restored (-0.45°C/min back to 4.0°C)
- `r`: **RESET** — Resets physical state back to baseline 4.0°C
- `q` / `Ctrl+C`: Exit simulator

---

## Phase 7E — Scenario Control & What-If Simulation API

### 1. Update Scenario State
`POST /api/telemetry/scenario`
- **Body**: `{ "deviceId": "ESP-001", "scenario": "POWER_OUTAGE", "updatedBy": "UI" }`
- **Validation**: Enforces scenario whitelist (`NORMAL`, `POWER_OUTAGE`, `DOOR_OPEN`, `COOLING_FAILURE`, `HIGH_AMBIENT`, `RECOVERY`, `RESET`). Rejects invalid requests with HTTP 400.
- **Audit Persistence**: Automatically logs scenario transition to SQLite `scenario_events` table.

### 2. Fetch Active Scenario State
`GET /api/telemetry/scenario?deviceId=ESP-001`
- Returns current scenario, physical power state (`ON`/`OFF`), door state (`CLOSED`/`OPEN`), cooling state, ambient temp, and internal temp.

### 3. Fetch Scenario History (Audit Trail)
`GET /api/telemetry/scenarios/history?deviceId=ESP-001&limit=20`
- Returns array of historical scenario events with timestamp, scenario name, source (`UI` / `CLI`), and event ID.

### 4. What-If Simulation Projection
`POST /api/telemetry/whatif`
- **Body**: `{ "deviceId": "ESP-001", "scenario": "POWER_OUTAGE", "durationMinutes": 10 }`
- **Description**: Stateless thermodynamic projection engine. Calculates projected temperature, rate of thermal change ($dT/dt$), projected time to 8.0°C threshold breach, projected AUC accumulation, projected risk level, and recommended action.
- **Data Integrity**: Marked with `"isSimulationOnly": true`. Does **NOT** insert or mutate real telemetry or database records.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `API_ENDPOINT` | `http://localhost:3001/api/telemetry` | REST API target endpoint |
| `DEVICE_ID` | `ESP-001` | Telemetry device identifier |
| `INTERVAL_MS` | `1000` | Telemetry emit interval in milliseconds |
