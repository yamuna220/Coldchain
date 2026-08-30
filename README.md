# ColdChain Digital Twin Platform — Closed-Loop Safety & Autonomous Recovery Engine

A real-time, physics-based Digital Twin platform and IoT dashboard for clinical vaccine & insulin cold-chain monitoring, featuring a Phase 9B closed-loop autonomous safety and recovery engine.

---

## 🏗️ System Architecture

```
┌─────────────────────────────────────────┐
│        Digital Twin Simulator           │ (Thermodynamics Physics Engine)
│   (Publishes POST /api/telemetry)       │
└────────────────────┬────────────────────┘
                     │ HTTP POST (1s Ticks)
                     ▼
┌─────────────────────────────────────────┐
│         Express REST Backend            │ (Port: process.env.PORT || 3001)
│  - Telemetry & Analytics Services       │
│  - Autonomous Recovery State Machine    │
│  - Static Dashboard Frontend Server     │
└────────────────────┬────────────────────┘
                     │ SQLite queries
                     ▼
┌─────────────────────────────────────────┐
│        SQLite Database (better-sqlite3) │ (coldchain.db)
│  - Telemetry & Devices Registry         │
│  - Audit Logs & Scenario Events         │
└─────────────────────────────────────────┘
```

---

## ⚡ Quick Local Setup

### Prerequisites
* **Node.js**: v18+ or v20 LTS (Recommended)

### Installation & Startup

1. **Clone repository & install dependencies**:
   ```bash
   cd Web_Backend_Dashboard/backend
   npm install
   ```

2. **Start Backend Server & Integrated Simulator**:
   ```bash
   npm start
   ```
   *The server starts on `http://localhost:3001` and automatically launches the background Digital Twin simulator process.*

3. **Open Dashboard**:
   Open **`http://localhost:3001`** in Google Chrome.

4. **Verify Health**:
   `GET http://localhost:3001/api/health`

---

## 🚀 Production Deployment on Render

### Render Web Service Configuration

| Setting | Value |
|---|---|
| **Environment** | Node |
| **Region** | Oregon (US West) or closest to users |
| **Branch** | `main` |
| **Root Directory** | *(leave blank - repository root)* |
| **Build Command** | `npm run build` |
| **Start Command** | `npm start` |
| **Auto-Deploy** | Yes |

---

## ⚙️ Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | Server HTTP port (automatically injected by Render) |
| `NODE_ENV` | `production` | Node environment state |
| `SPAWN_SIMULATOR` | `true` | Auto-starts the telemetry simulator process alongside backend |
| `DB_PATH` | `./backend/database/coldchain.db` | Custom file path for SQLite database |
| `DB_DIR` | `./backend/database` | Custom directory path for SQLite database |

---

## 💾 SQLite Database Persistence on Render

* **Default Behavior (Ephemeral Disk)**: Render web instances use an ephemeral filesystem. On server restart, SQLite initializes fresh tables and default fleet devices (`ESP-001`, `ESP-002`, `ESP-003`).
* **Persistent Disk (Optional)**: For persistent database history across Render redeployments:
  1. Add a **Render Persistent Disk** mounted at `/var/data` (1 GB size).
  2. Set environment variable: `DB_PATH=/var/data/coldchain.db`.

---

## 📡 Key API Endpoints

* **Dashboard**: `https://<your-render-app>.onrender.com/`
* **Health Check**: `https://<your-render-app>.onrender.com/api/health`
* **Telemetry**: `https://<your-render-app>.onrender.com/api/telemetry?deviceId=ESP-001`
* **Fleet Intelligence**: `https://<your-render-app>.onrender.com/api/telemetry/fleet/intelligence`
* **Scenario Control**: `POST https://<your-render-app>.onrender.com/api/telemetry/scenario`
* **Recovery Status**: `https://<your-render-app>.onrender.com/api/telemetry/recovery/status?deviceId=ESP-001`

---

## 🧪 Local Testing & Verification

To run the Phase 9B verification test suite locally:
```bash
node Web_Backend_Dashboard/verify-phase9b.js
```
Expected output: **PASSED: 46 | FAILED: 0**
