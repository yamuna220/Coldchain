// ==================== ANOMALY SERVICE ====================
// ColdChain AUC — Anomaly Detection & Intelligent Alert Engine (Phase 7C)
// Rules-based, deterministic, explainable anomaly evaluation and alert lifecycle persistence.

'use strict';

const db = require('../database/database');
const telemetryService = require('./telemetry-service');

const SEVERITY_RANK = {
    'SAFE': 1,
    'WARNING': 2,
    'HIGH': 3,
    'CRITICAL': 4,
    'COMPROMISED': 5
};

/**
 * Inserts or updates active alert in SQLite with deduplication.
 * @param {string} deviceId 
 * @param {Object} anomaly 
 * @param {number} timestamp 
 */
function syncAlertToDatabase(deviceId, anomaly, timestamp) {
    const checkStmt = db.prepare(`
        SELECT id FROM alerts
        WHERE deviceId = ? AND type = ? AND resolved = 0
        LIMIT 1
    `);
    const existing = checkStmt.get(deviceId, anomaly.type);

    if (existing) {
        // Update existing alert timestamp and latest readings without duplicate insertion
        const updateStmt = db.prepare(`
            UPDATE alerts
            SET severity = ?, message = ?, explanation = ?, recommendation = ?, value = ?, threshold = ?, timestamp = ?
            WHERE id = ?
        `);
        updateStmt.run(
            anomaly.severity,
            anomaly.message,
            anomaly.explanation,
            anomaly.recommendation,
            anomaly.value ?? null,
            anomaly.threshold ?? null,
            timestamp,
            existing.id
        );
        return existing.id;
    } else {
        // Insert new active alert
        const insertStmt = db.prepare(`
            INSERT INTO alerts (deviceId, type, severity, message, explanation, recommendation, value, threshold, timestamp, resolved)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `);
        const res = insertStmt.run(
            deviceId,
            anomaly.type,
            anomaly.severity,
            anomaly.message,
            anomaly.explanation,
            anomaly.recommendation,
            anomaly.value ?? null,
            anomaly.threshold ?? null,
            timestamp
        );
        return res.lastInsertRowid;
    }
}

/**
 * Marks alerts resolved when their underlying anomaly condition disappears.
 * @param {string} deviceId 
 * @param {Array<string>} activeTypes 
 * @param {number} timestamp 
 */
function resolveInactiveAlerts(deviceId, activeTypes, timestamp) {
    const getActiveStmt = db.prepare(`
        SELECT id, type FROM alerts
        WHERE deviceId = ? AND resolved = 0
    `);
    const activeAlerts = getActiveStmt.all(deviceId);

    const resolveStmt = db.prepare(`
        UPDATE alerts
        SET resolved = 1, resolvedAt = ?
        WHERE id = ?
    `);

    activeAlerts.forEach(alert => {
        if (!activeTypes.includes(alert.type)) {
            resolveStmt.run(timestamp, alert.id);
        }
    });
}

/**
 * Analyzes telemetry and digital twin state for anomalies.
 * @param {string} deviceId 
 * @param {Object} [options] 
 * @param {Object} [options.twinState] - Optional Digital Twin scenario state
 * @returns {Object} Structured anomaly analysis
 */
function detectAnomalies(deviceId = 'ESP-001', options = {}) {
    const targetDevice = deviceId;
    const now = Date.now();

    const latest = telemetryService.getLatestReading(targetDevice);
    const analytics = telemetryService.getAnalyticsSummary(targetDevice, 500);
    const predictive = telemetryService.getPredictiveAnalytics(targetDevice);
    const twinState = options.twinState || {};

    const detectedAnomalies = [];

    // --- J. STALE TELEMETRY ---
    if (!latest) {
        detectedAnomalies.push({
            type: 'STALE_TELEMETRY',
            severity: 'CRITICAL',
            message: 'Telemetry stream is stale or unavailable.',
            explanation: `No telemetry readings recorded for device ${targetDevice}.`,
            recommendation: 'Check IoT gateway connection and device power supply.',
            value: null,
            threshold: 5
        });
    } else {
        const secondsSinceLast = (now - latest.timestamp) / 1000;
        if (secondsSinceLast > 5.0) {
            detectedAnomalies.push({
                type: 'STALE_TELEMETRY',
                severity: 'CRITICAL',
                message: 'Telemetry stream is stale or unavailable.',
                explanation: `Last telemetry received ${secondsSinceLast.toFixed(1)}s ago, exceeding 5s stream threshold.`,
                recommendation: 'Verify ESP8266 Wi-Fi connection and API service availability.',
                value: Number(secondsSinceLast.toFixed(1)),
                threshold: 5.0
            });
        }
    }

    if (latest) {
        const temp = latest.temperature;

        // --- I. SENSOR ANOMALY ---
        if (temp === null || temp === undefined || isNaN(temp) || temp < -50.0 || temp > 70.0) {
            detectedAnomalies.push({
                type: 'SENSOR_ANOMALY',
                severity: 'CRITICAL',
                message: 'Invalid or out-of-range sensor measurement.',
                explanation: `Sensor reported temperature reading of ${temp}, which violates physical DS18B20 operating boundaries (-50°C to +70°C).`,
                recommendation: 'Inspect DS18B20 digital pin wiring and pull-up resistor connection.',
                value: temp,
                threshold: 70.0
            });
        }

        const dTdt = predictive.rateOfChangePerSec || 0.0;

        // --- A. RAPID WARMING ---
        if (dTdt > 0.20) {
            detectedAnomalies.push({
                type: 'RAPID_WARMING',
                severity: 'HIGH',
                message: 'Temperature is rising rapidly.',
                explanation: `Internal temperature is increasing at ${dTdt.toFixed(2)}°C/s, exceeding the +0.20°C/s thermal velocity threshold.`,
                recommendation: 'Check refrigeration operation and investigate thermal excursion immediately.',
                value: Number(dTdt.toFixed(2)),
                threshold: 0.20
            });
        }

        // --- B. RAPID COOLING ---
        if (dTdt < -0.50) {
            detectedAnomalies.push({
                type: 'RAPID_COOLING',
                severity: 'WARNING',
                message: 'Rapid temperature drop detected.',
                explanation: `Temperature rate of change is ${dTdt.toFixed(2)}°C/s, exceeding normal cooling velocity.`,
                recommendation: 'Inspect thermal sensor placement and refrigerator thermostat controls.',
                value: Number(dTdt.toFixed(2)),
                threshold: -0.50
            });
        }

        // --- C. HIGH TEMPERATURE ---
        if (temp >= 15.0) {
            detectedAnomalies.push({
                type: 'HIGH_TEMPERATURE',
                severity: 'CRITICAL',
                message: 'Severe high temperature excursion in progress.',
                explanation: `Internal storage temperature is ${temp.toFixed(1)}°C, severely breaching safe limit (8.0°C).`,
                recommendation: 'Emergency transfer of cold-chain inventory to backup storage unit.',
                value: Number(temp.toFixed(1)),
                threshold: 15.0
            });
        } else if (temp >= 10.0) {
            detectedAnomalies.push({
                type: 'HIGH_TEMPERATURE',
                severity: 'HIGH',
                message: 'High temperature excursion detected.',
                explanation: `Internal storage temperature is ${temp.toFixed(1)}°C, exceeding safe upper boundary (8.0°C).`,
                recommendation: 'Verify door seal integrity and compressor active cooling status.',
                value: Number(temp.toFixed(1)),
                threshold: 10.0
            });
        } else if (temp > 8.0) {
            detectedAnomalies.push({
                type: 'HIGH_TEMPERATURE',
                severity: 'WARNING',
                message: 'Temperature exceeds safe threshold (8.0°C).',
                explanation: `Internal storage temperature is ${temp.toFixed(1)}°C, slightly above safe baseline (8.0°C).`,
                recommendation: 'Monitor thermal trajectory and prepare corrective action.',
                value: Number(temp.toFixed(1)),
                threshold: 8.0
            });
        }

        // --- D. PROLONGED HIGH TEMPERATURE ---
        const excDuration = analytics.excursionDurationSeconds || 0;
        if (excDuration >= 300) {
            detectedAnomalies.push({
                type: 'PROLONGED_HIGH_TEMPERATURE',
                severity: 'CRITICAL',
                message: 'Critical prolonged thermal exposure above 8.0°C.',
                explanation: `Storage unit has sustained thermal excursion for ${excDuration}s, exceeding 300s critical safety limit.`,
                recommendation: 'Perform immediate potency testing and quarantine exposed vaccine batches.',
                value: excDuration,
                threshold: 300
            });
        } else if (excDuration >= 60) {
            detectedAnomalies.push({
                type: 'PROLONGED_HIGH_TEMPERATURE',
                severity: 'HIGH',
                message: 'Prolonged thermal exposure above 8.0°C.',
                explanation: `Storage unit has sustained thermal excursion for ${excDuration}s, exceeding 60s warning limit.`,
                recommendation: 'Investigate cooling system efficiency and resolve thermal load immediately.',
                value: excDuration,
                threshold: 60
            });
        }

        // --- G. POWER OUTAGE ---
        if (twinState.power === 'OFF' || twinState.scenario === 'POWER_OUTAGE') {
            detectedAnomalies.push({
                type: 'POWER_OUTAGE',
                severity: 'CRITICAL',
                message: 'Refrigeration power outage detected.',
                explanation: `Cold storage unit power state is OFF at current temp ${temp.toFixed(1)}°C. Active cooling halted.`,
                recommendation: 'Restore main electrical power or switch unit to auxiliary battery system immediately.',
                value: Number(temp.toFixed(1)),
                threshold: 0
            });
        }

        // --- F. DOOR OPEN EXPOSURE ---
        if (twinState.door === 'OPEN' || twinState.scenario === 'DOOR_OPEN') {
            if (temp > 8.0 || dTdt > 0) {
                detectedAnomalies.push({
                    type: 'DOOR_OPEN_EXPOSURE',
                    severity: 'HIGH',
                    message: 'Door-open condition is causing thermal exposure.',
                    explanation: `Storage door is OPEN causing convective heat infiltration (+${(dTdt*60).toFixed(1)}°C/min).`,
                    recommendation: 'Close storage unit door immediately to re-establish insulated thermal envelope.',
                    value: Number(temp.toFixed(1)),
                    threshold: 8.0
                });
            }
        }

        // --- E. COOLING FAILURE ---
        if (twinState.coolingStatus === 'FAILED' || twinState.scenario === 'COOLING_FAILURE' || (temp > 8.0 && twinState.power === 'ON' && twinState.coolingStatus !== 'NORMAL' && dTdt >= 0)) {
            detectedAnomalies.push({
                type: 'COOLING_FAILURE',
                severity: 'CRITICAL',
                message: 'Refrigeration is active but temperature is not recovering.',
                explanation: `Compressor power is active, but temperature ${temp.toFixed(1)}°C is not decreasing (dT/dt: ${dTdt.toFixed(2)}°C/s).`,
                recommendation: 'Service refrigeration compressor unit and check refrigerant loop pressure.',
                value: Number(temp.toFixed(1)),
                threshold: 8.0
            });
        }

        // --- H. HIGH AMBIENT ---
        if (twinState.scenario === 'HIGH_AMBIENT' || (twinState.ambientTemperature && twinState.ambientTemperature >= 35.0)) {
            const ambientVal = twinState.ambientTemperature || 38.0;
            detectedAnomalies.push({
                type: 'HIGH_AMBIENT',
                severity: 'HIGH',
                message: 'High ambient temperature is increasing thermal load.',
                explanation: `Ambient room temperature is ${ambientVal.toFixed(1)}°C, exceeding standard ambient limits (28.0°C).`,
                recommendation: 'Enable room air conditioning or relocate storage unit to climate-controlled room.',
                value: Number(ambientVal.toFixed(1)),
                threshold: 32.0
            });
        }

        // --- K. COMPROMISED INTEGRITY (AUC) ---
        const totalAuc = analytics.cumulativeAuc || 0;
        if (totalAuc >= 500) {
            detectedAnomalies.push({
                type: 'COMPROMISED_INTEGRITY',
                severity: 'COMPROMISED',
                message: 'Cold-chain integrity has been compromised.',
                explanation: `Cumulative thermal exposure has reached ${totalAuc} Degree-Minutes, exhausting the 500 DM budget.`,
                recommendation: 'Do NOT administer vaccines. Mark batch as SPOILED and dispose per medical protocol.',
                value: totalAuc,
                threshold: 500
            });
        }
    }

    // Determine highest overall severity
    let maxSeverityRank = 1;
    let overallSeverity = 'SAFE';

    detectedAnomalies.forEach(anom => {
        const rank = SEVERITY_RANK[anom.severity] || 1;
        if (rank > maxSeverityRank) {
            maxSeverityRank = rank;
            overallSeverity = anom.severity;
        }
    });

    // Alert lifecycle management & persistence
    const activeTypes = detectedAnomalies.map(a => a.type);
    detectedAnomalies.forEach(anom => {
        syncAlertToDatabase(targetDevice, anom, now);
    });
    resolveInactiveAlerts(targetDevice, activeTypes, now);

    return {
        deviceId: targetDevice,
        anomalyDetected: detectedAnomalies.length > 0,
        overallSeverity: overallSeverity,
        anomalies: detectedAnomalies,
        evaluatedAt: now
    };
}

/**
 * Retrieves active (unresolved) alerts stored in SQLite.
 * @param {string} deviceId 
 * @returns {Array} List of active alert objects
 */
function getActiveAlerts(deviceId = 'ESP-001') {
    const stmt = db.prepare(`
        SELECT id, deviceId, type, severity, message, explanation, recommendation, value, threshold, timestamp, created_at
        FROM alerts
        WHERE deviceId = ? AND resolved = 0
        ORDER BY timestamp DESC
    `);
    return stmt.all(deviceId);
}

/**
 * Retrieves all historical alerts (both active and resolved).
 * @param {string} deviceId 
 * @param {number} [limit=50] 
 * @returns {Array} List of historical alert objects
 */
function getAllAlerts(deviceId = 'ESP-001', limit = 50) {
    const stmt = db.prepare(`
        SELECT id, deviceId, type, severity, message, explanation, recommendation, value, threshold, timestamp, resolved, resolvedAt, created_at
        FROM alerts
        WHERE deviceId = ?
        ORDER BY timestamp DESC
        LIMIT ?
    `);
    return stmt.all(deviceId, limit);
}

/**
 * Cleans up alerts for testing.
 * @param {string} deviceId 
 */
function deleteAlertsByDevice(deviceId) {
    const stmt = db.prepare(`DELETE FROM alerts WHERE deviceId = ?`);
    return stmt.run(deviceId).changes;
}

module.exports = {
    detectAnomalies,
    getActiveAlerts,
    getAllAlerts,
    deleteAlertsByDevice
};
