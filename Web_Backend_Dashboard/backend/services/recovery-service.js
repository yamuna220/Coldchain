// ==================== RECOVERY SERVICE ====================
// ColdChain AUC — Closed-Loop Autonomous Safety & Recovery Engine (Phase 9B)
//
// Governs a deterministic state machine for recovery correlation and verification.
// Observes post-action telemetry to verify whether the attempted fix succeeded.

'use strict';

const db = require('../database/database');
const crypto = require('crypto');

// ==================== CONFIGURATION ====================
const VERIFICATION_DELAY_SEC = parseInt(process.env.ACTION_VERIFICATION_DELAY_SECONDS, 10) || 2;
const VERIFICATION_WINDOW_SEC = parseInt(process.env.RECOVERY_VERIFICATION_WINDOW_SECONDS, 10) || 10;
const MAX_RETRIES = parseInt(process.env.MAX_ACTION_RETRIES, 10) || 2;
const COOLDOWN_SEC = parseInt(process.env.ACTION_COOLDOWN_SECONDS, 10) || 5;

// Memory cache of active recoveries per deviceId to avoid constant DB polling
const activeRecoveries = new Map();
// Last action execution timestamp per device for cooldown enforcement
const lastActionTimes = new Map();

/**
 * Persists a recovery event to the database.
 */
function recordRecoveryEvent(data) {
    const stmt = db.prepare(`
        INSERT INTO recovery_events (
            recoveryId, deviceId, actionId, anomalyType, action, attempt,
            state, status, outcome, reason, previousTemperature, currentTemperature,
            previousVelocity, currentVelocity, startedAt, executedAt,
            verificationStartedAt, verificationCompletedAt
        ) VALUES (
            @recoveryId, @deviceId, @actionId, @anomalyType, @action, @attempt,
            @state, @status, @outcome, @reason, @previousTemperature, @currentTemperature,
            @previousVelocity, @currentVelocity, @startedAt, @executedAt,
            @verificationStartedAt, @verificationCompletedAt
        )
    `);
    const id = stmt.run(data).lastInsertRowid;
    return id;
}

/**
 * Updates an existing recovery event.
 */
function updateRecoveryEvent(data) {
    const stmt = db.prepare(`
        UPDATE recovery_events SET
            state = @state,
            status = @status,
            outcome = @outcome,
            reason = @reason,
            attempt = @attempt,
            actionId = @actionId,
            currentTemperature = @currentTemperature,
            currentVelocity = @currentVelocity,
            executedAt = @executedAt,
            verificationStartedAt = @verificationStartedAt,
            verificationCompletedAt = @verificationCompletedAt
        WHERE recoveryId = @recoveryId
    `);
    stmt.run(data);
}

/**
 * Hydrates active recoveries from DB on startup.
 */
function hydrateActiveRecoveries() {
    const stmt = db.prepare(`
        SELECT * FROM recovery_events 
        WHERE status IN ('PENDING', 'EXECUTING', 'OBSERVING', 'RETRYING')
    `);
    const pending = stmt.all();
    for (const rec of pending) {
        activeRecoveries.set(rec.deviceId, rec);
    }
}
hydrateActiveRecoveries();

// ==================== CORE API ====================

function getActiveRecovery(deviceId) {
    return activeRecoveries.get(deviceId) || null;
}

function getRecoveryHistory(deviceId, limit = 20) {
    const stmt = db.prepare(`
        SELECT * FROM recovery_events
        WHERE deviceId = ?
        ORDER BY created_at DESC
        LIMIT ?
    `);
    return stmt.all(deviceId, limit);
}

function getRecoveryByStatus(deviceId) {
    const stmt = db.prepare(`
        SELECT * FROM recovery_events
        WHERE deviceId = ?
        ORDER BY created_at DESC
        LIMIT 1
    `);
    return stmt.get(deviceId) || null;
}

function enforceSafetyInterlocks(deviceId, action, anomalyType) {
    if (!deviceId) return { safe: false, reason: 'deviceId is missing' };
    
    // Check if recovery is already active
    const active = getActiveRecovery(deviceId);
    if (active) {
        if (active.action === action) {
            return { safe: false, reason: `Recovery loop protection: Action ${action} already in progress for ${deviceId}.` };
        }
    }

    // Check cooldown
    const lastTime = lastActionTimes.get(deviceId) || 0;
    const now = Date.now();
    if (now - lastTime < COOLDOWN_SEC * 1000) {
        return { safe: false, reason: `Safety Interlock: Action inside cooldown window (${COOLDOWN_SEC}s).` };
    }

    return { safe: true, reason: 'Safe to execute.' };
}

function startRecovery(deviceId, anomalyType, action, initialTemp, initialVelocity) {
    const interlock = enforceSafetyInterlocks(deviceId, action, anomalyType);
    if (!interlock.safe) {
        throw new Error(interlock.reason);
    }

    const recoveryId = `REC-${deviceId}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    
    const rec = {
        recoveryId,
        deviceId,
        actionId: null,
        anomalyType,
        action,
        attempt: 1,
        state: 'ACTION_PENDING',
        status: 'PENDING',
        outcome: null,
        reason: 'Recovery initiated. Waiting for action execution.',
        previousTemperature: initialTemp,
        currentTemperature: initialTemp,
        previousVelocity: initialVelocity,
        currentVelocity: initialVelocity,
        startedAt: Date.now(),
        executedAt: null,
        verificationStartedAt: null,
        verificationCompletedAt: null
    };

    activeRecoveries.set(deviceId, rec);
    recordRecoveryEvent(rec);
    return rec;
}

function markActionExecuted(deviceId, actionId, twinState) {
    const rec = activeRecoveries.get(deviceId);
    if (!rec) return;

    lastActionTimes.set(deviceId, Date.now());

    rec.actionId = actionId;
    rec.state = 'OBSERVING';
    rec.status = 'OBSERVING';
    rec.executedAt = Date.now();
    rec.verificationStartedAt = Date.now();
    rec.reason = `Action executed (Attempt ${rec.attempt}). Observing telemetry verification window.`;

    updateRecoveryEvent(rec);
}

function cancelRecovery(deviceId, recoveryId) {
    const rec = activeRecoveries.get(deviceId);
    if (!rec || rec.recoveryId !== recoveryId) {
        throw new Error('Recovery not active or ID mismatch.');
    }

    rec.state = 'IDLE';
    rec.status = 'CANCELLED';
    rec.outcome = 'CANCELLED';
    rec.reason = 'Recovery cancelled by operator override.';
    
    updateRecoveryEvent(rec);
    activeRecoveries.delete(deviceId);
    return rec;
}

function completeRecovery(rec, outcome, reason, currentTemp, currentVelocity) {
    rec.state = outcome === 'RECOVERED' ? 'VERIFIED' : 'IDLE';
    rec.status = outcome === 'RECOVERED' ? 'VERIFIED' : (outcome === 'ESCALATED' ? 'ESCALATED' : 'FAILED');
    rec.outcome = outcome;
    rec.reason = reason;
    rec.currentTemperature = currentTemp;
    rec.currentVelocity = currentVelocity;
    rec.verificationCompletedAt = Date.now();

    updateRecoveryEvent(rec);
    activeRecoveries.delete(rec.deviceId);
}

function escalateRecovery(rec, reason, currentTemp, currentVelocity) {
    completeRecovery(rec, 'ESCALATED', reason, currentTemp, currentVelocity);
}

function retryRecovery(rec, currentTemp, currentVelocity) {
    if (rec.attempt >= MAX_RETRIES) {
        escalateRecovery(rec, `Recovery verification failed after ${rec.attempt} attempts. Escalating.`, currentTemp, currentVelocity);
        return;
    }

    rec.attempt += 1;
    rec.state = 'ACTION_PENDING';
    rec.status = 'RETRYING';
    rec.reason = `Attempt ${rec.attempt - 1} failed verification. Retrying action.`;
    rec.executedAt = null;
    rec.verificationStartedAt = null;
    rec.currentTemperature = currentTemp;
    rec.currentVelocity = currentVelocity;

    updateRecoveryEvent(rec);
}

/**
 * Called on every telemetry tick to observe the active recovery state.
 * Implements deterministic recovery verification based on physical state and thermal velocity.
 */
function observeRecovery(deviceId, telemetry, twinState) {
    const rec = activeRecoveries.get(deviceId);
    if (!rec || rec.status !== 'OBSERVING') return;

    const now = Date.now();
    
    // Safety delay before analyzing trends to allow physical systems to respond
    if (now - rec.verificationStartedAt < VERIFICATION_DELAY_SEC * 1000) {
        return;
    }

    // Calculate elapsed time in verification window
    const elapsed = now - rec.verificationStartedAt;
    const isWindowComplete = elapsed >= (VERIFICATION_WINDOW_SEC * 1000);

    const temp = telemetry.temperature;
    const velocity = (typeof telemetry.velocity === 'number') ? telemetry.velocity : 0;
    
    rec.currentTemperature = temp;
    rec.currentVelocity = velocity;

    // Verify conditions based on the action targeted
    let isSuccess = false;
    let failReason = '';

    if (rec.action === 'RESTORE_COOLING' || rec.action === 'START_RECOVERY') {
        const physicalCoolingRestored = (twinState.power === 'ON' && twinState.coolingStatus === 'NORMAL');
        const trendGood = (velocity <= 0.05); // Cooling trend or stabilizing
        
        if (physicalCoolingRestored && trendGood) {
            isSuccess = true;
        } else {
            failReason = !physicalCoolingRestored 
                ? 'Physical cooling state was not restored.' 
                : `Thermal trend ${velocity.toFixed(3)}°C/s did not reverse properly.`;
        }
    } else if (rec.action === 'CLOSE_DOOR') {
        const physicalDoorClosed = (twinState.door === 'CLOSED');
        const trendGood = (velocity <= 0.08); // Tolerantly stabilizing
        
        if (physicalDoorClosed && trendGood) {
            isSuccess = true;
        } else {
            failReason = !physicalDoorClosed 
                ? 'Physical door state remained Open.' 
                : `Thermal trend ${velocity.toFixed(3)}°C/s did not stabilize.`;
        }
    } else {
        // Fallback for advisory acts which shouldn't be under active closed-loop observing anyway
        isSuccess = true;
    }

    if (isSuccess) {
        const reason = `Recovery verified. Action succeeded. Temp: ${rec.previousTemperature.toFixed(2)} → ${temp.toFixed(2)}°C. Trend: ${rec.previousVelocity.toFixed(3)} → ${velocity.toFixed(3)}°C/s.`;
        completeRecovery(rec, 'RECOVERED', reason, temp, velocity);
    } else if (isWindowComplete) {
        // Verification window elapsed and success criteria not met -> FAIL & RETRY
        retryRecovery(rec, temp, velocity);
    } else {
        // Still observing, just update state temporarily in memory
    }
}

module.exports = {
    VERIFICATION_DELAY_SEC,
    VERIFICATION_WINDOW_SEC,
    MAX_RETRIES,
    COOLDOWN_SEC,
    
    getActiveRecovery,
    getRecoveryHistory,
    getRecoveryByStatus,
    enforceSafetyInterlocks,
    
    startRecovery,
    markActionExecuted,
    cancelRecovery,
    observeRecovery,
    completeRecovery,
    escalateRecovery,
    retryRecovery
};
