// ==================== TELEMETRY ROUTES ====================
// ColdChain AUC — REST API endpoints for IoT telemetry.
// Phase 5C: ESP8266 ingress (POST) and Dashboard polling (GET).

'use strict';

const express          = require('express');
const router           = express.Router();
const telemetryService = require('../services/telemetry-service');
const anomalyService   = require('../services/anomaly-service');
const decisionService  = require('../services/decision-service');
const fleetService     = require('../services/fleet-service');
const actionService    = require('../services/action-service');
const recoveryService  = require('../services/recovery-service');

// Per-device in-memory scenario state map (Phase 8 Multi-Device Digital Twin)
const activeDigitalTwinStates = {};

function getDigitalTwinState(deviceId = 'ESP-001') {
    const dId = deviceId || 'ESP-001';
    if (!activeDigitalTwinStates[dId]) {
        activeDigitalTwinStates[dId] = {
            scenario: 'NORMAL',
            ambientTemperature: 28.0,
            internalTemperature: 4.0,
            power: 'ON',
            door: 'CLOSED',
            coolingStatus: 'NORMAL',
            deviceId: dId,
            updatedBy: 'SYSTEM',
            timestamp: Date.now()
        };
    }
    return activeDigitalTwinStates[dId];
}

const VALID_SCENARIOS = ['NORMAL', 'POWER_OUTAGE', 'DOOR_OPEN', 'COOLING_FAILURE', 'HIGH_AMBIENT', 'RECOVERY', 'RESET'];

// ==================== FLEET TELEMETRY & INTELLIGENCE ENDPOINTS (PHASE 8) ====================

/**
 * GET /api/telemetry/fleet
 * Returns the latest telemetry reading for every registered device in the fleet.
 */
router.get('/fleet', (req, res) => {
    try {
        const fleetTelemetry = fleetService.getFleetLatestTelemetry();
        res.status(200).json(fleetTelemetry);
    } catch (err) {
        console.error('[Telemetry API] GET /fleet error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/fleet/risk
 * Returns devices sorted from highest risk to lowest risk along with priority metrics.
 */
router.get('/fleet/risk', (req, res) => {
    try {
        const riskRanking = fleetService.getFleetRiskRanking(activeDigitalTwinStates);
        res.status(200).json(riskRanking);
    } catch (err) {
        console.error('[Telemetry API] GET /fleet/risk error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/fleet/intelligence
 * Returns comprehensive aggregated fleet intelligence, metric cards, priority alerts, and risk rankings.
 */
router.get('/fleet/intelligence', (req, res) => {
    try {
        const intelligence = fleetService.getFleetIntelligence(activeDigitalTwinStates);
        res.status(200).json(intelligence);
    } catch (err) {
        console.error('[Telemetry API] GET /fleet/intelligence error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * POST /api/telemetry
 * Receives temperature telemetry readings from ESP8266 or HTTP clients.
 */
router.post('/', (req, res) => {
    try {
        const { deviceId, temperature, timestamp, batteryLevel, signalStrength } = req.body || {};

        const missing = [];
        if (!deviceId || typeof deviceId !== 'string' || deviceId.trim() === '') missing.push('deviceId');
        if (typeof temperature !== 'number' || isNaN(temperature)) missing.push('temperature');
        if (typeof timestamp !== 'number' || isNaN(timestamp)) missing.push('timestamp');

        if (missing.length > 0) {
            return res.status(400).json({
                error: `Missing required fields: ${missing.join(', ')}`
            });
        }

        if (batteryLevel !== undefined && batteryLevel !== null) {
            if (typeof batteryLevel !== 'number' || batteryLevel < 0 || batteryLevel > 100) {
                return res.status(400).json({ error: 'batteryLevel must be a number between 0 and 100' });
            }
        }

        if (signalStrength !== undefined && signalStrength !== null) {
            if (typeof signalStrength !== 'number') {
                return res.status(400).json({ error: 'signalStrength must be a number' });
            }
        }

        const result = telemetryService.insertReading({
            deviceId: deviceId.trim(),
            temperature,
            timestamp,
            batteryLevel: batteryLevel ?? null,
            signalStrength: signalStrength ?? null
        });

        // Phase 9B: Closed-Loop Telemetry Hook
        try {
            const dId = deviceId.trim();
            const twinState = getDigitalTwinState(dId);
            
            // Calculate velocity
            const readings = telemetryService.getReadings(dId, 2);
            let velocity = 0;
            if (readings && readings.length === 2) {
                const dt = (readings[0].timestamp - readings[1].timestamp) / 1000;
                if (dt > 0) velocity = (readings[0].temperature - readings[1].temperature) / dt;
            }
            const latestTelemetry = { temperature, velocity, timestamp };

            // 1. Observe active recovery verify window
            recoveryService.observeRecovery(dId, latestTelemetry, twinState);

            // 2. Autonomous Action Trigger
            if (actionService.getControlMode(dId) === 'AUTONOMOUS') {
                const activeRec = recoveryService.getActiveRecovery(dId);
                // Only trigger if no active recovery blocking it
                if (!activeRec) {
                    const decision = decisionService.getDecision(dId, { twinState });
                    const rec = actionService.getActionRecommendation(dId, twinState, decision);
                    // Safe whitelisted actions are executed autonomously
                    if (rec.recommendedAction !== 'NO_ACTION' && rec.recommendedAction !== 'MONITOR' && rec.recommendedAction !== 'ESCALATE_OPERATOR') {
                        // Attempt to Start Recovery
                        const interlock = recoveryService.enforceSafetyInterlocks(dId, rec.recommendedAction, decision.decision);
                        if (interlock.safe) {
                            const recovery = recoveryService.startRecovery(dId, decision.decision, rec.recommendedAction, temperature, velocity);
                            
                            // Immediately execute the action on twin
                            function applyScenario(scenario) {
                                twinState.scenario  = scenario === 'RESET' ? 'NORMAL' : scenario;
                                twinState.deviceId  = dId;
                                twinState.updatedBy = 'SYSTEM_AUTONOMOUS';
                                twinState.timestamp = Date.now();
                                switch (scenario) {
                                    case 'RECOVERY':
                                    case 'NORMAL':
                                        twinState.power = 'ON';
                                        twinState.door  = 'CLOSED';
                                        twinState.coolingStatus = 'NORMAL';
                                        twinState.ambientTemperature = 28.0;
                                        break;
                                    case 'RESET':
                                        twinState.power = 'ON';
                                        twinState.door  = 'CLOSED';
                                        twinState.coolingStatus = 'NORMAL';
                                        twinState.ambientTemperature = 28.0;
                                        twinState.internalTemperature = 4.0;
                                        twinState.scenario = 'NORMAL';
                                        break;
                                }
                                try { telemetryService.recordScenarioEvent(dId, scenario, 'SYSTEM_AUTONOMOUS'); } catch (e) {}
                            }
                            
                            const execResult = actionService.executeAction(dId, rec.recommendedAction, twinState, applyScenario, 'SYSTEM_AUTONOMOUS');
                            if (execResult.executed) {
                                recoveryService.markActionExecuted(dId, null, twinState);
                            } else {
                                recoveryService.cancelRecovery(dId, recovery.recoveryId);
                            }
                        }
                    }
                }
            }
        } catch (e) {
            console.error('[Telemetry API] Phase 9B lifecycle error:', e.message);
        }

        res.status(200).json({
            status: 'ok',
            id: result.id
        });
    } catch (err) {
        console.error('[Telemetry API] POST error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/latest
 * Query params: ?deviceId=ESP-001
 */
router.get('/latest', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        const reading = telemetryService.getLatestReading(deviceId);

        if (!reading) {
            return res.status(404).json({
                error: `No telemetry found for device ${deviceId}`
            });
        }

        res.status(200).json({
            deviceId: reading.deviceId,
            temperature: reading.temperature,
            timestamp: reading.timestamp,
            batteryLevel: reading.batteryLevel,
            signalStrength: reading.signalStrength
        });
    } catch (err) {
        console.error('[Telemetry API] GET /latest error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry
 * Query params: ?deviceId=ESP-001&history=true&limit=100
 */
router.get('/', (req, res) => {
    try {
        const { deviceId, history, limit } = req.query;
        const targetDevice = deviceId || 'ESP-001';

        if (history === 'true') {
            const parsedLimit = parseInt(limit, 10) || 100;
            const readings = telemetryService.getReadings(targetDevice, parsedLimit);
            return res.status(200).json(readings.map(r => ({
                deviceId: r.deviceId,
                temperature: r.temperature,
                timestamp: r.timestamp,
                batteryLevel: r.batteryLevel,
                signalStrength: r.signalStrength
            })));
        }

        const reading = telemetryService.getLatestReading(targetDevice);

        if (!reading) {
            return res.status(404).json({
                error: `No telemetry found for device ${targetDevice}`
            });
        }

        res.status(200).json({
            deviceId: reading.deviceId,
            temperature: reading.temperature,
            timestamp: reading.timestamp,
            batteryLevel: reading.batteryLevel,
            signalStrength: reading.signalStrength
        });
    } catch (err) {
        console.error('[Telemetry API] GET / error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/analytics
 * Query params: ?deviceId=ESP-001&limit=500
 */
router.get('/analytics', (req, res) => {
    try {
        const { deviceId, limit } = req.query;
        const targetDevice = deviceId || 'ESP-001';
        const parsedLimit = parseInt(limit, 10) || 500;

        const analytics = telemetryService.getAnalyticsSummary(targetDevice, parsedLimit);
        res.status(200).json(analytics);
    } catch (err) {
        console.error('[Telemetry API] GET /analytics error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/predictive
 * Query params: ?deviceId=ESP-001
 */
router.get('/predictive', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        const prediction = telemetryService.getPredictiveAnalytics(deviceId);
        res.status(200).json(prediction);
    } catch (err) {
        console.error('[Telemetry API] GET /predictive error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/anomalies
 * Query params: ?deviceId=ESP-001
 */
router.get('/anomalies', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        const twinState = getDigitalTwinState(deviceId);
        const evaluation = anomalyService.detectAnomalies(deviceId, { twinState });
        res.status(200).json(evaluation);
    } catch (err) {
        console.error('[Telemetry API] GET /anomalies error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/alerts
 * Query params: ?deviceId=ESP-001&activeOnly=true
 */
router.get('/alerts', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        const activeOnly = req.query.activeOnly === 'true';
        
        if (activeOnly) {
            const activeAlerts = anomalyService.getActiveAlerts(deviceId);
            return res.status(200).json(activeAlerts);
        }

        const limit = parseInt(req.query.limit, 10) || 50;
        const allAlerts = anomalyService.getAllAlerts(deviceId, limit);
        res.status(200).json(allAlerts);
    } catch (err) {
        console.error('[Telemetry API] GET /alerts error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/decision
 * Query params: ?deviceId=ESP-001
 */
router.get('/decision', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        const twinState = getDigitalTwinState(deviceId);
        const decisionResult = decisionService.getDecision(deviceId, { twinState });
        res.status(200).json(decisionResult);
    } catch (err) {
        console.error('[Telemetry API] GET /decision error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/decisions
 * Query params: ?deviceId=ESP-001&limit=20
 */
router.get('/decisions', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        const limit = parseInt(req.query.limit, 10) || 20;
        const history = decisionService.getDecisionHistory(deviceId, limit);
        res.status(200).json(history);
    } catch (err) {
        console.error('[Telemetry API] GET /decisions error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/telemetry/scenario
 * Returns current Digital Twin state for a specific deviceId.
 * Query params: ?deviceId=ESP-001
 */
router.get('/scenario', (req, res) => {
    const deviceId = req.query.deviceId || 'ESP-001';
    const state = getDigitalTwinState(deviceId);
    res.status(200).json(state);
});

/**
 * POST /api/telemetry/scenario
 * Updates active Digital Twin scenario for a specific deviceId with strict validation and persistence.
 */
router.post('/scenario', (req, res) => {
    const { scenario, deviceId = 'ESP-001', updatedBy = 'UI', ambientTemperature, internalTemperature, power, door, coolingStatus } = req.body || {};

    if (!scenario || !VALID_SCENARIOS.includes(scenario)) {
        return res.status(400).json({ error: 'Invalid scenario' });
    }

    const state = getDigitalTwinState(deviceId);
    state.scenario = scenario === 'RESET' ? 'NORMAL' : scenario;
    state.deviceId = deviceId;
    state.updatedBy = updatedBy;
    state.timestamp = Date.now();

    switch (scenario) {
        case 'NORMAL':
            state.power = 'ON';
            state.door = 'CLOSED';
            state.coolingStatus = 'NORMAL';
            state.ambientTemperature = 28.0;
            break;

        case 'POWER_OUTAGE':
            state.power = 'OFF';
            state.door = 'CLOSED';
            state.coolingStatus = 'NORMAL';
            state.ambientTemperature = 28.0;
            break;

        case 'DOOR_OPEN':
            state.power = 'ON';
            state.door = 'OPEN';
            state.coolingStatus = 'NORMAL';
            state.ambientTemperature = 28.0;
            break;

        case 'COOLING_FAILURE':
            state.power = 'ON';
            state.door = 'CLOSED';
            state.coolingStatus = 'FAILED';
            state.ambientTemperature = 28.0;
            break;

        case 'HIGH_AMBIENT':
            state.power = 'ON';
            state.door = 'CLOSED';
            state.coolingStatus = 'DEGRADED';
            state.ambientTemperature = 38.0;
            break;

        case 'RECOVERY':
            state.power = 'ON';
            state.door = 'CLOSED';
            state.coolingStatus = 'NORMAL';
            state.ambientTemperature = 28.0;
            break;

        case 'RESET':
            state.internalTemperature = 4.0;
            state.power = 'ON';
            state.door = 'CLOSED';
            state.coolingStatus = 'NORMAL';
            state.ambientTemperature = 28.0;
            state.scenario = 'NORMAL';
            break;
    }

    if (ambientTemperature !== undefined) state.ambientTemperature = ambientTemperature;
    if (internalTemperature !== undefined) state.internalTemperature = internalTemperature;
    if (power) state.power = power;
    if (door) state.door = door;
    if (coolingStatus) state.coolingStatus = coolingStatus;

    try {
        telemetryService.recordScenarioEvent(deviceId, scenario, updatedBy);
    } catch (err) {
        console.error('[Telemetry API] recordScenarioEvent error:', err.message);
    }

    res.status(200).json({
        status: 'ok',
        deviceId: deviceId,
        scenario: scenario,
        state: state
    });
});

/**
 * GET /api/telemetry/scenarios/history
 * Query params: ?deviceId=ESP-001&limit=20
 */
router.get('/scenarios/history', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        const limit = parseInt(req.query.limit, 10) || 20;
        const history = telemetryService.getScenarioHistory(deviceId, limit);
        res.status(200).json(history);
    } catch (err) {
        console.error('[Telemetry API] GET /scenarios/history error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * POST /api/telemetry/whatif
 * Evaluates a device-specific What-If simulation without mutating live telemetry or active state.
 */
router.post('/whatif', (req, res) => {
    try {
        const { deviceId = 'ESP-001', scenario = 'POWER_OUTAGE', durationMinutes = 10 } = req.body || {};
        if (!VALID_SCENARIOS.includes(scenario)) {
            return res.status(400).json({ error: 'Invalid scenario' });
        }
        const projection = telemetryService.evaluateWhatIf(deviceId, scenario, durationMinutes);
        res.status(200).json(projection);
    } catch (err) {
        console.error('[Telemetry API] POST /whatif error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

// ==================== PHASE 9A: ACTION ENGINE ROUTES ====================

/**
 * GET /api/telemetry/action?deviceId=ESP-001
 * Returns the current recommended action for the device without executing it.
 */
router.get('/action', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';

        const device = fleetService.getDeviceById(deviceId);
        if (!device) {
            return res.status(404).json({ error: `Unknown device: ${deviceId}` });
        }

        const twinState = getDigitalTwinState(deviceId);
        const rec = actionService.getActionRecommendation(deviceId, twinState);
        res.status(200).json(rec);
    } catch (err) {
        console.error('[Action API] GET /action error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/telemetry/action
 * Executes a safe Digital Twin action.
 * In ASSISTED mode the action must have been pre-approved via POST /action/approve.
 * In AUTONOMOUS mode safe whitelisted actions execute immediately.
 * In MANUAL mode the operator supplies the action explicitly and it executes immediately.
 *
 * Body: { deviceId, action, source? }
 */
router.post('/action', (req, res) => {
    try {
        const { deviceId, action, source = 'OPERATOR' } = req.body || {};

        if (!deviceId || typeof deviceId !== 'string' || deviceId.trim() === '') {
            return res.status(400).json({ error: 'deviceId is required' });
        }

        const device = fleetService.getDeviceById(deviceId.trim());
        if (!device) {
            return res.status(404).json({ error: `Unknown device: ${deviceId}` });
        }

        if (!action || !actionService.VALID_ACTIONS.includes(action)) {
            return res.status(400).json({
                error: `Invalid action: ${action}. Valid actions: ${actionService.VALID_ACTIONS.join(', ')}`
            });
        }

        const controlMode = actionService.getControlMode(deviceId);

        // ASSISTED mode: require prior approval
        let pendingRecordId = null;
        if (controlMode === 'ASSISTED') {
            const pending = actionService.findPendingAction(deviceId, action);
            if (!pending) {
                return res.status(403).json({
                    error: 'ASSISTED mode requires approval before execution. Use POST /api/telemetry/action/approve first.',
                    deviceId,
                    action,
                    controlMode
                });
            }
            pendingRecordId = pending.id;
        }

        const twinState = getDigitalTwinState(deviceId);

        // Build the authorized applyScenario callback that delegates to the existing scenario handler
        function applyScenario(scenario) {
            const VALID_SCENARIOS_LOCAL = ['NORMAL', 'POWER_OUTAGE', 'DOOR_OPEN', 'COOLING_FAILURE', 'HIGH_AMBIENT', 'RECOVERY', 'RESET'];
            if (!VALID_SCENARIOS_LOCAL.includes(scenario)) {
                throw new Error(`Internal: invalid target scenario ${scenario}`);
            }

            twinState.scenario  = scenario === 'RESET' ? 'NORMAL' : scenario;
            twinState.deviceId  = deviceId;
            twinState.updatedBy = source;
            twinState.timestamp = Date.now();

            switch (scenario) {
                case 'RECOVERY':
                    twinState.power = 'ON';
                    twinState.door  = 'CLOSED';
                    twinState.coolingStatus = 'NORMAL';
                    twinState.ambientTemperature = 28.0;
                    break;
                case 'NORMAL':
                    twinState.power = 'ON';
                    twinState.door  = 'CLOSED';
                    twinState.coolingStatus = 'NORMAL';
                    twinState.ambientTemperature = 28.0;
                    break;
                case 'RESET':
                    twinState.power = 'ON';
                    twinState.door  = 'CLOSED';
                    twinState.coolingStatus = 'NORMAL';
                    twinState.ambientTemperature = 28.0;
                    twinState.internalTemperature = 4.0;
                    twinState.scenario = 'NORMAL';
                    break;
            }

            // Persist scenario event to audit log
            try {
                telemetryService.recordScenarioEvent(deviceId, scenario, source);
            } catch (e) {
                // Non-fatal
            }
        }

        // --- Phase 9B Verification Hooks ---
        // If ASSISTED or MANUAL mode executes an action, we should wrap it in a Recovery Event
        // only if it modifies state (i.e. not advisory)
        let recoveryId = null;
        let isAdvisory = false;
        
        // Wait, executeAction returns 'result', we should check if action actually triggers a physical fix
        // We do this BEFORE executing, using startRecovery safety interlocks.
        const decision = decisionService.getDecision(deviceId, { twinState });
        const isPhysicalFix = (actionService.ACTION_TO_SCENARIO[action] !== undefined);
        
        if (isPhysicalFix) {
            // Get initial temperature and velocity before the fix
            const latest = telemetryService.getLatestReading(deviceId) || { temperature: 4.0 };
            const readings = telemetryService.getReadings(deviceId, 2);
            let velocity = 0;
            if (readings && readings.length === 2) {
                const dt = (readings[0].timestamp - readings[1].timestamp) / 1000;
                if (dt > 0) velocity = (readings[0].temperature - readings[1].temperature) / dt;
            }
            
            const interlock = recoveryService.enforceSafetyInterlocks(deviceId, action, decision.decision);
            if (interlock.safe) {
                const recData = recoveryService.startRecovery(deviceId, decision.decision, action, latest.temperature, velocity);
                recoveryId = recData.recoveryId;
            } else {
                return res.status(403).json({ error: `Safety interlock rejected execution: ${interlock.reason}` });
            }
        } else {
            isAdvisory = true;
        }

        const execResult = actionService.executeAction(deviceId, action, twinState, applyScenario, source);
        
        // Mark pending record as executed
        // Find most recent action ID if needed, here we just mark recovery as executed.
        if (recoveryId && execResult.executed && !isAdvisory) {
            recoveryService.markActionExecuted(deviceId, null, twinState);
        } else if (recoveryId && !execResult.executed) {
            // Failed idempotency or execution
            recoveryService.cancelRecovery(deviceId, recoveryId);
        }
        
        // Mark pending record as executed
        if (pendingRecordId && execResult.executed) {
            actionService.updateActionRecord(pendingRecordId, { approved: true, executed: true, result: execResult.result });
        }

        res.status(200).json(execResult);

    } catch (err) {
        console.error('[Action API] POST /action error:', err.message);
        if (err.message.startsWith('Invalid action')) {
            return res.status(400).json({ error: err.message });
        }
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/telemetry/action/approve
 * Records operator approval for a recommended action in ASSISTED mode.
 * Approval alone does NOT execute — the frontend must then POST /action to execute.
 *
 * Body: { deviceId, action, source? }
 */
router.post('/action/approve', (req, res) => {
    try {
        const { deviceId, action, source = 'OPERATOR' } = req.body || {};

        if (!deviceId || typeof deviceId !== 'string' || deviceId.trim() === '') {
            return res.status(400).json({ error: 'deviceId is required' });
        }

        const device = fleetService.getDeviceById(deviceId.trim());
        if (!device) {
            return res.status(404).json({ error: `Unknown device: ${deviceId}` });
        }

        if (!action || !actionService.VALID_ACTIONS.includes(action)) {
            return res.status(400).json({
                error: `Invalid action: ${action}. Valid actions: ${actionService.VALID_ACTIONS.join(', ')}`
            });
        }

        const twinState = getDigitalTwinState(deviceId);
        const decision  = decisionService.getDecision(deviceId, { twinState });

        // Create a pending-approval record in the audit log
        const id = actionService.recordAction({
            deviceId,
            action,
            reason:        `Operator approved action ${action} for ${deviceId}.`,
            risk:          decision.overallRisk,
            decisionLevel: decision.decision,
            controlMode:   actionService.getControlMode(deviceId),
            source,
            approved:  true,  // was false! Fix: this is the APPROVAL endpoint, so it is approved.
            executed:  false,
            result:    'PENDING_EXECUTION'
        });

        res.status(200).json({
            status:    'approved',
            deviceId,
            action,
            recordId:  id,
            message:   `Action ${action} approved. Now POST /api/telemetry/action to execute.`
        });

    } catch (err) {
        console.error('[Action API] POST /action/approve error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/telemetry/actions?deviceId=ESP-001&limit=20
 * Returns recent action history from the SQLite audit log.
 */
router.get('/actions', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        const limit    = parseInt(req.query.limit, 10) || 20;
        const history  = actionService.getActionHistory(deviceId, limit);
        res.status(200).json(history);
    } catch (err) {
        console.error('[Action API] GET /actions error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/telemetry/fleet/actions
 * Returns action recommendations for every registered fleet device.
 */
router.get('/fleet/actions', (req, res) => {
    try {
        const recommendations = actionService.getFleetActionRecommendations(activeDigitalTwinStates);
        res.status(200).json(recommendations);
    } catch (err) {
        console.error('[Action API] GET /fleet/actions error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/telemetry/action/control-mode
 * Sets the control mode for a specific device.
 * Body: { deviceId, controlMode }
 */
router.post('/action/control-mode', (req, res) => {
    try {
        const { deviceId, controlMode } = req.body || {};
        if (!deviceId) return res.status(400).json({ error: 'deviceId is required' });

        const device = fleetService.getDeviceById(deviceId);
        if (!device) return res.status(404).json({ error: `Unknown device: ${deviceId}` });

        const newMode = actionService.setControlMode(deviceId, controlMode);
        res.status(200).json({ deviceId, controlMode: newMode });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// ==================== PHASE 9B: RECOVERY ENGINE ROUTES ====================

/**
 * GET /api/telemetry/recovery/status?deviceId=ESP-001
 * Returns current active recovery status or null.
 */
router.get('/recovery/status', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        let rec = recoveryService.getActiveRecovery(deviceId);
        if (!rec) {
            // Check for most recent completed if no active exists
            rec = recoveryService.getRecoveryByStatus(deviceId);
        }
        res.status(200).json(rec || null);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/telemetry/recovery/history?deviceId=ESP-001
 * Returns historical recovery workflows.
 */
router.get('/recovery/history', (req, res) => {
    try {
        const deviceId = req.query.deviceId || 'ESP-001';
        const limit    = parseInt(req.query.limit, 10) || 20;
        const history  = recoveryService.getRecoveryHistory(deviceId, limit);
        res.status(200).json(history);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/telemetry/recovery/start
 * Manual override to force-start a recovery.
 */
router.post('/recovery/start', (req, res) => {
    try {
        const { deviceId, action } = req.body || {};
        if (!deviceId || !action) return res.status(400).json({ error: 'deviceId and action are required' });
        
        const latest = telemetryService.getLatestReading(deviceId) || { temperature: 4.0 };
        const rec = recoveryService.startRecovery(deviceId, 'MANUAL_OVERRIDE', action, latest.temperature, 0);
        res.status(200).json(rec);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

/**
 * POST /api/telemetry/recovery/cancel
 */
router.post('/recovery/cancel', (req, res) => {
    try {
        const { deviceId, recoveryId } = req.body || {};
        if (!deviceId || !recoveryId) return res.status(400).json({ error: 'deviceId and recoveryId are required' });
        
        const cancelled = recoveryService.cancelRecovery(deviceId, recoveryId);
        res.status(200).json(cancelled);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

module.exports = router;
