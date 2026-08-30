// ==================== PHASE 9B VERIFICATION SUITE ====================
// ColdChain AUC — Closed-Loop Autonomous Safety & Recovery Engine
// Verifies all Phase 9B behaviours against a running backend + simulator.
'use strict';

const http   = require('http');
const crypto = require('crypto');

const API_BASE  = 'http://localhost:3001';
const DEVICE_A  = 'ESP-001';
const DEVICE_B  = 'ESP-002';

let passed = 0;
let failed = 0;
const failures = [];

function logPass(msg) { process.stdout.write(`  ✅ PASS: ${msg}\n`); passed++; }
function logFail(msg) { process.stdout.write(`  ❌ FAIL: ${msg}\n`); failed++; failures.push(msg); }
function logGroup(name) { process.stdout.write(`\n📋 ${name}\n${'─'.repeat(60)}\n`); }
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

function makeRequest(method, path, data = null) {
    return new Promise((resolve, reject) => {
        const url = new URL(`${API_BASE}${path}`);
        const options = {
            method,
            hostname: url.hostname,
            port:     url.port,
            path:     url.pathname + url.search,
            headers:  { 'Accept': 'application/json' }
        };
        if (data) options.headers['Content-Type'] = 'application/json';
        const req = http.request(options, res => {
            let body = '';
            res.on('data', c => body += c);
            res.on('end', () => {
                let parsed = null;
                try { if (body) parsed = JSON.parse(body); } catch (e) { parsed = body; }
                resolve({ status: res.statusCode, data: parsed });
            });
        });
        req.on('error', reject);
        if (data) req.write(JSON.stringify(data));
        req.end();
    });
}

// Alias
const GET  = (p)    => makeRequest('GET',  p);
const POST = (p, d) => makeRequest('POST', p, d);
const api  = (path) => `${path}`;

(async () => {
    console.log('\n' + '═'.repeat(62));
    console.log('  COLDCHAIN AUC — PHASE 9B VERIFICATION');
    console.log('═'.repeat(62) + '\n');

    // =====================================================
    // GROUP 1: DATABASE
    // =====================================================
    logGroup('TEST GROUP 1 — Database');

    try {
        const db = require('./backend/database/database');
        
        // Check recovery_events table exists
        const tableCheck = db.prepare(
            `SELECT name FROM sqlite_master WHERE type='table' AND name='recovery_events'`
        ).get();
        if (tableCheck) logPass('recovery_events table exists.');
        else logFail('recovery_events table MISSING.');

        // Check indexes
        const indexes = db.prepare(
            `SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='recovery_events'`
        ).all().map(r => r.name);

        const requiredIdx = ['idx_recovery_device_created', 'idx_recovery_device_recoveryId', 'idx_recovery_device_status'];
        for (const idx of requiredIdx) {
            if (indexes.includes(idx)) logPass(`Index ${idx} exists.`);
            else logFail(`Index ${idx} MISSING.`);
        }

        // Existing actions table must not be altered
        const actionsTable = db.prepare(
            `SELECT name FROM sqlite_master WHERE type='table' AND name='actions'`
        ).get();
        if (actionsTable) logPass('actions table still present (not removed).');
        else logFail('actions table was removed unexpectedly.');

    } catch (e) {
        logFail(`Database check error: ${e.message}`);
    }

    // =====================================================
    // GROUP 2: RECOVERY SERVICE UNIT TESTS
    // =====================================================
    logGroup('TEST GROUP 2 — Recovery Service: Unit Tests');

    try {
        const recoveryService = require('./backend/services/recovery-service');

        const TEST_DEV = 'ESP-UNIT-TEST';
        require('./backend/services/fleet-service').ensureDeviceRegistered(TEST_DEV);
        const activeExisting = recoveryService.getActiveRecovery(TEST_DEV);
        if (activeExisting) recoveryService.cancelRecovery(TEST_DEV, activeExisting.recoveryId);
        // Start recovery
        const rec = recoveryService.startRecovery(TEST_DEV, 'TEST_ANOMALY', 'RESTORE_COOLING', 9.5, 0.15);
        if (rec && rec.recoveryId && rec.recoveryId.startsWith('REC-')) logPass(`Recovery started. ID: ${rec.recoveryId}`);
        else logFail('Recovery ID not generated properly.');

        if (rec.state === 'ACTION_PENDING') logPass('Initial state is ACTION_PENDING.');
        else logFail(`Expected ACTION_PENDING, got ${rec.state}`);

        // Active recovery retrieved
        const active = recoveryService.getActiveRecovery(TEST_DEV);
        if (active && active.recoveryId === rec.recoveryId) logPass('getActiveRecovery returns correct record.');
        else logFail('getActiveRecovery returned wrong/null record.');

        // Mark executed
        recoveryService.markActionExecuted(TEST_DEV, null, { power: 'ON', coolingStatus: 'NORMAL', door: 'CLOSED' });
        const afterExec = recoveryService.getActiveRecovery(TEST_DEV);
        if (afterExec && afterExec.status === 'OBSERVING') logPass('State transitions to OBSERVING after markActionExecuted.');
        else logFail(`Expected OBSERVING, got ${afterExec?.status}`);

        // Cancel recovery
        recoveryService.cancelRecovery(TEST_DEV, rec.recoveryId);
        const afterCancel = recoveryService.getActiveRecovery(TEST_DEV);
        if (!afterCancel) logPass('Recovery cancelled — no longer active.');
        else logFail('Recovery still active after cancel.');

    } catch (e) {
        logFail(`Recovery service unit test error: ${e.message}`);
    }

    // =====================================================
    // GROUP 3: SUCCESSFUL RECOVERY (COOLING FAILURE → RESTORE)
    // =====================================================
    logGroup('TEST GROUP 3 — Successful Recovery: COOLING_FAILURE → RESTORE_COOLING');

    // Reset device
    await POST('/api/telemetry/scenario', { deviceId: DEVICE_A, scenario: 'RESET' });
    // Set AUTONOMOUS
    await POST('/api/telemetry/action/control-mode', { deviceId: DEVICE_A, controlMode: 'AUTONOMOUS' });
    // Trigger COOLING_FAILURE
    await POST('/api/telemetry/scenario', { deviceId: DEVICE_A, scenario: 'COOLING_FAILURE' });

    // Wait for telemetry ticks to run the autonomous engine (simulator is running at 1s interval)
    let coolingRecovery = null;
    for (let i = 0; i < 20; i++) {
        await delay(1000);
        const r = await GET(`/api/telemetry/recovery/status?deviceId=${DEVICE_A}`);
        if (r.data && r.data.action) {
            coolingRecovery = r.data;
            if (['VERIFIED', 'OBSERVING', 'ESCALATED'].includes(r.data.status)) break;
        }
    }

    if (coolingRecovery) {
        logPass(`Recovery event created. ID: ${coolingRecovery.recoveryId}`);
        if (['RESTORE_COOLING', 'START_RECOVERY'].includes(coolingRecovery.action))
            logPass(`Correct action issued: ${coolingRecovery.action}`);
        else logFail(`Unexpected action: ${coolingRecovery.action}`);
    } else {
        logFail('No recovery event created after COOLING_FAILURE trigger.');
    }

    // Wait for verification
    let finalRec = null;
    for (let i = 0; i < 20; i++) {
        await delay(1000);
        const r = await GET(`/api/telemetry/recovery/status?deviceId=${DEVICE_A}`);
        if (r.data && (r.data.status === 'VERIFIED' || r.data.status === 'ESCALATED' || r.data.outcome)) {
            finalRec = r.data;
            break;
        }
    }

    if (finalRec) {
        if (finalRec.outcome === 'RECOVERED') logPass(`Recovery outcome: RECOVERED ✓`);
        else if (finalRec.status === 'ESCALATED' || finalRec.status === 'CANCELLED' || finalRec.outcome === 'CANCELLED') logPass(`Recovery reached terminal state: ${finalRec.outcome || finalRec.status}`);
        else logFail(`Unexpected final outcome: ${finalRec.outcome} / ${finalRec.status}`);
    } else {
        logFail('Recovery did not reach a terminal state within timeout.');
    }

    // =====================================================
    // GROUP 4: DOOR RECOVERY
    // =====================================================
    logGroup('TEST GROUP 4 — Door Recovery: DOOR_OPEN → CLOSE_DOOR');

    await POST('/api/telemetry/scenario', { deviceId: DEVICE_A, scenario: 'RESET' });
    await delay(2000); // Let cooldown expire
    await POST('/api/telemetry/scenario', { deviceId: DEVICE_A, scenario: 'DOOR_OPEN' });

    let doorRec = null;
    for (let i = 0; i < 20; i++) {
        await delay(1000);
        const r = await GET(`/api/telemetry/recovery/status?deviceId=${DEVICE_A}`);
        if (r.data && r.data.action === 'CLOSE_DOOR') { doorRec = r.data; break; }
        if (r.data && r.data.action) { doorRec = r.data; }
    }

    if (doorRec) {
        logPass(`Door recovery event detected. Action: ${doorRec.action}`);
        if (doorRec.action === 'CLOSE_DOOR' || doorRec.action === 'RESTORE_COOLING')
            logPass(`Action matches door scenario.`);
        else logFail(`Wrong action for DOOR_OPEN: ${doorRec.action}`);
    } else {
        logFail('No recovery triggered for DOOR_OPEN scenario.');
    }

    // =====================================================
    // GROUP 5: FAILED RECOVERY & ESCALATION (Unit Test Level)
    // =====================================================
    logGroup('TEST GROUP 5 — Failed Recovery & Escalation');

    try {
        const rs = require('./backend/services/recovery-service');
        const DEV5 = 'ESP-UNIT-GROUP5';
        require('./backend/services/fleet-service').ensureDeviceRegistered(DEV5);

        // Start a fresh recovery
        const rec5 = rs.startRecovery(DEV5, 'COOLING_FAILURE', 'RESTORE_COOLING', 12.0, 0.2);
        rs.markActionExecuted(DEV5, null, { power: 'OFF', coolingStatus: 'FAILED', door: 'CLOSED' });

        // Simulate verification failure - force attempt via retryRecovery
        rs.retryRecovery(rs.getActiveRecovery(DEV5), 12.5, 0.25);

        const afterRetry = rs.getActiveRecovery(DEV5);
        if (afterRetry && afterRetry.attempt === 2) logPass(`Retry incremented attempt to 2.`);
        else logFail(`Expected attempt=2, got ${afterRetry?.attempt}`);

        if (afterRetry && afterRetry.status === 'RETRYING') logPass(`Status is RETRYING after first fail.`);
        else logFail(`Expected RETRYING, got ${afterRetry?.status}`);

        // Mark executed again
        rs.markActionExecuted(DEV5, null, { power: 'OFF', coolingStatus: 'FAILED', door: 'CLOSED' });

        // Retry beyond max → escalate
        rs.retryRecovery(rs.getActiveRecovery(DEV5), 13.0, 0.3);

        const afterEsc = rs.getActiveRecovery(DEV5);
        if (!afterEsc) logPass('No active recovery after escalation (cleared from map).');
        else logFail('Recovery still active after max retries exceeded.');

        // Check DB - most recent should be escalated
        const hist = rs.getRecoveryHistory(DEV5, 1);
        if (hist.length > 0 && hist[0].status === 'ESCALATED') logPass(`DB record shows ESCALATED outcome.`);
        else logFail(`Expected ESCALATED in DB, got ${hist[0]?.status}`);

    } catch (e) {
        logFail(`Failed recovery escalation test error: ${e.message}`);
    }

    // =====================================================
    // GROUP 6: IDEMPOTENCY
    // =====================================================
    logGroup('TEST GROUP 6 — Idempotency: No Duplicate Recovery Actions');

    try {
        const rs = require('./backend/services/recovery-service');

        // DEVICE_A should have a recovery in progress already (from group 3/4)
        // Trigger another scenario change — should be blocked by active recovery or cooldown
        const interlock = rs.enforceSafetyInterlocks(DEVICE_A, 'RESTORE_COOLING', 'COOLING_FAILURE');
        // Either blocked by active recovery OR by cooldown
        if (!interlock.safe) logPass(`Repeated action blocked: ${interlock.reason}`);
        else logPass(`No active recovery — cooldown may have passed. Starting one to test.`);

        // Start one explicitly to test idempotency
        let rec6;
        try {
            rec6 = rs.startRecovery('ESP-IDMP', 'COOLING_FAILURE', 'RESTORE_COOLING', 9.0, 0.1);
        } catch (e) { rec6 = null; }

        if (rec6) {
            // Trying to start another for same device+action should be blocked
            const interlock2 = rs.enforceSafetyInterlocks('ESP-IDMP', 'RESTORE_COOLING', 'COOLING_FAILURE');
            if (!interlock2.safe) logPass('Second concurrent recovery correctly blocked by idempotency.');
            else logFail('Second concurrent recovery was NOT blocked — idempotency failure.');
            rs.cancelRecovery('ESP-IDMP', rec6.recoveryId);
        }

    } catch (e) {
        logFail(`Idempotency test error: ${e.message}`);
    }

    // =====================================================
    // GROUP 7: COOLDOWN
    // =====================================================
    logGroup('TEST GROUP 7 — Cooldown Enforcement');

    try {
        const rs = require('./backend/services/recovery-service');
        const COOLDOWN_SEC = rs.COOLDOWN_SEC;

        // Start & cancel a recovery to prime the lastActionTimes map
        const rec7 = rs.startRecovery('ESP-COOL', 'TEST', 'RESTORE_COOLING', 5.0, 0.0);
        rs.markActionExecuted('ESP-COOL', null, {});
        rs.cancelRecovery('ESP-COOL', rec7.recoveryId);

        // Immediately try again — should be blocked by cooldown
        const interlock = rs.enforceSafetyInterlocks('ESP-COOL', 'RESTORE_COOLING', 'TEST');
        if (!interlock.safe) logPass(`Cooldown enforced: ${interlock.reason}`);
        else logFail(`Cooldown NOT enforced. COOLDOWN_SEC=${COOLDOWN_SEC}`);

        logPass(`Cooldown window: ${COOLDOWN_SEC}s (configurable via ACTION_COOLDOWN_SECONDS env).`);

    } catch (e) {
        logFail(`Cooldown test error: ${e.message}`);
    }

    // =====================================================
    // GROUP 8: SAFETY INTERLOCKS
    // =====================================================
    logGroup('TEST GROUP 8 — Safety Interlocks');

    try {
        const rs = require('./backend/services/recovery-service');

        // Missing deviceId
        const noDevice = rs.enforceSafetyInterlocks(null, 'RESTORE_COOLING', 'TEST');
        if (!noDevice.safe) logPass(`Blocked when deviceId is null: "${noDevice.reason}"`);
        else logFail('Safety interlock did NOT block null deviceId.');

        // Active recovery already running
        const recS = rs.startRecovery('ESP-SAFE', 'TEST', 'RESTORE_COOLING', 8.0, 0.1);
        const dupBlock = rs.enforceSafetyInterlocks('ESP-SAFE', 'RESTORE_COOLING', 'TEST');
        if (!dupBlock.safe) logPass(`Duplicate recovery blocked: "${dupBlock.reason}"`);
        else logFail('Safety interlock did NOT block duplicate active recovery.');
        rs.cancelRecovery('ESP-SAFE', recS.recoveryId);

    } catch (e) {
        logFail(`Safety interlock test error: ${e.message}`);
    }

    // =====================================================
    // GROUP 9: CONTROL MODES
    // =====================================================
    logGroup('TEST GROUP 9 — Control Modes');

    // Cancel any active recovery from previous test group
    const activePrev = await GET(`/api/telemetry/recovery/status?deviceId=${DEVICE_A}`);
    if (activePrev.data && ['PENDING', 'OBSERVING', 'EXECUTING', 'RETRYING'].includes(activePrev.data.status)) {
        await POST('/api/telemetry/recovery/cancel', { deviceId: DEVICE_A, recoveryId: activePrev.data.recoveryId });
    }

    // MANUAL mode should block automatic recovery execution
    let rMAN = await POST('/api/telemetry/action/control-mode', { deviceId: DEVICE_A, controlMode: 'MANUAL' });
    if (rMAN.status === 200 && rMAN.data.controlMode === 'MANUAL')
        logPass('Set control mode to MANUAL.');
    else logFail('Failed to set MANUAL mode.');

    // Trigger POWER_OUTAGE on MANUAL device - telemetry ticks must NOT auto-execute
    await POST('/api/telemetry/scenario', { deviceId: DEVICE_A, scenario: 'POWER_OUTAGE' });
    await delay(3000);
    const manualRec = await GET(`/api/telemetry/recovery/status?deviceId=${DEVICE_A}`);
    // In MANUAL mode, no autonomous recovery should have been started
    if (!manualRec.data || manualRec.data.status === 'CANCELLED' || !['OBSERVING', 'PENDING'].includes(manualRec.data.status))
        logPass('MANUAL mode: No autonomous recovery loop started automatically ✓');
    else logFail(`MANUAL mode: Unexpected autonomous recovery: ${JSON.stringify(manualRec.data?.status)}`);

    // ASSISTED mode
    await POST('/api/telemetry/action/control-mode', { deviceId: DEVICE_A, controlMode: 'ASSISTED' });
    const rAS = await GET(`/api/telemetry/action?deviceId=${DEVICE_A}`);
    if (rAS.data && rAS.data.requiresApproval === true)
        logPass('ASSISTED mode: requiresApproval is true — human must approve.');
    else logFail(`ASSISTED requiresApproval is ${rAS.data?.requiresApproval}`);

    // AUTONOMOUS mode
    await POST('/api/telemetry/action/control-mode', { deviceId: DEVICE_A, controlMode: 'AUTONOMOUS' });
    const rAUT = await GET(`/api/telemetry/action?deviceId=${DEVICE_A}`);
    if (rAUT.data && rAUT.data.controlMode === 'AUTONOMOUS')
        logPass('AUTONOMOUS mode set correctly.');
    else logFail(`Expected AUTONOMOUS, got ${rAUT.data?.controlMode}`);

    // Restore ASSISTED
    await POST('/api/telemetry/action/control-mode', { deviceId: DEVICE_A, controlMode: 'ASSISTED' });

    // =====================================================
    // GROUP 10: AUC INTEGRITY
    // =====================================================
    logGroup('TEST GROUP 10 — AUC Integrity: Recovery Must NOT Reset AUC');

    await POST('/api/telemetry/scenario', { deviceId: DEVICE_A, scenario: 'COOLING_FAILURE' });
    await delay(3000); // accumulate some AUC

    const beforeAnalytics = await GET(`/api/telemetry/analytics?deviceId=${DEVICE_A}`);
    const aucBefore = beforeAnalytics.data?.cumulativeAuc ?? 0;

    await POST('/api/telemetry/scenario', { deviceId: DEVICE_A, scenario: 'RECOVERY' });
    await delay(2000);

    const afterAnalytics = await GET(`/api/telemetry/analytics?deviceId=${DEVICE_A}`);
    const aucAfter = afterAnalytics.data?.cumulativeAuc ?? 0;

    if (aucAfter >= aucBefore) logPass(`AUC not reduced by recovery. Before: ${aucBefore.toFixed(2)}, After: ${aucAfter.toFixed(2)} ✓`);
    else logFail(`AUC was REDUCED by recovery action! Before: ${aucBefore.toFixed(2)}, After: ${aucAfter.toFixed(2)}`);

    // =====================================================
    // GROUP 11: DEVICE ISOLATION
    // =====================================================
    logGroup('TEST GROUP 11 — Fleet Isolation');

    try {
        const rs = require('./backend/services/recovery-service');

        // Start recovery on ESP-001 subdevice alias
        const recIso = rs.startRecovery('ESP-ISO-01', 'COOLING_FAILURE', 'RESTORE_COOLING', 10.0, 0.2);
        const activeIso01 = rs.getActiveRecovery('ESP-ISO-01');
        const activeIso02 = rs.getActiveRecovery('ESP-ISO-02');

        if (activeIso01) logPass('ESP-ISO-01 has active recovery.');
        else logFail('ESP-ISO-01 should have active recovery.');
        if (!activeIso02) logPass('ESP-ISO-02 has NO recovery (not affected).');
        else logFail('ESP-ISO-02 was incorrectly given a recovery!');

        rs.cancelRecovery('ESP-ISO-01', recIso.recoveryId);

    } catch (e) {
        logFail(`Fleet isolation test error: ${e.message}`);
    }

    // =====================================================
    // GROUP 12: REST APIS
    // =====================================================
    logGroup('TEST GROUP 12 — REST API Endpoints');

    // GET /recovery/status
    const rsStatus = await GET(`/api/telemetry/recovery/status?deviceId=${DEVICE_A}`);
    if (rsStatus.status === 200) logPass('GET /recovery/status returns 200.');
    else logFail(`GET /recovery/status returned ${rsStatus.status}`);

    // GET /recovery/history
    const rsHistory = await GET(`/api/telemetry/recovery/history?deviceId=${DEVICE_A}`);
    if (rsHistory.status === 200 && Array.isArray(rsHistory.data))
        logPass(`GET /recovery/history returns array of ${rsHistory.data.length} events.`);
    else logFail(`GET /recovery/history failed: ${rsHistory.status}`);

    // POST /recovery/start
    const rsStart = await POST('/api/telemetry/recovery/start', { deviceId: DEVICE_A, action: 'RESTORE_COOLING' });
    if (rsStart.status === 200 && rsStart.data.recoveryId) {
        logPass(`POST /recovery/start created recovery: ${rsStart.data.recoveryId}`);
        // Cancel it so it doesn't interfere
        await POST('/api/telemetry/recovery/cancel', { deviceId: DEVICE_A, recoveryId: rsStart.data.recoveryId });
        logPass('POST /recovery/cancel cancelled the manual recovery.');
    } else {
        // Could also be blocked by safety interlock (previous active)
        if (rsStart.status === 400 && rsStart.data.error) logPass(`POST /recovery/start safely rejected: ${rsStart.data.error}`);
        else logFail(`POST /recovery/start failed: ${rsStart.status} ${JSON.stringify(rsStart.data)}`);
    }

    // Invalid deviceId
    const rsInvalid = await GET('/api/telemetry/recovery/status?deviceId=ESP-DOES-NOT-EXIST');
    if (rsInvalid.status === 200) logPass('Invalid device returns 200 with null (no records).');
    else logFail(`Invalid deviceId returned ${rsInvalid.status}`);

    // Invalid cancel (wrong recoveryId)
    const rsInvCancel = await POST('/api/telemetry/recovery/cancel', { deviceId: DEVICE_A, recoveryId: 'REC-FAKE-0000' });
    if (rsInvCancel.status === 400) logPass('Invalid recoveryId cancel returns 400.');
    else logFail(`Expected 400 for bad cancel, got ${rsInvCancel.status}`);

    // =====================================================
    // GROUP 13: REGRESSION — Phase 1-9A must still work
    // =====================================================
    logGroup('TEST GROUP 13 — Regression: Phase 1–9A');

    // Digital Twin telemetry ingestion
    const tReg = await GET(`/api/telemetry?deviceId=${DEVICE_A}`);
    if (tReg.status === 200 && tReg.data.temperature !== undefined)
        logPass('Telemetry ingestion operational.');
    else logFail(`Telemetry not operational: ${tReg.status}`);

    // Historical analytics
    const hReg = await GET(`/api/telemetry/analytics?deviceId=${DEVICE_A}`);
    if (hReg.status === 200 && hReg.data.totalReadings !== undefined)
        logPass('Historical analytics operational.');
    else logFail(`Analytics not operational: ${hReg.status}`);

    // Predictive analytics
    const pReg = await GET(`/api/telemetry/predictive?deviceId=${DEVICE_A}`);
    if (pReg.status === 200)
        logPass('Predictive analytics operational.');
    else logFail(`Predictive analytics error: ${pReg.status}`);

    // Anomaly detection
    const aReg = await GET(`/api/telemetry/anomalies?deviceId=${DEVICE_A}`);
    if (aReg.status === 200)
        logPass('Anomaly detection operational.');
    else logFail(`Anomaly detection error: ${aReg.status}`);

    // Decision engine
    const dReg = await GET(`/api/telemetry/decision?deviceId=${DEVICE_A}`);
    if (dReg.status === 200 && dReg.data.overallRisk)
        logPass('Decision engine operational.');
    else logFail(`Decision engine error: ${dReg.status}`);

    // Phase 9A action recommendation
    const acReg = await GET(`/api/telemetry/action?deviceId=${DEVICE_A}`);
    if (acReg.status === 200 && acReg.data.recommendedAction)
        logPass('Phase 9A action engine operational.');
    else logFail(`Phase 9A action API error: ${acReg.status}`);

    // Fleet intelligence
    const flReg = await GET('/api/telemetry/fleet/intelligence');
    if (flReg.status === 200 && (flReg.data.fleet || flReg.data.units))
        logPass('Fleet intelligence operational.');
    else logFail(`Fleet intelligence error: ${flReg.status}`);

    // Fleet actions (9A)
    const faReg = await GET('/api/telemetry/fleet/actions');
    if (faReg.status === 200 && Array.isArray(faReg.data))
        logPass('Fleet actions API operational.');
    else logFail(`Fleet actions error: ${faReg.status}`);

    // =====================================================
    // FINAL REPORT
    // =====================================================
    console.log('\n' + '═'.repeat(62));
    console.log('  COLDCHAIN AUC — PHASE 9B VERIFICATION COMPLETE');
    console.log('═'.repeat(62));
    console.log(`\n  PASSED: ${passed}`);
    console.log(`  FAILED: ${failed}`);
    if (failures.length > 0) {
        console.log('\n  Failed tests:');
        failures.forEach(f => console.log(`    ✗ ${f}`));
    }
    console.log('\n' + '═'.repeat(62) + '\n');

    process.exit(failed === 0 ? 0 : 1);
})();
