// ==================== VERIFY PHASE 8 ====================
// ColdChain AUC — E2E Automated Verification for Phase 8 Multi-Device Fleet Intelligence

'use strict';

const http = require('http');

const API_BASE = 'http://localhost:3001';

function makeRequest(method, path, body = null) {
    return new Promise((resolve, reject) => {
        const url = new URL(path, API_BASE);
        const options = {
            hostname: url.hostname,
            port: url.port,
            path: url.pathname + url.search,
            method: method,
            headers: {
                'Accept': 'application/json'
            }
        };

        let requestBody = null;
        if (body) {
            requestBody = JSON.stringify(body);
            options.headers['Content-Type'] = 'application/json';
            options.headers['Content-Length'] = Buffer.byteLength(requestBody);
        }

        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    resolve({ status: res.statusCode, body: parsed });
                } catch (e) {
                    resolve({ status: res.statusCode, raw: data });
                }
            });
        });

        req.on('error', (err) => reject(err));
        if (requestBody) req.write(requestBody);
        req.end();
    });
}

async function runVerification() {
    console.log('======================================================================');
    console.log('   COLDCHAIN AUC - PHASE 8 MULTI-DEVICE FLEET INTELLIGENCE VERIFICATION');
    console.log('======================================================================\n');

    let passed = 0;
    let failed = 0;

    function assert(condition, message) {
        if (condition) {
            console.log(`  [PASS] ${message}`);
            passed++;
        } else {
            console.log(`  [FAIL] ${message}`);
            failed++;
        }
    }

    try {
        // --- 1. DEVICE REGISTRY API ---
        console.log('[Test Group 1] Device Registry API (/api/devices)');
        const getDevicesRes = await makeRequest('GET', '/api/devices');
        assert(getDevicesRes.status === 200, `GET /api/devices returns HTTP 200 (Got: ${getDevicesRes.status})`);
        assert(Array.isArray(getDevicesRes.body), 'GET /api/devices returns an array');
        assert(getDevicesRes.body.length >= 3, `Default fleet seeded with >= 3 devices (Got: ${getDevicesRes.body.length})`);

        const devIds = getDevicesRes.body.map(d => d.deviceId);
        assert(devIds.includes('ESP-001') && devIds.includes('ESP-002') && devIds.includes('ESP-003'), 'Contains seeded devices ESP-001, ESP-002, ESP-003');

        // Register new device
        console.log('\n[Test Group 2] Register New Fleet Device');
        const testDevId = `ESP-TEST-${Math.floor(Math.random() * 8999 + 1000)}`;
        const regRes = await makeRequest('POST', '/api/devices', {
            deviceId: testDevId,
            unitName: 'Cold Room C',
            location: 'Warehouse West',
            sensorType: 'DS18B20'
        });
        assert(regRes.status === 201, `POST /api/devices returns HTTP 201 Created (Got: ${regRes.status})`);
        assert(regRes.body.deviceId === testDevId, `Newly registered deviceId matches payload (${testDevId})`);

        // Get single device
        const singleDevRes = await makeRequest('GET', `/api/devices/${testDevId}`);
        assert(singleDevRes.status === 200, `GET /api/devices/${testDevId} returns HTTP 200`);
        assert(singleDevRes.body.unitName === 'Cold Room C', 'Single device unitName matches');

        // --- 2. MULTI-DEVICE TELEMETRY INGESTION ---
        console.log('\n[Test Group 3] Multi-Device Telemetry Ingestion & Fleet Stream');
        const now = Date.now();

        await makeRequest('POST', '/api/telemetry', { deviceId: 'ESP-001', temperature: 4.2, timestamp: now - 3000 });
        await makeRequest('POST', '/api/telemetry', { deviceId: 'ESP-002', temperature: 8.5, timestamp: now - 2000 });
        await makeRequest('POST', '/api/telemetry', { deviceId: 'ESP-003', temperature: 14.2, timestamp: now - 1000 });
        await makeRequest('POST', '/api/telemetry', { deviceId: testDevId, temperature: 3.9, timestamp: now });

        const fleetLatestRes = await makeRequest('GET', '/api/telemetry/fleet');
        assert(fleetLatestRes.status === 200, `GET /api/telemetry/fleet returns HTTP 200 (Got: ${fleetLatestRes.status})`);
        assert(Array.isArray(fleetLatestRes.body), 'Fleet telemetry response is an array');
        assert(fleetLatestRes.body.length >= 4, `Fleet telemetry contains all registered units (Got: ${fleetLatestRes.body.length})`);

        // --- 3. MULTI-DEVICE DIGITAL TWIN SCENARIO ISOLATION ---
        console.log('\n[Test Group 4] Device-Specific Scenario Isolation');
        const setScenario2 = await makeRequest('POST', '/api/telemetry/scenario', {
            deviceId: 'ESP-002',
            scenario: 'POWER_OUTAGE',
            updatedBy: 'TestRunner'
        });
        assert(setScenario2.status === 200, 'POST /api/telemetry/scenario for ESP-002 returns HTTP 200');
        assert(setScenario2.body.state.power === 'OFF', 'ESP-002 state transitioned to POWER_OUTAGE (Power OFF)');

        const getScenario1 = await makeRequest('GET', '/api/telemetry/scenario?deviceId=ESP-001');
        const getScenario2 = await makeRequest('GET', '/api/telemetry/scenario?deviceId=ESP-002');
        assert(getScenario1.body.scenario === 'NORMAL', 'ESP-001 scenario remains unaffected (NORMAL)');
        assert(getScenario2.body.scenario === 'POWER_OUTAGE', 'ESP-002 scenario returns POWER_OUTAGE');

        // --- 4. FLEET INTELLIGENCE AGGREGATION & RISK RANKING ---
        console.log('\n[Test Group 5] Fleet Intelligence Aggregation & Risk Ranking');
        const intelRes = await makeRequest('GET', '/api/telemetry/fleet/intelligence');
        assert(intelRes.status === 200, `GET /api/telemetry/fleet/intelligence returns HTTP 200`);
        assert(typeof intelRes.body.totalDevices === 'number', 'Intelligence contains totalDevices count');
        assert(intelRes.body.highestRiskDevice !== null, 'Intelligence identifies highestRiskDevice');

        const riskRes = await makeRequest('GET', '/api/telemetry/fleet/risk');
        assert(riskRes.status === 200, `GET /api/telemetry/fleet/risk returns HTTP 200`);
        assert(Array.isArray(riskRes.body.ranking), 'Risk endpoint returns ranking array');

        // Verify ranking is ordered descending by risk score / severity
        const topRanked = riskRes.body.ranking[0];
        const isSortedDescending = riskRes.body.ranking.every((item, idx) => {
            if (idx === 0) return true;
            const prevTemp = riskRes.body.ranking[idx - 1].temperature || 0;
            const currTemp = item.temperature || 0;
            return prevTemp >= currTemp || riskRes.body.ranking[idx - 1].riskLevel !== 'SAFE';
        });
        assert(isSortedDescending, `Fleet risk ranking is sorted descending by thermal risk priority (Top: ${topRanked.deviceId})`);

        // --- 5. DEVICE-SPECIFIC WHAT-IF SIMULATION ---
        console.log('\n[Test Group 6] Device-Specific What-If Simulation');
        const whatifRes = await makeRequest('POST', '/api/telemetry/whatif', {
            deviceId: 'ESP-003',
            scenario: 'HIGH_AMBIENT',
            durationMinutes: 15
        });
        assert(whatifRes.status === 200, 'POST /api/telemetry/whatif returns HTTP 200');
        assert(whatifRes.body.deviceId === 'ESP-003', 'What-If projection target deviceId matches ESP-003');
        assert(typeof whatifRes.body.projectedTemperature === 'number', 'What-If returns projectedTemperature');

    } catch (err) {
        console.error('Test execution error:', err);
        failed++;
    }

    console.log('\n======================================================================');
    console.log(`   VERIFICATION RESULTS: ${passed} PASSED, ${failed} FAILED`);
    console.log('======================================================================');
}

runVerification();
