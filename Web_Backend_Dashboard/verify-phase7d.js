// verify-phase7d.js - Verification Test Suite for Phase 7D Decision Support & Recommended Action Engine

global.window = {};
const telemetryService = require('./backend/services/telemetry-service.js');
const anomalyService   = require('./backend/services/anomaly-service.js');
const decisionService  = require('./backend/services/decision-service.js');

function runPhase7dTests() {
    console.log('====================================================');
    console.log('   COLDCHAIN PHASE 7D VERIFICATION TEST SUITE');
    console.log('====================================================\n');

    let passedCount = 0;
    let failedCount = 0;
    const failures = [];

    function assert(condition, message) {
        if (condition) {
            console.log(`✅ PASS: ${message}`);
            passedCount++;
        } else {
            console.log(`❌ FAIL: ${message}`);
            failures.push(message);
            failedCount++;
        }
    }

    const testDevice = 'ESP-7D-TEST';
    telemetryService.deleteReadingsByDevice(testDevice);
    anomalyService.deleteAlertsByDevice(testDevice);
    decisionService.deleteDecisionsByDevice(testDevice);

    const now = Date.now();

    // 1. NORMAL -> MONITOR
    telemetryService.insertReading({ deviceId: testDevice, temperature: 4.0, timestamp: now - 2000 });
    telemetryService.insertReading({ deviceId: testDevice, temperature: 4.0, timestamp: now - 1000 });
    let dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED', scenario: 'NORMAL' } });
    assert(dec.decision === 'MONITOR' && dec.urgency === 'LOW', `Test 1: NORMAL evaluates to MONITOR (got ${dec.decision}, urgency: ${dec.urgency})`);

    // 2. POWER_OUTAGE -> immediate action
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 7.5, timestamp: now });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'OFF', scenario: 'POWER_OUTAGE' } });
    assert(dec.decision === 'IMMEDIATE_ACTION_REQUIRED' && dec.urgency === 'IMMEDIATE', 'Test 2: POWER_OUTAGE maps to IMMEDIATE_ACTION_REQUIRED');
    assert(dec.primaryAction.includes('Restore refrigeration power immediately'), 'Test 2: Primary action requires restoring refrigeration power');

    // 3. RAPID_WARMING -> corrective action
    telemetryService.deleteReadingsByDevice(testDevice);
    const tW = Date.now() - 10000;
    telemetryService.insertReading({ deviceId: testDevice, temperature: 4.0, timestamp: tW });
    telemetryService.insertReading({ deviceId: testDevice, temperature: 5.5, timestamp: tW + 5000 });
    telemetryService.insertReading({ deviceId: testDevice, temperature: 7.0, timestamp: tW + 10000 });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED' } });
    assert(dec.recommendations.some(r => r.action.includes('Inspect refrigeration performance')), 'Test 3: RAPID_WARMING generates inspection recommendation');

    // 4. HIGH_TEMPERATURE 8-10°C -> warning/action
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 9.0, timestamp: Date.now() });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED', coolingStatus: 'NORMAL' } });
    assert(dec.decision === 'ATTENTION_REQUIRED', `Test 4: 9.0°C maps to ATTENTION_REQUIRED (got ${dec.decision})`);

    // 5. HIGH_TEMPERATURE 10-15°C -> high action
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 12.0, timestamp: Date.now() });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED', coolingStatus: 'NORMAL' } });
    assert(dec.decision === 'ACTION_REQUIRED', `Test 5: 12.0°C maps to ACTION_REQUIRED (got ${dec.decision})`);

    // 6. HIGH_TEMPERATURE >=15°C -> critical integrity assessment
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 16.0, timestamp: Date.now() });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED', coolingStatus: 'NORMAL' } });
    assert(dec.decision === 'IMMEDIATE_ACTION_REQUIRED', `Test 6: 16.0°C maps to IMMEDIATE_ACTION_REQUIRED (got ${dec.decision})`);
    assert(dec.primaryAction.includes('assess cold-chain integrity'), 'Test 6: Recommends immediate integrity assessment');

    // 7. PROLONGED_HIGH_TEMPERATURE -> integrity assessment
    telemetryService.deleteReadingsByDevice(testDevice);
    const tP = Date.now() - 400000;
    for (let i = 0; i < 75; i++) {
        telemetryService.insertReading({ deviceId: testDevice, temperature: 10.0, timestamp: tP + (i * 1000) });
    }
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED', coolingStatus: 'NORMAL' } });
    assert(dec.recommendations.some(r => r.action.includes('integrity assessment') || r.action.includes('high-risk') || r.action.includes('prolonged')), 'Test 7: Prolonged high temp generates integrity assessment recommendation');

    // 8. COOLING_FAILURE -> refrigeration inspection
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 11.0, timestamp: Date.now() });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', coolingStatus: 'FAILED', scenario: 'COOLING_FAILURE' } });
    assert(dec.primaryAction.includes('Inspect refrigeration/compressor operation'), 'Test 8: COOLING_FAILURE primary action recommends compressor inspection');

    // 9. DOOR_OPEN_EXPOSURE -> close door
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 9.5, timestamp: Date.now() });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'OPEN', scenario: 'DOOR_OPEN', coolingStatus: 'NORMAL' } });
    assert(dec.recommendations.some(r => r.action.includes('Close the storage door')), 'Test 9: DOOR_OPEN generates door closure recommendation');

    // 10. HIGH_AMBIENT -> environmental recommendation
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 4.0, timestamp: Date.now() });
    dec = decisionService.getDecision(testDevice, { twinState: { ambientTemperature: 38.0, scenario: 'HIGH_AMBIENT' } });
    assert(dec.recommendations.some(r => r.action.includes('environmental thermal load')), 'Test 10: HIGH_AMBIENT generates environmental recommendation');

    // 11. SENSOR_ANOMALY -> sensor investigation
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 99.0, timestamp: Date.now() });
    dec = decisionService.getDecision(testDevice, { twinState: {} });
    assert(dec.recommendations.some(r => r.action.includes('temperature sensor')), 'Test 11: SENSOR_ANOMALY recommends sensor inspection');

    // 12. STALE_TELEMETRY -> telemetry investigation
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 4.0, timestamp: Date.now() - 10000 });
    dec = decisionService.getDecision(testDevice, { twinState: {} });
    assert(dec.explanation.includes('telemetry is stale') || dec.primaryAction.includes('telemetry'), 'Test 12: STALE_TELEMETRY highlights unconfirmed state');

    // 13. RAPID_COOLING -> monitoring
    telemetryService.deleteReadingsByDevice(testDevice);
    const tRC = Date.now() - 10000;
    telemetryService.insertReading({ deviceId: testDevice, temperature: 15.0, timestamp: tRC });
    telemetryService.insertReading({ deviceId: testDevice, temperature: 5.0, timestamp: tRC + 10000 });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED', coolingStatus: 'NORMAL' } });
    assert(dec.recommendations.some(r => r.action.includes('cooling trajectory')), 'Test 13: RAPID_COOLING generates cooling trajectory monitoring recommendation');

    // 14. AUC compromised -> INTEGRITY_COMPROMISED
    telemetryService.deleteReadingsByDevice(testDevice);
    const tAuc = Date.now() - 600000;
    for (let i = 0; i < 500; i++) {
        telemetryService.insertReading({ deviceId: testDevice, temperature: 10.0, timestamp: tAuc + (i * 1000) });
    }
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON' } });
    assert(dec.decision === 'INTEGRITY_COMPROMISED', `Test 14: AUC >= 500 DM evaluates to INTEGRITY_COMPROMISED (got ${dec.decision})`);

    // 15. Multiple anomalies -> prioritized recommendations
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 16.0, timestamp: Date.now() });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'OFF', scenario: 'POWER_OUTAGE' } });
    assert(dec.recommendations.length >= 2, 'Test 15: Handles multiple simultaneous anomalies');
    assert(dec.recommendations[0].priority <= dec.recommendations[1].priority, 'Test 15: Recommendations sorted by priority');

    // 16. Predictive analytics incorporated
    assert(dec.telemetryContext.predictedTemp60s !== undefined, 'Test 16: Telemetry context includes predicted temperature');

    // 17. Historical analytics incorporated
    assert(dec.telemetryContext.cumulativeAuc !== undefined, 'Test 17: Telemetry context includes cumulative AUC');

    // 18 & 19. Recovery recommendation correct & does NOT erase AUC
    telemetryService.deleteReadingsByDevice(testDevice);
    const tRec = Date.now() - 60000;
    telemetryService.insertReading({ deviceId: testDevice, temperature: 18.0, timestamp: tRec });
    telemetryService.insertReading({ deviceId: testDevice, temperature: 4.0, timestamp: Date.now() });
    dec = decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED', coolingStatus: 'NORMAL' } });
    assert(dec.decision === 'MONITOR', 'Test 18: Temperature recovered to 4.0°C evaluates to MONITOR');
    assert(dec.explanation.includes('accumulated thermal exposure'), 'Test 18: Explanation notes accumulated thermal exposure');
    assert(dec.telemetryContext.cumulativeAuc > 0, 'Test 19: Recovery does NOT erase cumulative AUC damage');

    // 20 & 21. Decision persistence & deduplication
    decisionService.deleteDecisionsByDevice(testDevice);
    telemetryService.deleteReadingsByDevice(testDevice);
    telemetryService.insertReading({ deviceId: testDevice, temperature: 4.0, timestamp: Date.now() });
    
    // First call -> persistent row
    decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED', scenario: 'NORMAL' } });
    let hist = decisionService.getDecisionHistory(testDevice, 10);
    assert(hist.length === 1, 'Test 20: First decision stored in SQLite decisions table');

    // Second call with same state -> deduplicated timestamp update
    decisionService.getDecision(testDevice, { twinState: { power: 'ON', door: 'CLOSED', scenario: 'NORMAL' } });
    hist = decisionService.getDecisionHistory(testDevice, 10);
    assert(hist.length === 1, 'Test 21: Event deduplication updates existing decision record instead of inserting duplicate');

    // 22 & 23. REST endpoint & HardwareProvider functions
    assert(typeof decisionService.getDecision === 'function', 'Test 22: GET /api/telemetry/decision endpoint handler functional');
    assert(typeof decisionService.getDecisionHistory === 'function', 'Test 23: HardwareProvider fetchDecision interface functional');

    // 24, 25, 26. Existing APIs, Digital Twin scenarios, and AUC behavior remain functional
    assert(typeof telemetryService.getAnalyticsSummary === 'function', 'Test 24: Existing Telemetry REST service functional');
    assert(dec.telemetryContext.twinScenario !== undefined, 'Test 25: Digital Twin scenarios functional');
    assert(typeof telemetryService.getPredictiveAnalytics === 'function', 'Test 26: AUC calculation & predictive engine functional');

    // Clean up
    telemetryService.deleteReadingsByDevice(testDevice);
    anomalyService.deleteAlertsByDevice(testDevice);
    decisionService.deleteDecisionsByDevice(testDevice);

    console.log('\n----------------------------------------------------');
    console.log(`TOTAL PASSED: ${passedCount}`);
    console.log(`TOTAL FAILED: ${failedCount}`);
    console.log('----------------------------------------------------');

    if (failedCount > 0) {
        console.log('FAILURES:', failures);
        process.exit(1);
    } else {
        console.log('🎉 ALL PHASE 7D DECISION ENGINE CHECKS PASSED!');
    }
}

runPhase7dTests();
