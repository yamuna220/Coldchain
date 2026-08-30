// ==================== TELEMETRY SERVICE ====================
// ColdChain AUC — Data access layer for IoT telemetry readings.
// Interacts with SQLite database via better-sqlite3.

'use strict';

const db = require('../database/database');

/**
 * Inserts a new telemetry reading into the database.
 * @param {Object} reading - Telemetry payload matching API Contract.
 * @param {string} reading.deviceId - Unique identifier for the device (e.g. 'ESP-001').
 * @param {number} reading.temperature - DS18B20 temperature in °C.
 * @param {number} reading.timestamp - Epoch timestamp in milliseconds.
 * @param {number} [reading.batteryLevel] - Battery percentage (0-100), optional.
 * @param {number} [reading.signalStrength] - Signal strength in dBm, optional.
 * @returns {Object} Insert result containing lastInsertRowid and changes.
 */
function insertReading(reading) {
    const { deviceId, temperature, timestamp, batteryLevel = null, signalStrength = null } = reading;

    // Ensure device is registered in device registry
    const checkStmt = db.prepare('SELECT id FROM devices WHERE deviceId = ? LIMIT 1');
    const existing = checkStmt.get(deviceId);
    if (!existing && deviceId) {
        try {
            const countStmt = db.prepare('SELECT COUNT(*) as count FROM devices');
            const { count } = countStmt.get();
            const unitNumber = count + 1;
            const insertDev = db.prepare(`
                INSERT INTO devices (deviceId, unitName, location, sensorType, status)
                VALUES (?, ?, ?, ?, ?)
            `);
            insertDev.run(deviceId, `Unit-${String(unitNumber).padStart(2, '0')}`, 'Auto-Registered Node', 'DS18B20', 'ONLINE');
        } catch (e) {
            // Ignore race
        }
    }

    const stmt = db.prepare(`
        INSERT INTO telemetry (deviceId, temperature, timestamp, batteryLevel, signalStrength)
        VALUES (?, ?, ?, ?, ?)
    `);

    const result = stmt.run(deviceId, temperature, timestamp, batteryLevel, signalStrength);
    return { id: result.lastInsertRowid, ...reading };
}

/**
 * Retrieves the most recent telemetry reading for a given deviceId.
 * @param {string} deviceId - Device identifier.
 * @returns {Object|null} Telemetry reading object or null if not found.
 */
function getLatestReading(deviceId) {
    const stmt = db.prepare(`
        SELECT id, deviceId, temperature, timestamp, batteryLevel, signalStrength, created_at
        FROM telemetry
        WHERE deviceId = ?
        ORDER BY timestamp DESC, id DESC
        LIMIT 1
    `);

    return stmt.get(deviceId) || null;
}

/**
 * Retrieves historical telemetry readings for a device.
 * @param {string} deviceId - Device identifier.
 * @param {number} [limit=100] - Max number of records to return.
 * @returns {Array} List of telemetry objects.
 */
function getReadings(deviceId, limit = 100) {
    const stmt = db.prepare(`
        SELECT id, deviceId, temperature, timestamp, batteryLevel, signalStrength, created_at
        FROM telemetry
        WHERE deviceId = ?
        ORDER BY timestamp DESC
        LIMIT ?
    `);

    return stmt.all(deviceId, limit);
}

/**
 * Deletes all telemetry readings for a given device (used for test cleanup).
 * @param {string} deviceId - Device identifier.
 * @returns {number} Number of rows deleted.
 */
function deleteReadingsByDevice(deviceId) {
    const stmt = db.prepare(`DELETE FROM telemetry WHERE deviceId = ?`);
    const result = stmt.run(deviceId);
    return result.changes;
}

/**
 * Computes historical analytics summary for a device based on stored SQLite telemetry.
 * @param {string} deviceId - Device identifier.
 * @param {number} [limit=500] - Max number of records to include in analytics.
 * @returns {Object} Analytics summary including min/max temps, duration above 8°C, AUC progression, device stats.
 */
function getAnalyticsSummary(deviceId, limit = 500) {
    const targetDevice = deviceId || 'ESP-001';
    
    // Retrieve readings ordered chronologically (oldest to newest)
    const stmt = db.prepare(`
        SELECT id, deviceId, temperature, timestamp, batteryLevel, signalStrength
        FROM telemetry
        WHERE deviceId = ?
        ORDER BY timestamp ASC
        LIMIT ?
    `);

    const readings = stmt.all(targetDevice, limit);

    if (!readings || readings.length === 0) {
        return {
            deviceId: targetDevice,
            totalReadings: 0,
            minTemperature: null,
            maxTemperature: null,
            avgTemperature: null,
            excursionDurationSeconds: 0,
            cumulativeAuc: 0,
            excursionCount: 0,
            lastRecoveryTime: null,
            deviceStats: { battery: null, signal: null },
            timeline: []
        };
    }

    let minTemp = Infinity;
    let maxTemp = -Infinity;
    let sumTemp = 0;
    let excursionSeconds = 0;
    let cumulativeAuc = 0;
    let excursionCount = 0;
    let inExcursion = false;
    let lastRecoveryTime = null;

    let minBattery = 100;
    let maxBattery = 0;
    let minSignal = 0;
    let maxSignal = -Infinity;

    const timeline = [];

    readings.forEach((r, idx) => {
        const temp = r.temperature;
        minTemp = Math.min(minTemp, temp);
        maxTemp = Math.max(maxTemp, temp);
        sumTemp += temp;

        if (temp > 8.0) {
            const delta = temp - 8.0;
            cumulativeAuc += delta;
            excursionSeconds += 1;
            if (!inExcursion) {
                inExcursion = true;
                excursionCount++;
            }
        } else {
            if (inExcursion) {
                inExcursion = false;
                lastRecoveryTime = r.timestamp;
            }
        }

        if (r.batteryLevel !== null && r.batteryLevel !== undefined) {
            minBattery = Math.min(minBattery, r.batteryLevel);
            maxBattery = Math.max(maxBattery, r.batteryLevel);
        }

        if (r.signalStrength !== null && r.signalStrength !== undefined) {
            minSignal = Math.min(minSignal, r.signalStrength);
            maxSignal = Math.max(maxSignal, r.signalStrength);
        }

        timeline.push({
            timestamp: r.timestamp,
            temperature: r.temperature,
            auc: Math.round(cumulativeAuc * 100) / 100,
            status: temp > 8.0 ? 'Excursion' : 'Safe'
        });
    });

    const latest = readings[readings.length - 1];

    return {
        deviceId: targetDevice,
        totalReadings: readings.length,
        minTemperature: Number(minTemp.toFixed(2)),
        maxTemperature: Number(maxTemp.toFixed(2)),
        avgTemperature: Number((sumTemp / readings.length).toFixed(2)),
        excursionDurationSeconds: excursionSeconds,
        cumulativeAuc: Math.round(cumulativeAuc),
        excursionCount: excursionCount,
        lastRecoveryTime: lastRecoveryTime,
        deviceStats: {
            batteryLevel: latest.batteryLevel,
            minBattery: minBattery === 100 ? null : minBattery,
            maxBattery: maxBattery === 0 ? null : maxBattery,
            signalStrength: latest.signalStrength,
            minSignal: minSignal === 0 ? null : minSignal,
            maxSignal: maxSignal === -Infinity ? null : maxSignal
        },
        timeline: timeline
    };
}

/**
 * Computes predictive analytics based on physics and time-series thermal trends.
 * @param {string} deviceId - Device identifier.
 * @returns {Object} Predictive metrics including dT/dt, predicted temperatures (30s, 60s, 300s),
 * time to threshold (8°C), estimated recovery time, estimated time to spoilage, and risk rating.
 */
function getPredictiveAnalytics(deviceId) {
    const targetDevice = deviceId || 'ESP-001';
    
    // Fetch recent 30 telemetry points ordered newest to oldest
    const readings = getReadings(targetDevice, 30);

    if (!readings || readings.length === 0) {
        return {
            deviceId: targetDevice,
            currentTemperature: null,
            rateOfChangePerSec: 0.0,
            rateOfChangePerMin: 0.0,
            predictedTemp30s: null,
            predictedTemp60s: null,
            predictedTemp5m: null,
            timeToThresholdSec: null,
            timeToSpoilageSec: null,
            estimatedRecoveryTimeSec: null,
            cumulativeAuc: 0,
            remainingBudget: 500,
            riskLevel: 'UNKNOWN',
            riskExplanation: 'No telemetry available'
        };
    }

    const latest = readings[0];
    const currentTemp = latest.temperature;

    // Calculate temperature rate of change (dT/dt in °C/sec) using recent readings
    let dTdt = 0.0;
    if (readings.length > 1) {
        const oldest = readings[Math.min(readings.length - 1, 10)];
        const timeDiffSec = (latest.timestamp - oldest.timestamp) / 1000;
        if (timeDiffSec > 0) {
            dTdt = (latest.temperature - oldest.temperature) / timeDiffSec;
        }
    }

    dTdt = Number(dTdt.toFixed(3));

    // Predict future temperatures
    const predicted30s = Number((currentTemp + (dTdt * 30)).toFixed(1));
    const predicted60s = Number((currentTemp + (dTdt * 60)).toFixed(1));
    const predicted5m  = Number((currentTemp + (dTdt * 300)).toFixed(1));

    // Calculate time to threshold (8.0°C)
    let timeToThresholdSec = null;
    if (currentTemp > 8.0) {
        timeToThresholdSec = 0; // Already in excursion
    } else if (dTdt > 0.001) {
        timeToThresholdSec = Math.round((8.0 - currentTemp) / dTdt);
    } else {
        timeToThresholdSec = null; // Stable or cooling
    }

    // Calculate estimated recovery time to 4.0°C when cooling
    let estimatedRecoveryTimeSec = null;
    if (currentTemp > 4.0 && dTdt < -0.001) {
        estimatedRecoveryTimeSec = Math.round((currentTemp - 4.0) / Math.abs(dTdt));
    } else if (currentTemp <= 4.0) {
        estimatedRecoveryTimeSec = 0;
    }

    // Calculate estimated time to spoilage
    const analytics = getAnalyticsSummary(targetDevice, 1000);
    const currentAuc = analytics.cumulativeAuc || 0;
    const remainingBudget = Math.max(0, 500 - currentAuc);

    let timeToSpoilageSec = null;
    if (currentAuc >= 500) {
        timeToSpoilageSec = 0;
    } else if (currentTemp > 8.0) {
        const ratePerSec = currentTemp - 8.0;
        timeToSpoilageSec = Math.round(remainingBudget / ratePerSec);
    } else if (predicted60s > 8.0 && dTdt > 0) {
        const projectedAvgTemp = (predicted60s + 8.0) / 2;
        const projectedRate = projectedAvgTemp - 8.0;
        timeToSpoilageSec = Math.round(remainingBudget / Math.max(0.1, projectedRate));
    }

    // Determine risk level & explanation
    let riskLevel = 'SAFE';
    let riskExplanation = 'Temperature stable within safe operating range (2-8°C)';

    if (currentAuc >= 500) {
        riskLevel = 'COMPROMISED';
        riskExplanation = 'Exposure limit exceeded (500 DM). Batch locked.';
    } else if (currentTemp > 8.0) {
        riskLevel = 'CRITICAL';
        riskExplanation = `Active thermal excursion (${currentTemp.toFixed(1)}°C). Cumulative damage accumulating.`;
    } else if (timeToThresholdSec !== null && timeToThresholdSec <= 60) {
        riskLevel = 'HIGH';
        riskExplanation = `Warming trend (+${(dTdt * 60).toFixed(1)}°C/min). Predicted to exceed 8°C in ~${timeToThresholdSec}s.`;
    } else if (dTdt > 0.01) {
        riskLevel = 'WARNING';
        riskExplanation = `Temperature rising (+${(dTdt * 60).toFixed(1)}°C/min). Monitoring thermal trajectory.`;
    }

    return {
        deviceId: targetDevice,
        currentTemperature: currentTemp,
        rateOfChangePerSec: dTdt,
        rateOfChangePerMin: Number((dTdt * 60).toFixed(2)),
        predictedTemp30s: predicted30s,
        predictedTemp60s: predicted60s,
        predictedTemp5m: predicted5m,
        timeToThresholdSec: timeToThresholdSec,
        timeToSpoilageSec: timeToSpoilageSec,
        estimatedRecoveryTimeSec: estimatedRecoveryTimeSec,
        cumulativeAuc: currentAuc,
        remainingBudget: remainingBudget,
        riskLevel: riskLevel,
        riskExplanation: riskExplanation
    };
}

/**
 * Records a Digital Twin scenario event in SQLite.
 */
function recordScenarioEvent(deviceId, scenario, source = 'UI') {
    const timestamp = Date.now();
    const stmt = db.prepare(`
        INSERT INTO scenario_events (deviceId, scenario, timestamp, source)
        VALUES (?, ?, ?, ?)
    `);
    const res = stmt.run(deviceId, scenario, timestamp, source);
    return { id: res.lastInsertRowid, deviceId, scenario, timestamp, source };
}

/**
 * Retrieves scenario event history from SQLite.
 */
function getScenarioHistory(deviceId = 'ESP-001', limit = 20) {
    const stmt = db.prepare(`
        SELECT id, deviceId, scenario, timestamp, source, created_at
        FROM scenario_events
        WHERE deviceId = ?
        ORDER BY timestamp DESC, id DESC
        LIMIT ?
    `);
    return stmt.all(deviceId, limit);
}

/**
 * Deletes scenario events for a device (for testing).
 */
function deleteScenarioEventsByDevice(deviceId) {
    const stmt = db.prepare(`DELETE FROM scenario_events WHERE deviceId = ?`);
    return stmt.run(deviceId).changes;
}

/**
 * Evaluates What-If Simulation projection WITHOUT mutating database or active state.
 */
function evaluateWhatIf(deviceId = 'ESP-001', scenario = 'POWER_OUTAGE', durationMinutes = 10) {
    const latest = getLatestReading(deviceId);
    const analytics = getAnalyticsSummary(deviceId, 500);

    const startTemp = latest ? latest.temperature : 4.0;
    const startAuc  = analytics.cumulativeAuc || 0;

    let ambient = 28.0;
    let kLeak   = 0.03;
    let kCool   = 0.35;
    let power   = 'ON';
    let door    = 'CLOSED';
    let cooling = 'NORMAL';

    switch (scenario) {
        case 'NORMAL':
        case 'RECOVERY':
            ambient = 28.0; kLeak = 0.03; kCool = 0.35; power = 'ON'; door = 'CLOSED'; cooling = 'NORMAL';
            break;
        case 'POWER_OUTAGE':
            ambient = 28.0; kLeak = 0.03; kCool = 0.0; power = 'OFF'; door = 'CLOSED'; cooling = 'NORMAL';
            break;
        case 'DOOR_OPEN':
            ambient = 28.0; kLeak = 0.15; kCool = 0.35; power = 'ON'; door = 'OPEN'; cooling = 'NORMAL';
            break;
        case 'COOLING_FAILURE':
            ambient = 28.0; kLeak = 0.03; kCool = 0.0; power = 'ON'; door = 'CLOSED'; cooling = 'FAILED';
            break;
        case 'HIGH_AMBIENT':
            ambient = 38.0; kLeak = 0.03; kCool = 0.04; power = 'ON'; door = 'CLOSED'; cooling = 'DEGRADED';
            break;
        case 'RESET':
            ambient = 28.0; kLeak = 0.03; kCool = 0.35; power = 'ON'; door = 'CLOSED'; cooling = 'NORMAL';
            break;
    }

    // Step-by-step physical simulation over durationMinutes (1-second steps)
    let simTemp = startTemp;
    let addedAuc = 0;
    let secondsTo8C = null;
    const steps = Math.max(1, Math.min(3600, Math.round(durationMinutes * 60)));

    for (let s = 1; s <= steps; s++) {
        const heatGain = (ambient - simTemp) * kLeak;
        let coolingRate = 0.0;
        if (power === 'ON') {
            coolingRate = Math.max(0.0, (simTemp - 4.0) * kCool);
        }
        const deltaT = (heatGain - coolingRate) * 0.05; // 0.05 per sec scaling
        simTemp = Math.max(0.0, simTemp + deltaT);

        if (simTemp > 8.0) {
            addedAuc += (simTemp - 8.0) / 60; // Degree-Minutes
            if (secondsTo8C === null && startTemp <= 8.0) {
                secondsTo8C = s;
            }
        }
    }

    const projectedTotalAuc = Number((startAuc + addedAuc).toFixed(1));
    const projectedRatePerMin = Number((((simTemp - startTemp) / durationMinutes)).toFixed(2));

    let projectedRisk = 'SAFE';
    let projectedDecision = 'MONITOR';

    if (projectedTotalAuc >= 500) {
        projectedRisk = 'COMPROMISED';
        projectedDecision = 'INTEGRITY_COMPROMISED';
    } else if (simTemp > 15.0) {
        projectedRisk = 'CRITICAL';
        projectedDecision = 'IMMEDIATE_ACTION_REQUIRED';
    } else if (simTemp > 8.0) {
        projectedRisk = 'HIGH';
        projectedDecision = 'ACTION_REQUIRED';
    } else if (projectedRatePerMin > 0.1) {
        projectedRisk = 'WARNING';
        projectedDecision = 'ATTENTION_REQUIRED';
    }

    return {
        deviceId: deviceId,
        scenario: scenario,
        durationMinutes: durationMinutes,
        currentTemperature: startTemp,
        projectedTemperature: Number(simTemp.toFixed(1)),
        projectedRateOfChangePerMin: projectedRatePerMin,
        projectedTimeTo8C: secondsTo8C,
        currentAuc: startAuc,
        projectedAddedAuc: Number(addedAuc.toFixed(1)),
        projectedTotalAuc: projectedTotalAuc,
        projectedRisk: projectedRisk,
        projectedDecision: projectedDecision,
        isSimulationOnly: true
    };
}

module.exports = {
    insertReading,
    getLatestReading,
    getReadings,
    deleteReadingsByDevice,
    getAnalyticsSummary,
    getPredictiveAnalytics,
    recordScenarioEvent,
    getScenarioHistory,
    deleteScenarioEventsByDevice,
    evaluateWhatIf
};

