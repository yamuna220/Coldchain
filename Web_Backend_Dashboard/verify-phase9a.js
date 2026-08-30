/**
 * ColdChain AUC Project — Phase 9A Verification Script
 * Validates the Autonomous Response & Control Engine.
 */

const http = require('http');

const API_BASE = 'http://localhost:3001';
const DEVICE_ID = 'ESP-001';

let passed = 0;
let failed = 0;

function log(msg) { console.log(`[Phase 9A] ${msg}`); }
function logPass(msg) { console.log(`  ✅ PASS: ${msg}`); passed++; }
function logFail(msg) { console.error(`  ❌ FAIL: ${msg}`); failed++; }

function makeRequest(method, path, data = null) {
    return new Promise((resolve, reject) => {
        const url = new URL(`${API_BASE}${path}`);
        const options = {
            method,
            hostname: url.hostname,
            port: url.port,
            path: url.pathname + url.search,
            headers: { 'Accept': 'application/json' }
        };

        if (data) {
            options.headers['Content-Type'] = 'application/json';
        }

        const req = http.request(options, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                let parsed = null;
                try {
                    if (body) parsed = JSON.parse(body);
                } catch (e) {
                    parsed = body;
                }
                resolve({ status: res.statusCode, data: parsed });
            });
        });

        req.on('error', reject);

        if (data) req.write(JSON.stringify(data));
        req.end();
    });
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function runTests() {
    log('--- STARTING PHASE 9A (ACTION ENGINE) VERIFICATION ---');

    try {
        // 1. Check Server Ping
        let res = await makeRequest('GET', '/api/telemetry');
        if (res.status === 200) logPass('Backend API reachable.');
        else throw new Error('API unreachable');

        // Wait for Digital Twin to emit at least 1 telemetry reading to avoid STALE_TELEMETRY anomaly
        let telemetryReceived = false;
        for (let i = 0; i < 15; i++) {
            res = await makeRequest('GET', `/api/telemetry?deviceId=${DEVICE_ID}`);
            if (res.status === 200 && res.data && res.data.temperature) {
                telemetryReceived = true;
                break;
            }
            await delay(1000); // Check every second
        }
        if (telemetryReceived) {
            logPass('Digital Twin telemetry ingestion confirmed.');
        } else {
            logFail('Timed out waiting for telemetry. Tests will fail due to STALE_TELEMETRY anomaly.');
        }

        // 2. Set control mode to ASSISTED (Default)
        res = await makeRequest('POST', '/api/telemetry/action/control-mode', {
            deviceId: DEVICE_ID,
            controlMode: 'ASSISTED'
        });
        if (res.status === 200 && res.data.controlMode === 'ASSISTED') {
            logPass('Set control mode to ASSISTED.');
        } else {
            logFail('Failed to set control mode.');
        }

        // 3. Reset scenario to NORMAL
        await makeRequest('POST', '/api/telemetry/scenario', {
            deviceId: DEVICE_ID,
            scenario: 'NORMAL'
        });
        await delay(500); // let twin state update

        // 4. Test GET /action in NORMAL state (Safe)
        res = await makeRequest('GET', `/api/telemetry/action?deviceId=${DEVICE_ID}`);
        if (res.status === 200 && res.data.recommendedAction === 'NO_ACTION') {
            logPass('Correct safe recommendation: NO_ACTION in NORMAL state.');
        } else {
            logFail(`Expected NO_ACTION but got ${res.data?.recommendedAction}. Full Data: ${JSON.stringify(res.data)}`);
        }

        // 5. Trigger POWER_OUTAGE
        await makeRequest('POST', '/api/telemetry/scenario', {
            deviceId: DEVICE_ID,
            scenario: 'POWER_OUTAGE'
        });
        await delay(500); // let twin state register that power is off

        // 6. Test GET /action (Expect RESTORE_COOLING)
        res = await makeRequest('GET', `/api/telemetry/action?deviceId=${DEVICE_ID}`);
        if (res.status === 200 && res.data.recommendedAction === 'RESTORE_COOLING') {
            logPass('Correct recommendation under stress: RESTORE_COOLING for POWER_OUTAGE.');
        } else {
            logFail(`Expected RESTORE_COOLING but got ${res.data?.recommendedAction}`);
        }

        // 7. Test unapproved execution block (ASSISTED mode)
        res = await makeRequest('POST', '/api/telemetry/action', {
            deviceId: DEVICE_ID,
            action: 'RESTORE_COOLING'
        });
        if (res.status === 403 && res.data.error.includes('approval before execution')) {
            logPass('Execution correctly blocked without prior approval (ASSISTED mode).');
        } else {
            logFail(`Expected 403 rejection, got ${res.status}`);
        }

        // 8. Approve action
        res = await makeRequest('POST', '/api/telemetry/action/approve', {
            deviceId: DEVICE_ID,
            action: 'RESTORE_COOLING'
        });
        if (res.status === 200 && res.data.status === 'approved') {
            logPass('Action approval successfully recorded.');
        } else {
            logFail(`Failed to approve action, got ${res.status}`);
        }

        // 9. Execute approved action
        res = await makeRequest('POST', '/api/telemetry/action', {
            deviceId: DEVICE_ID,
            action: 'RESTORE_COOLING'
        });
        if (res.status === 200 && res.data.executed) {
            logPass(`Action executed successfully. Transitions: ${res.data.previousState} -> ${res.data.newState}`);
        } else {
            logFail(`Action execution failed after approval, got ${res.status}`);
        }

        // 10. Verify idempotency
        res = await makeRequest('POST', '/api/telemetry/action', {
            deviceId: DEVICE_ID,
            action: 'RESTORE_COOLING'
        });
        if (res.status === 403 || (res.status === 200 && res.data.executed === false)) {
            // Need approval again, or executed=false idempotency block
            // Either way it should not double-execute as new transition.
            logPass('Idempotency/Approval guard handled repeated execution safely.');
        } else {
            logFail('Idempotency guard may have failed.');
        }

        // 11. Verify Audit History
        res = await makeRequest('GET', `/api/telemetry/actions?deviceId=${DEVICE_ID}`);
        if (res.status === 200 && Array.isArray(res.data) && res.data.length > 0) {
            // We should have at least the execution record for RESTORE_COOLING
            const hasExecutionRecord = res.data.some(r => r.action === 'RESTORE_COOLING' && r.executed === 1);
            if (hasExecutionRecord) {
                logPass('Action audit log correctly persisted to SQLite.');
            } else {
                logFail('Audit log returned records, but could not find the executed RESTORE_COOLING event.');
            }
        } else {
            logFail('Audit log empty or unavailable.');
        }

        // 12. Fleet Actions Endpoint
        res = await makeRequest('GET', `/api/telemetry/fleet/actions`);
        if (res.status === 200 && Array.isArray(res.data) && res.data.length > 0) {
            logPass(`Fleet action recommendations retrieved successfully for ${res.data.length} units.`);
        } else {
            logFail('Failed to retrieve fleet actions view.');
        }

    } catch (e) {
        logFail(`Exception: ${e.message}`);
        console.error(e);
    }

    log('');
    log(`--- VERIFICATION COMPLETE ---`);
    log(`  PASSED: ${passed}`);
    log(`  FAILED: ${failed}`);

    if (failed > 0) {
        process.exit(1);
    } else {
        process.exit(0);
    }
}

runTests();
