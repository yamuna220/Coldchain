// ==================== DECISION SERVICE ====================
// ColdChain AUC — Decision Support & Recommended Action Engine (Phase 7D)
// Transforms telemetry, physics trends, historical AUC, anomalies, and Digital Twin state into explainable recommendations.

'use strict';

const db = require('../database/database');
const telemetryService = require('./telemetry-service');
const anomalyService   = require('./anomaly-service');

/**
 * Priority values for sorting recommendations:
 * Priority 1: Immediate safety/integrity action
 * Priority 2: Corrective action
 * Priority 3: Investigation
 * Priority 4: Monitoring / Baseline
 */
const ANOMALY_RECOMMENDATION_RULES = {
    POWER_OUTAGE: (anom, ctx) => ({
        priority: 1,
        urgency: 'IMMEDIATE',
        action: 'Restore refrigeration power immediately.',
        reason: `Without active cooling, internal temperature will continue moving toward ambient temperature.` +
                (ctx.timeToThresholdSec !== null && ctx.timeToThresholdSec > 0 
                    ? ` Safe threshold may be exceeded in approximately ${ctx.timeToThresholdSec} seconds.` 
                    : ''),
        expectedOutcome: 'Prevent further temperature increase and thermal damage.',
        secondaryActions: ['Verify compressor/refrigeration system status.', 'Prepare backup power generator if outage persists.']
    }),

    RAPID_WARMING: (anom, ctx) => ({
        priority: 1,
        urgency: ctx.overallRisk === 'CRITICAL' ? 'IMMEDIATE' : 'HIGH',
        action: 'Inspect refrigeration performance and investigate the source of thermal warming.',
        reason: `Temperature is rising at ${ctx.dTdt >= 0 ? '+' : ''}${ctx.dTdt.toFixed(2)}°C/s` +
                (ctx.timeToThresholdSec !== null && ctx.timeToThresholdSec > 0 
                    ? ` and is projected to exceed the safe threshold in approximately ${ctx.timeToThresholdSec} seconds.` 
                    : '.'),
        expectedOutcome: 'Halt rapid thermal ingress before safe boundaries are breached.',
        secondaryActions: ['Check door closure seal.', 'Verify cooling system condenser airflow.']
    }),

    COOLING_FAILURE: (anom, ctx) => ({
        priority: 1,
        urgency: 'IMMEDIATE',
        action: 'Inspect refrigeration/compressor operation immediately.',
        reason: 'Refrigeration compressor power is active, but temperature is not decreasing.',
        expectedOutcome: 'Restore compressor cooling capacity to bring internal temperature down.',
        secondaryActions: ['Do not assume temperature recovery until a sustained cooling trend is observed.', 'Check coolant lines for leaks.']
    }),

    COMPROMISED_INTEGRITY: (anom, ctx) => ({
        priority: 1,
        urgency: 'IMMEDIATE',
        action: 'Cold-chain integrity is compromised. Stop normal distribution/handling and perform the required product integrity assessment.',
        reason: `Cumulative thermal exposure (${ctx.cumulativeAuc} DM) has reached or exceeded the 500 DM safety budget limit.`,
        expectedOutcome: 'Isolate compromised batch to prevent deployment of compromised materials.',
        secondaryActions: ['Log quarantine event in batch management audit trail.']
    }),

    SENSOR_ANOMALY: (anom, ctx) => ({
        priority: 1,
        urgency: 'IMMEDIATE',
        action: 'Inspect the temperature sensor and telemetry source.',
        reason: 'Anomalous or out-of-range sensor readings detected.',
        expectedOutcome: 'Restore accurate physical telemetry readings.',
        secondaryActions: ['Do not rely on anomalous sensor values for operational decisions until sensor integrity is verified.']
    }),

    STALE_TELEMETRY: (anom, ctx) => ({
        priority: 1,
        urgency: 'IMMEDIATE',
        action: 'Check the telemetry connection, Digital Twin/ESP node, backend service, and network path.',
        reason: 'Telemetry stream is stale or unavailable. Temperature state cannot be confirmed while telemetry is stale.',
        expectedOutcome: 'Re-establish active IoT data streaming.',
        secondaryActions: ['Verify physical ESP8266 power and Wi-Fi signal.']
    }),

    HIGH_TEMPERATURE: (anom, ctx) => {
        const temp = ctx.currentTemp || anom.value || 9.0;
        let action = '';
        let urgency = 'HIGH';

        if (temp >= 15.0) {
            action = 'Immediately assess cold-chain integrity and restrict normal handling until product integrity is evaluated.';
            urgency = 'IMMEDIATE';
        } else if (temp >= 10.0) {
            action = 'Take corrective action to restore the cold-storage temperature.';
            urgency = 'HIGH';
        } else {
            action = 'Investigate thermal excursion and continue close monitoring.';
            urgency = 'MEDIUM';
        }

        return {
            priority: 2,
            urgency: urgency,
            action: action,
            reason: `Internal storage temperature is ${temp.toFixed(1)}°C, breaching safe upper threshold (8.0°C).`,
            expectedOutcome: 'Return internal temperature to target 2-8°C clinical safe operating window.',
            secondaryActions: ['Check thermostat setpoint.', 'Ensure door is securely closed.']
        };
    },

    DOOR_OPEN_EXPOSURE: (anom, ctx) => ({
        priority: 2,
        urgency: 'HIGH',
        action: 'Close the storage door and verify door seal/closure.',
        reason: 'Open door is introducing ambient heat into the refrigerated chamber.',
        expectedOutcome: 'Re-establish insulated thermal envelope to stop warm air infiltration.',
        secondaryActions: ctx.dTdt > 0.1 ? ['Investigate continued heat ingress.'] : ['Verify door gasket integrity.']
    }),

    PROLONGED_HIGH_TEMPERATURE: (anom, ctx) => {
        const duration = anom.value || 0;
        const action = duration > 300 
            ? 'Treat the batch as high-risk and perform an integrity assessment.'
            : 'Investigate prolonged thermal exposure and assess affected batch integrity.';

        return {
            priority: 2,
            urgency: duration > 300 ? 'IMMEDIATE' : 'HIGH',
            action: action,
            reason: `Storage unit has sustained thermal excursion for ${duration} seconds above 8.0°C.`,
            expectedOutcome: 'Mitigate cumulative thermal damage accumulation.',
            secondaryActions: ['Check historical AUC accumulation.']
        };
    },

    HIGH_AMBIENT: (anom, ctx) => ({
        priority: 3,
        urgency: 'MEDIUM',
        action: 'Reduce environmental thermal load and verify refrigeration capacity.',
        reason: `Ambient room environment is increasing external heat flux on the storage unit.`,
        expectedOutcome: 'Lower environmental heat load on the cold storage enclosure.',
        secondaryActions: ['Move the unit to a suitable controlled environment if available.', 'Enable HVAC cooling in facility room.']
    }),

    RAPID_COOLING: (anom, ctx) => ({
        priority: 4,
        urgency: 'LOW',
        action: 'Continue monitoring the cooling trajectory and verify that the temperature remains within the safe operating range.',
        reason: `Temperature is decreasing rapidly (${ctx.dTdt.toFixed(2)}°C/s).`,
        expectedOutcome: 'Ensure temperature stabilizes within 2–8°C target without sub-zero freezing.',
        secondaryActions: ['Verify thermostat temperature cut-off logic.']
    })
};

/**
 * Persists decision to SQLite database with event-based deduplication.
 */
function syncDecisionToDatabase(deviceId, decisionResult, timestamp) {
    const latestStmt = db.prepare(`
        SELECT id, decision, urgency, overallRisk, primaryAction
        FROM decisions
        WHERE deviceId = ?
        ORDER BY timestamp DESC
        LIMIT 1
    `);
    const latest = latestStmt.get(deviceId);

    if (latest && 
        latest.decision === decisionResult.decision &&
        latest.urgency === decisionResult.urgency &&
        latest.overallRisk === decisionResult.overallRisk &&
        latest.primaryAction === decisionResult.primaryAction) {
        
        // Update timestamp of latest record to avoid duplicate rows
        const updateStmt = db.prepare(`
            UPDATE decisions
            SET timestamp = ?, explanation = ?
            WHERE id = ?
        `);
        updateStmt.run(timestamp, decisionResult.explanation, latest.id);
        return latest.id;
    }

    // Insert new decision record
    const insertStmt = db.prepare(`
        INSERT INTO decisions (deviceId, decision, urgency, overallRisk, primaryAction, explanation, timestamp)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const res = insertStmt.run(
        deviceId,
        decisionResult.decision,
        decisionResult.urgency,
        decisionResult.overallRisk,
        decisionResult.primaryAction,
        decisionResult.explanation,
        timestamp
    );
    return res.lastInsertRowid;
}

/**
 * Generates structured decision support and actionable recommendations.
 * @param {string} deviceId 
 * @param {Object} [options] 
 * @param {Object} [options.twinState] 
 * @returns {Object} Structured decision decision engine output
 */
function getDecision(deviceId = 'ESP-001', options = {}) {
    const targetDevice = deviceId;
    const now = Date.now();

    const anomalyEval = anomalyService.detectAnomalies(targetDevice, options);
    const predictive  = telemetryService.getPredictiveAnalytics(targetDevice);
    const analytics   = telemetryService.getAnalyticsSummary(targetDevice, 500);
    const latest      = telemetryService.getLatestReading(targetDevice);
    const twinState   = options.twinState || {};

    const currentTemp = latest ? latest.temperature : null;
    const dTdt = predictive.rateOfChangePerSec || 0.0;
    const cumulativeAuc = analytics.cumulativeAuc || 0;
    const overallRisk = anomalyEval.overallSeverity || 'SAFE';

    const context = {
        currentTemp,
        dTdt,
        timeToThresholdSec: predictive.timeToThresholdSec,
        cumulativeAuc,
        remainingBudget: predictive.remainingBudget || Math.max(0, 500 - cumulativeAuc),
        overallRisk,
        twinScenario: twinState.scenario || 'NORMAL'
    };

    // Build raw recommendations from detected anomalies
    const recList = [];
    const secondaryActions = new Set();

    anomalyEval.anomalies.forEach(anom => {
        const ruleFn = ANOMALY_RECOMMENDATION_RULES[anom.type];
        if (ruleFn) {
            const rec = ruleFn(anom, context);
            recList.push(rec);
            if (rec.secondaryActions) {
                rec.secondaryActions.forEach(act => secondaryActions.add(act));
            }
        }
    });

    // Sort recommendations by priority (1 is highest priority)
    recList.sort((a, b) => a.priority - b.priority);

    // Determine decision level & urgency mapping
    let decision = 'MONITOR';
    let urgency  = 'LOW';
    let primaryAction = 'Maintain current storage conditions and routine monitoring.';
    let explanation   = 'Cold-chain storage parameters are optimal and fully compliant.';

    if (cumulativeAuc >= 500 || overallRisk === 'COMPROMISED') {
        decision = 'INTEGRITY_COMPROMISED';
        urgency  = 'IMMEDIATE';
        primaryAction = 'Cold-chain integrity is compromised. Stop normal distribution/handling and perform the required product integrity assessment.';
        explanation = `Cumulative thermal exposure has reached ${cumulativeAuc} DM (budget: 500 DM).`;
    } else if (overallRisk === 'CRITICAL') {
        decision = 'IMMEDIATE_ACTION_REQUIRED';
        urgency  = 'IMMEDIATE';
        if (recList.length > 0) {
            primaryAction = recList[0].action;
            explanation   = recList[0].reason;
        } else {
            primaryAction = 'Take immediate action to resolve thermal critical condition.';
            explanation   = 'Critical thermal state detected.';
        }
    } else if (overallRisk === 'HIGH') {
        decision = 'ACTION_REQUIRED';
        urgency  = 'HIGH';
        if (recList.length > 0) {
            primaryAction = recList[0].action;
            explanation   = recList[0].reason;
        } else {
            primaryAction = 'Corrective action required to restore target thermal baseline.';
            explanation   = 'High-risk thermal trend detected.';
        }
    } else if (overallRisk === 'WARNING') {
        decision = 'ATTENTION_REQUIRED';
        urgency  = 'MEDIUM';
        if (recList.length > 0) {
            primaryAction = recList[0].action;
            explanation   = recList[0].reason;
        } else {
            primaryAction = 'Investigate thermal excursion and continue close monitoring.';
            explanation   = 'Thermal warning threshold breached.';
        }
    } else {
        // SAFE state - check recovery condition with historical AUC
        decision = 'MONITOR';
        urgency  = 'LOW';
        if (currentTemp !== null && currentTemp <= 8.0 && cumulativeAuc > 0) {
            primaryAction = 'Continue routine thermal monitoring.';
            explanation   = `Temperature has returned to the safe range (${currentTemp.toFixed(1)}°C), but accumulated thermal exposure (${cumulativeAuc} DM) remains.`;
        } else if (currentTemp !== null && currentTemp <= 8.0) {
            primaryAction = 'Maintain current storage conditions and routine monitoring.';
            explanation   = `Temperature is operating within safe 2.0-8.0°C range with zero cumulative thermal damage.`;
        }
    }

    // Prepare final sorted recommendations array for output
    const finalRecommendations = recList.map((r, idx) => ({
        priority: r.priority,
        urgency: r.urgency,
        action: r.action,
        reason: r.reason,
        expectedOutcome: r.expectedOutcome
    }));

    if (finalRecommendations.length === 0) {
        finalRecommendations.push({
            priority: 4,
            urgency: urgency,
            action: primaryAction,
            reason: explanation,
            expectedOutcome: 'Sustain cold-chain thermal stability within 2-8°C clinical limits.'
        });
    }

    const decisionResult = {
        deviceId: targetDevice,
        overallRisk: overallRisk,
        decision: decision,
        urgency: urgency,
        primaryAction: primaryAction,
        explanation: explanation,
        recommendations: finalRecommendations,
        additionalActions: Array.from(secondaryActions),
        telemetryContext: {
            currentTemperature: currentTemp,
            rateOfChangePerSec: dTdt,
            rateOfChangePerMin: Number((dTdt * 60).toFixed(2)),
            predictedTemp60s: predictive.predictedTemp60s,
            timeToThresholdSec: predictive.timeToThresholdSec,
            estimatedRecoveryTimeSec: predictive.estimatedRecoveryTimeSec,
            cumulativeAuc: cumulativeAuc,
            remainingBudget: predictive.remainingBudget || Math.max(0, 500 - cumulativeAuc),
            twinScenario: twinState.scenario || 'NORMAL'
        },
        generatedAt: now
    };

    syncDecisionToDatabase(targetDevice, decisionResult, now);

    return decisionResult;
}

/**
 * Retrieves decision history records from SQLite.
 * @param {string} deviceId 
 * @param {number} [limit=20] 
 */
function getDecisionHistory(deviceId = 'ESP-001', limit = 20) {
    const stmt = db.prepare(`
        SELECT id, deviceId, decision, urgency, overallRisk, primaryAction, explanation, timestamp, created_at
        FROM decisions
        WHERE deviceId = ?
        ORDER BY timestamp DESC
        LIMIT ?
    `);
    return stmt.all(deviceId, limit);
}

/**
 * Deletes decision history records for a test device.
 * @param {string} deviceId 
 */
function deleteDecisionsByDevice(deviceId) {
    const stmt = db.prepare(`DELETE FROM decisions WHERE deviceId = ?`);
    return stmt.run(deviceId).changes;
}

module.exports = {
    getDecision,
    getDecisionHistory,
    deleteDecisionsByDevice
};
