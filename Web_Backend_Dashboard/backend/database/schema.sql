-- ColdChain AUC — Database Schema (Phase 5B)
-- SQLite table definition for IoT device telemetry readings.

CREATE TABLE IF NOT EXISTS telemetry (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    deviceId       TEXT    NOT NULL,
    temperature    REAL    NOT NULL,
    timestamp      INTEGER NOT NULL,
    batteryLevel   INTEGER DEFAULT NULL,
    signalStrength INTEGER DEFAULT NULL,
    created_at     DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Index for fast lookup of latest reading per device
CREATE INDEX IF NOT EXISTS idx_telemetry_device_timestamp 
ON telemetry(deviceId, timestamp DESC);

-- Alerts Table (Phase 7C)
CREATE TABLE IF NOT EXISTS alerts (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    deviceId       TEXT    NOT NULL,
    type           TEXT    NOT NULL,
    severity       TEXT    NOT NULL,
    message        TEXT    NOT NULL,
    explanation    TEXT    NOT NULL,
    recommendation TEXT    NOT NULL,
    value          REAL    DEFAULT NULL,
    threshold      REAL    DEFAULT NULL,
    timestamp      INTEGER NOT NULL,
    resolved       INTEGER DEFAULT 0,
    resolvedAt     INTEGER DEFAULT NULL,
    created_at     DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_alerts_device_resolved 
ON alerts(deviceId, resolved, timestamp DESC);

-- Decisions Table (Phase 7D)
CREATE TABLE IF NOT EXISTS decisions (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    deviceId       TEXT    NOT NULL,
    decision       TEXT    NOT NULL,
    urgency        TEXT    NOT NULL,
    overallRisk    TEXT    NOT NULL,
    primaryAction  TEXT    NOT NULL,
    explanation    TEXT    NOT NULL,
    timestamp      INTEGER NOT NULL,
    created_at     DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_decisions_device_timestamp 
ON decisions(deviceId, timestamp DESC);

-- Scenario Events Table (Phase 7E)
CREATE TABLE IF NOT EXISTS scenario_events (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    deviceId   TEXT    NOT NULL,
    scenario   TEXT    NOT NULL,
    timestamp  INTEGER NOT NULL,
    source     TEXT    DEFAULT 'UI',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_scenario_events_device_timestamp 
ON scenario_events(deviceId, timestamp DESC);

-- Devices Table (Phase 8 Multi-Device Registry)
CREATE TABLE IF NOT EXISTS devices (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    deviceId    TEXT    UNIQUE NOT NULL,
    unitName    TEXT    NOT NULL,
    location    TEXT    NOT NULL,
    sensorType  TEXT    DEFAULT 'DS18B20',
    status      TEXT    DEFAULT 'ONLINE',
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_devices_device_id ON devices(deviceId);

-- Actions Audit Log Table (Phase 9A Autonomous Response & Control Engine)
CREATE TABLE IF NOT EXISTS actions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    deviceId      TEXT    NOT NULL,
    action        TEXT    NOT NULL,
    reason        TEXT    NOT NULL,
    risk          TEXT    NOT NULL,
    decisionLevel TEXT    NOT NULL,
    controlMode   TEXT    NOT NULL DEFAULT 'ASSISTED',
    source        TEXT    NOT NULL DEFAULT 'SYSTEM',
    approved      INTEGER NOT NULL DEFAULT 0,
    executed      INTEGER NOT NULL DEFAULT 0,
    result        TEXT    DEFAULT NULL,
    timestamp     INTEGER NOT NULL,
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_actions_device_timestamp
ON actions(deviceId, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_actions_executed
ON actions(deviceId, executed, timestamp DESC);

-- Recovery Events Table (Phase 9B Closed-Loop Autonomous Safety & Recovery Engine)
CREATE TABLE IF NOT EXISTS recovery_events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    recoveryId    TEXT    NOT NULL UNIQUE,
    deviceId      TEXT    NOT NULL,
    actionId      INTEGER DEFAULT NULL,
    anomalyType   TEXT    NOT NULL,
    action        TEXT    NOT NULL,
    attempt       INTEGER NOT NULL DEFAULT 1,
    state         TEXT    NOT NULL DEFAULT 'IDLE',
    status        TEXT    NOT NULL DEFAULT 'PENDING',
    outcome       TEXT    DEFAULT NULL,
    reason        TEXT    DEFAULT NULL,
    previousTemperature REAL DEFAULT NULL,
    currentTemperature  REAL DEFAULT NULL,
    previousVelocity    REAL DEFAULT NULL,
    currentVelocity     REAL DEFAULT NULL,
    startedAt     INTEGER NOT NULL,
    executedAt    INTEGER DEFAULT NULL,
    verificationStartedAt INTEGER DEFAULT NULL,
    verificationCompletedAt INTEGER DEFAULT NULL,
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(actionId) REFERENCES actions(id)
);

CREATE INDEX IF NOT EXISTS idx_recovery_device_created
ON recovery_events(deviceId, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_recovery_device_recoveryId
ON recovery_events(deviceId, recoveryId);

CREATE INDEX IF NOT EXISTS idx_recovery_device_status
ON recovery_events(deviceId, status);

