// ==================== FLEET SERVICE ====================
// ColdChain AUC — Multi-Device Fleet Registry & Intelligence Aggregation Service (Phase 8)

'use strict';

const db = require('../database/database');
const telemetryService = require('./telemetry-service');
const anomalyService   = require('./anomaly-service');
const decisionService  = require('./decision-service');

const SEVERITY_RANK = {
    'SAFE': 1,
    'WARNING': 2,
    'HIGH': 3,
    'CRITICAL': 4,
    'COMPROMISED': 5
};

/**
 * Retrieves all registered devices from the SQLite registry.
 * @returns {Array} List of device objects
 */
function getAllDevices() {
    const stmt = db.prepare(`
        SELECT id, deviceId, unitName, location, sensorType, status, created_at, updated_at
        FROM devices
        ORDER BY id ASC
    `);
    return stmt.all();
}

/**
 * Retrieves a single device by deviceId.
 * @param {string} deviceId 
 * @returns {Object|null}
 */
function getDeviceById(deviceId) {
    if (!deviceId) return null;
    const stmt = db.prepare(`
        SELECT id, deviceId, unitName, location, sensorType, status, created_at, updated_at
        FROM devices
        WHERE deviceId = ?
    `);
    return stmt.get(deviceId) || null;
}

/**
 * Registers a new device in the SQLite database.
 * @param {Object} deviceData 
 * @returns {Object} Newly registered device
 */
function registerDevice(deviceData) {
    const { deviceId, unitName, location, sensorType = 'DS18B20', status = 'ONLINE' } = deviceData || {};

    if (!deviceId || typeof deviceId !== 'string' || deviceId.trim() === '') {
        throw new Error('deviceId is required');
    }
    const cleanId = deviceId.trim();

    if (!unitName || typeof unitName !== 'string' || unitName.trim() === '') {
        throw new Error('unitName is required');
    }

    if (!location || typeof location !== 'string' || location.trim() === '') {
        throw new Error('location is required');
    }

    const existing = getDeviceById(cleanId);
    if (existing) {
        throw new Error(`Device ${cleanId} is already registered`);
    }

    const stmt = db.prepare(`
        INSERT INTO devices (deviceId, unitName, location, sensorType, status)
        VALUES (?, ?, ?, ?, ?)
    `);
    const res = stmt.run(cleanId, unitName.trim(), location.trim(), sensorType.trim(), status.trim());

    return getDeviceById(cleanId);
}

/**
 * Auto-registers a device if it doesn't already exist when telemetry arrives.
 * @param {string} deviceId 
 */
function ensureDeviceRegistered(deviceId) {
    if (!deviceId) return;
    const existing = getDeviceById(deviceId);
    if (!existing) {
        try {
            const unitNumber = getAllDevices().length + 1;
            registerDevice({
                deviceId: deviceId,
                unitName: `Unit-${String(unitNumber).padStart(2, '0')}`,
                location: 'Auto-Registered Node',
                sensorType: 'DS18B20',
                status: 'ONLINE'
            });
        } catch (e) {
            // Ignore concurrent insertion race
        }
    }
}

/**
 * Returns the latest telemetry reading for every registered device.
 * @returns {Array} List of latest reading objects per device
 */
function getFleetLatestTelemetry() {
    const devices = getAllDevices();
    const result = [];

    devices.forEach(dev => {
        const latest = telemetryService.getLatestReading(dev.deviceId);
        if (latest) {
            result.push({
                deviceId: dev.deviceId,
                unitName: dev.unitName,
                location: dev.location,
                temperature: latest.temperature,
                timestamp: latest.timestamp,
                batteryLevel: latest.batteryLevel,
                signalStrength: latest.signalStrength,
                status: dev.status
            });
        } else {
            result.push({
                deviceId: dev.deviceId,
                unitName: dev.unitName,
                location: dev.location,
                temperature: null,
                timestamp: null,
                batteryLevel: null,
                signalStrength: null,
                status: 'DISCONNECTED'
            });
        }
    });

    return result;
}

/**
 * Computes full Fleet Intelligence aggregation across all registered devices.
 * @param {Object} twinStatesMap - Map of deviceId to active Digital Twin scenario states
 * @returns {Object} Fleet metrics, individual device status, and priority rankings
 */
function getFleetIntelligence(twinStatesMap = {}) {
    const devices = getAllDevices();
    const now = Date.now();

    const deviceIntelligenceList = [];
    let safeCount = 0;
    let warningCount = 0;
    let highRiskCount = 0;
    let criticalCount = 0;
    let compromisedCount = 0;

    let highestRiskDev = null;
    let highestTempDev = null;
    let fastestWarmingDev = null;

    let maxRiskRank = -1;
    let maxTemp = -999;
    let maxVelocity = -999;

    devices.forEach(dev => {
        const dId = dev.deviceId;
        const latest = telemetryService.getLatestReading(dId);
        const analytics = telemetryService.getAnalyticsSummary(dId, 500);
        const predictive = telemetryService.getPredictiveAnalytics(dId);
        const twinState = twinStatesMap[dId] || {};

        const anomalyRes = anomalyService.detectAnomalies(dId, { twinState });
        const decisionRes = decisionService.getDecision(dId, { twinState });

        const isConnected = Boolean(latest && (now - latest.timestamp) < 30000);
        const curTemp = latest ? latest.temperature : null;
        const auc = analytics.cumulativeAuc || 0;
        const viability = analytics.viabilityPercent !== undefined ? analytics.viabilityPercent : 100.0;
        const velocity = predictive.rateOfChangePerMin || 0.0;
        const riskLevel = decisionRes.overallRisk || 'SAFE';

        // Categorize risk counters
        switch (riskLevel) {
            case 'SAFE':        safeCount++; break;
            case 'WARNING':     warningCount++; break;
            case 'HIGH':        highRiskCount++; break;
            case 'CRITICAL':    criticalCount++; break;
            case 'COMPROMISED': compromisedCount++; break;
            default:            safeCount++; break;
        }

        const devIntel = {
            deviceId: dId,
            unitName: dev.unitName,
            location: dev.location,
            sensorType: dev.sensorType,
            status: isConnected ? 'ONLINE' : 'DISCONNECTED',
            isConnected: isConnected,
            temperature: curTemp,
            auc: auc,
            viability: viability,
            thermalVelocity: velocity,
            predictedTemp60s: predictive.predictedTemp60s,
            timeTo8C: predictive.timeToThresholdSec,
            riskLevel: riskLevel,
            activeAnomaliesCount: anomalyRes.anomalies ? anomalyRes.anomalies.length : 0,
            activeAnomalies: anomalyRes.anomalies || [],
            decisionLevel: decisionRes.decision || 'MONITOR',
            primaryRecommendedAction: decisionRes.primaryAction || 'Monitor cold room baseline conditions.',
            explanation: decisionRes.explanation || '',
            batteryLevel: latest ? latest.batteryLevel : null,
            signalStrength: latest ? latest.signalStrength : null,
            timestamp: latest ? latest.timestamp : null
        };

        deviceIntelligenceList.push(devIntel);

        // Priority tracking
        const rank = SEVERITY_RANK[riskLevel] || 1;
        if (rank > maxRiskRank) {
            maxRiskRank = rank;
            highestRiskDev = devIntel;
        }

        if (curTemp !== null && curTemp > maxTemp) {
            maxTemp = curTemp;
            highestTempDev = devIntel;
        }

        if (velocity > maxVelocity) {
            maxVelocity = velocity;
            fastestWarmingDev = devIntel;
        }
    });

    return {
        timestamp: now,
        totalDevices: devices.length,
        safeDevices: safeCount,
        warningDevices: warningCount,
        highRiskDevices: highRiskCount,
        criticalDevices: criticalCount,
        compromisedDevices: compromisedCount,
        highestRiskDevice: highestRiskDev,
        highestTemperatureDevice: highestTempDev,
        fastestWarmingDevice: fastestWarmingDev,
        fleet: deviceIntelligenceList
    };
}

/**
 * Returns devices ranked from highest risk to lowest risk.
 * @param {Object} twinStatesMap 
 * @returns {Array} Sorted list of device intelligence objects
 */
function getFleetRiskRanking(twinStatesMap = {}) {
    const intel = getFleetIntelligence(twinStatesMap);
    const sorted = [...intel.fleet].sort((a, b) => {
        const rankA = SEVERITY_RANK[a.riskLevel] || 1;
        const rankB = SEVERITY_RANK[b.riskLevel] || 1;
        if (rankB !== rankA) return rankB - rankA;

        // Tie-breaker: higher temperature
        const tempA = a.temperature ?? -999;
        const tempB = b.temperature ?? -999;
        if (tempB !== tempA) return tempB - tempA;

        // Secondary tie-breaker: higher AUC
        return b.auc - a.auc;
    });

    return {
        timestamp: intel.timestamp,
        totalDevices: intel.totalDevices,
        highestRiskDevice: intel.highestRiskDevice,
        ranking: sorted
    };
}

module.exports = {
    getAllDevices,
    getDeviceById,
    registerDevice,
    ensureDeviceRegistered,
    getFleetLatestTelemetry,
    getFleetIntelligence,
    getFleetRiskRanking
};
