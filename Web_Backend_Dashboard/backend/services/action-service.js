// ==================== ACTION SERVICE ====================
// ColdChain AUC — Autonomous Response & Control Engine (Phase 9A)
// Translates Decision Support output into safe, explainable, auditable Digital Twin actions.
//
// SAFETY CONTRACT
// ===============
// 1. Never executes shell, filesystem, database, or network commands.
// 2. Only modifies in-memory Digital Twin scenario state via the provided applyScenario callback.
// 3. AUTONOMOUS mode is disabled by default.
// 4. In ASSISTED mode all actions require explicit operator approval before execution.
// 5. All executed actions are persisted in the SQLite `actions` audit log.

'use strict';

const db             = require('../database/database');
const decisionService = require('./decision-service');
const fleetService    = require('./fleet-service');

// ==================== CONTROL MODE ====================

// Default is ASSISTED — system recommends but does NOT execute without approval.
// AUTONOMOUS mode must be explicitly enabled per-device by the operator.
const deviceControlModes = {};
const DEFAULT_CONTROL_MODE = 'ASSISTED';
const VALID_CONTROL_MODES   = ['MANUAL', 'ASSISTED', 'AUTONOMOUS'];

// ==================== ACTION WHITELIST ====================

// Only these simulated Digital Twin operational commands are permitted.
const VALID_ACTIONS = [
    'NO_ACTION',
    'MONITOR',
    'RESTORE_COOLING',
    'CLOSE_DOOR',
    'RESET_TO_NORMAL',
    'START_RECOVERY',
    'ESCALATE_OPERATOR'
];

// Mapping action → target Digital Twin scenario
const ACTION_TO_SCENARIO = {
    RESTORE_COOLING: 'RECOVERY',
    CLOSE_DOOR:      'NORMAL',
    RESET_TO_NORMAL: 'RESET',
    START_RECOVERY:  'RECOVERY'
};

// Actions that do not change Digital Twin state (advisory only)
const ADVISORY_ACTIONS = new Set(['NO_ACTION', 'MONITOR', 'ESCALATE_OPERATOR']);

// ==================== ACTION MAPPING RULES ====================

/**
 * Deterministic rule engine: maps current decision + anomaly context → recommended action.
 * Consumes the Decision Engine output — does NOT duplicate its logic.
 *
 * @param {Object} decisionResult  Output of decisionService.getDecision()
 * @param {Object} twinState       Current Digital Twin scenario state for the device
 * @returns {{ action: string, reason: string }}
 */
function mapDecisionToAction(decisionResult, twinState = {}) {
    const { overallRisk, decision, anomalies, recommendations } = decisionResult;
    const scenario  = twinState.scenario  || 'NORMAL';
    const cooling   = twinState.coolingStatus || 'NORMAL';
    const door      = twinState.door      || 'CLOSED';
    const power     = twinState.power     || 'ON';

    // ---- COMPROMISED / INTEGRITY LOST ----
    if (decision === 'INTEGRITY_COMPROMISED' || overallRisk === 'COMPROMISED') {
        return {
            action: 'ESCALATE_OPERATOR',
            reason: 'Cold-chain integrity compromised. Cumulative AUC budget exhausted. Operator must assess and quarantine batch.'
        };
    }

    // ---- POWER OUTAGE → restore cooling ----
    if (scenario === 'POWER_OUTAGE' || power === 'OFF') {
        return {
            action: 'RESTORE_COOLING',
            reason: 'Power outage detected. Restoring cooling will transition the Digital Twin to RECOVERY mode and halt thermal rise.'
        };
    }

    // ---- DOOR OPEN EXPOSURE → close door ----
    if (scenario === 'DOOR_OPEN' || door === 'OPEN') {
        if (overallRisk === 'CRITICAL') {
            return {
                action: 'ESCALATE_OPERATOR',
                reason: 'Door-open with critical temperature. Operator intervention required before field closure is safe.'
            };
        }
        return {
            action: 'CLOSE_DOOR',
            reason: 'Open door is causing convective heat infiltration. Closing door will re-seal the thermal envelope.'
        };
    }

    // ---- COOLING FAILURE → escalate ----
    if (scenario === 'COOLING_FAILURE' || cooling === 'FAILED') {
        return {
            action: 'ESCALATE_OPERATOR',
            reason: 'Mechanical cooling failure detected. System cannot self-resolve compressor faults — operator service required.'
        };
    }

    // ---- HIGH AMBIENT ----
    if (scenario === 'HIGH_AMBIENT' || (twinState.ambientTemperature && twinState.ambientTemperature >= 35.0)) {
        if (overallRisk === 'CRITICAL' || overallRisk === 'HIGH') {
            return {
                action: 'ESCALATE_OPERATOR',
                reason: 'High ambient temperature causing critical thermal load. Room-level intervention required (HVAC / unit relocation).'
            };
        }
        return {
            action: 'MONITOR',
            reason: 'Elevated ambient temperature detected. System is monitoring thermal boundary; no immediate simulated action available.'
        };
    }

    // ---- RAPID WARMING ----
    if (overallRisk === 'CRITICAL' || decision === 'IMMEDIATE_ACTION_REQUIRED') {
        if (power === 'OFF' || scenario === 'POWER_OUTAGE') {
            return {
                action: 'RESTORE_COOLING',
                reason: 'Critical rapid warming with power OFF. Restoring power/cooling is the highest-priority corrective action.'
            };
        }
        return {
            action: 'ESCALATE_OPERATOR',
            reason: 'Critical thermal condition that cannot be resolved automatically. Immediate operator intervention required.'
        };
    }

    // ---- HIGH RISK ----
    if (overallRisk === 'HIGH' || decision === 'ACTION_REQUIRED') {
        // Check if we can attempt a recovery
        if (scenario === 'POWER_OUTAGE' || power === 'OFF') {
            return { action: 'RESTORE_COOLING', reason: 'High-risk thermal state with power outage. Initiating RECOVERY scenario.' };
        }
        return {
            action: 'ESCALATE_OPERATOR',
            reason: 'High-risk thermal condition detected. Operator should verify physical cooling system status.'
        };
    }

    // ---- WARNING ----
    if (overallRisk === 'WARNING' || decision === 'ATTENTION_REQUIRED') {
        return {
            action: 'MONITOR',
            reason: 'Thermal warning detected. System is within manageable limits; heightened monitoring recommended.'
        };
    }

    // ---- SAFE / BASELINE ----
    return {
        action: 'NO_ACTION',
        reason: 'Storage conditions are within safe operating parameters. No control intervention required.'
    };
}

// ==================== CONTROL MODE API ====================

function getControlMode(deviceId) {
    return deviceControlModes[deviceId] || DEFAULT_CONTROL_MODE;
}

function setControlMode(deviceId, mode) {
    if (!VALID_CONTROL_MODES.includes(mode)) {
        throw new Error(`Invalid control mode: ${mode}. Must be one of: ${VALID_CONTROL_MODES.join(', ')}`);
    }
    deviceControlModes[deviceId] = mode;
    return mode;
}

// ==================== AUDIT LOG ====================

/**
 * Persists an action record to the SQLite `actions` table.
 */
function recordAction({ deviceId, action, reason, risk, decisionLevel, controlMode, source, approved, executed, result }) {
    const stmt = db.prepare(`
        INSERT INTO actions (deviceId, action, reason, risk, decisionLevel, controlMode, source, approved, executed, result, timestamp)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const res = stmt.run(
        deviceId,
        action,
        reason,
        risk,
        decisionLevel,
        controlMode,
        source || 'SYSTEM',
        approved ? 1 : 0,
        executed ? 1 : 0,
        result || null,
        Date.now()
    );
    return res.lastInsertRowid;
}

/**
 * Updates an existing action record after execution.
 */
function updateActionRecord(id, { approved, executed, result }) {
    const stmt = db.prepare(`
        UPDATE actions
        SET approved = ?, executed = ?, result = ?
        WHERE id = ?
    `);
    stmt.run(approved ? 1 : 0, executed ? 1 : 0, result || null, id);
}

/**
 * Find a pending (not-yet-approved) action record for the device.
 */
function findPendingAction(deviceId, action) {
    const stmt = db.prepare(`
        SELECT * FROM actions
        WHERE deviceId = ? AND action = ? AND approved = 1 AND executed = 0
        ORDER BY timestamp DESC
        LIMIT 1
    `);
    return stmt.get(deviceId, action) || null;
}

/**
 * Retrieve recent action history for a device.
 */
function getActionHistory(deviceId = 'ESP-001', limit = 20) {
    const stmt = db.prepare(`
        SELECT id, deviceId, action, reason, risk, decisionLevel, controlMode,
               source, approved, executed, result, timestamp, created_at
        FROM actions
        WHERE deviceId = ?
        ORDER BY timestamp DESC
        LIMIT ?
    `);
    return stmt.all(deviceId, limit);
}

// ==================== CORE ACTION ENGINE ====================

/**
 * Returns the recommended action for a device given its current Decision Engine output and Twin state.
 * Does NOT execute anything. Purely advisory.
 *
 * @param {string} deviceId
 * @param {Object} twinState       Current Digital Twin in-memory state
 * @param {Object} [decisionResult] Pre-computed decision (optional, will compute if not supplied)
 * @returns {Object} Action recommendation
 */
function getActionRecommendation(deviceId, twinState = {}, decisionResult = null) {
    const decision = decisionResult || decisionService.getDecision(deviceId, { twinState });
    const { action, reason } = mapDecisionToAction(decision, twinState);
    const controlMode = getControlMode(deviceId);
    const requiresApproval = controlMode === 'ASSISTED' || controlMode === 'MANUAL';

    return {
        deviceId,
        currentRisk:     decision.overallRisk,
        decisionLevel:   decision.decision,
        recommendedAction: action,
        reason,
        controlMode,
        requiresApproval,
        timestamp: Date.now()
    };
}

/**
 * Executes an action against the Digital Twin by invoking the supplied applyScenario callback.
 * Returns the action result with previous and new state.
 *
 * @param {string}   deviceId
 * @param {string}   action         Must be in VALID_ACTIONS
 * @param {Object}   twinState      Current Digital Twin in-memory state (passed by reference)
 * @param {Function} applyScenario  Callback that applies a scenario string to the twin state
 * @param {string}   [source]       'OPERATOR' or 'SYSTEM'
 * @returns {Object} Execution result
 */
function executeAction(deviceId, action, twinState, applyScenario, source = 'OPERATOR') {
    if (!VALID_ACTIONS.includes(action)) {
        throw new Error(`Invalid action: ${action}. Must be one of: ${VALID_ACTIONS.join(', ')}`);
    }

    const previousScenario = twinState.scenario || 'NORMAL';

    // Advisory actions — no state mutation
    if (ADVISORY_ACTIONS.has(action)) {
        const decision = decisionService.getDecision(deviceId, { twinState });
        const rec = getActionRecommendation(deviceId, twinState, decision);

        recordAction({
            deviceId,
            action,
            reason:        rec.reason,
            risk:          decision.overallRisk,
            decisionLevel: decision.decision,
            controlMode:   getControlMode(deviceId),
            source,
            approved:  true,
            executed:  true,
            result:    action === 'ESCALATE_OPERATOR' ? 'ESCALATED' : 'ACKNOWLEDGED'
        });

        return {
            deviceId,
            action,
            previousState: previousScenario,
            newState:      previousScenario,
            executed:      true,
            advisory:      true,
            result:        action === 'ESCALATE_OPERATOR' ? 'ESCALATED' : 'ACKNOWLEDGED',
            timestamp:     Date.now()
        };
    }

    // Physical Digital Twin state transition
    const targetScenario = ACTION_TO_SCENARIO[action];
    if (!targetScenario) {
        throw new Error(`No scenario mapping for action: ${action}`);
    }

    // Idempotency: already in target state?
    const currentScenario = twinState.scenario || 'NORMAL';
    const recovered = ['RECOVERY', 'NORMAL'];
    if (targetScenario === 'RECOVERY' && recovered.includes(currentScenario) && currentScenario !== 'POWER_OUTAGE' && currentScenario !== 'COOLING_FAILURE') {
        const decision = decisionService.getDecision(deviceId, { twinState });
        recordAction({
            deviceId,
            action,
            reason:        'Idempotency guard: device already in recovery or normal state.',
            risk:          decision.overallRisk,
            decisionLevel: decision.decision,
            controlMode:   getControlMode(deviceId),
            source,
            approved:  true,
            executed:  false,
            result:    'already_in_target_state'
        });
        return {
            deviceId,
            action,
            previousState: previousScenario,
            newState:      currentScenario,
            executed:      false,
            result:        'already_in_target_state',
            timestamp:     Date.now()
        };
    }

    // Apply the scenario transition via the authorized callback
    applyScenario(targetScenario);
    const newScenario = twinState.scenario || targetScenario;

    const decision = decisionService.getDecision(deviceId, { twinState });

    recordAction({
        deviceId,
        action,
        reason:        `Operator-approved action transitioned Digital Twin from ${previousScenario} to ${newScenario}.`,
        risk:          decision.overallRisk,
        decisionLevel: decision.decision,
        controlMode:   getControlMode(deviceId),
        source,
        approved:  true,
        executed:  true,
        result:    `TRANSITIONED:${previousScenario}→${newScenario}`
    });

    return {
        deviceId,
        action,
        previousState: previousScenario,
        newState:      newScenario,
        executed:      true,
        result:        `TRANSITIONED:${previousScenario}→${newScenario}`,
        timestamp:     Date.now()
    };
}

// ==================== FLEET ACTION RECOMMENDATIONS ====================

/**
 * Returns action recommendations for all registered fleet devices.
 * @param {Object} twinStatesMap   Map of deviceId → twin state
 * @returns {Array} List of action recommendation objects per device
 */
function getFleetActionRecommendations(twinStatesMap = {}) {
    const devices = fleetService.getAllDevices();
    return devices.map(dev => {
        const twinState = twinStatesMap[dev.deviceId] || {};
        try {
            const rec = getActionRecommendation(dev.deviceId, twinState);
            return {
                deviceId:  dev.deviceId,
                unitName:  dev.unitName,
                location:  dev.location,
                recommendedAction: rec.recommendedAction,
                reason:    rec.reason,
                currentRisk: rec.currentRisk,
                decisionLevel: rec.decisionLevel,
                controlMode:   rec.controlMode,
                requiresApproval: rec.requiresApproval
            };
        } catch (e) {
            return {
                deviceId:  dev.deviceId,
                unitName:  dev.unitName,
                location:  dev.location,
                recommendedAction: 'MONITOR',
                reason:    'Action evaluation error: ' + e.message,
                currentRisk: 'SAFE',
                decisionLevel: 'MONITOR',
                controlMode:   getControlMode(dev.deviceId),
                requiresApproval: true
            };
        }
    });
}

module.exports = {
    VALID_ACTIONS,
    VALID_CONTROL_MODES,
    ACTION_TO_SCENARIO,
    ADVISORY_ACTIONS,
    getControlMode,
    setControlMode,
    getActionRecommendation,
    executeAction,
    getActionHistory,
    getFleetActionRecommendations,
    recordAction,
    findPendingAction,
    updateActionRecord,
    mapDecisionToAction
};
