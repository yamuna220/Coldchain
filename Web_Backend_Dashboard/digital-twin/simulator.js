// ==================== ADVANCED DIGITAL TWIN TELEMETRY SIMULATOR ====================
// ColdChain AUC — Virtual Cold-Storage Physics Model & Sensor Publisher (Phase 6)
//
// Simulates physical thermodynamics of a cold storage unit:
//   - Environment Model: Ambient temperature, environmental heat ingress
//   - Cold Storage Model: Target temp 4°C, compressor power state, door position, cooling status
//   - Thermal Model: First-principles thermal delta (heat transfer vs active cooling)
//   - Virtual DS18B20: Reads physical internal temperature + realistic sensor noise (±0.08°C)
//   - Virtual ESP8266: Publishes HTTP POST telemetry to Express backend (http://localhost:3001/api/telemetry)

'use strict';

const PORT         = process.env.PORT || 3001;
const API_ENDPOINT = process.env.API_ENDPOINT || `http://localhost:${PORT}/api/telemetry`;
const SCENARIO_ENDPOINT = API_ENDPOINT.replace(/\/telemetry$/, '/telemetry/scenario');
const DEVICE_ID    = process.env.DEVICE_ID    || 'ESP-001';
const INTERVAL_MS  = parseInt(process.env.INTERVAL_MS, 10) || 1000;

class AdvancedDigitalTwin {
    constructor(deviceId, apiUrl, intervalMs) {
        this.deviceId   = deviceId;
        this.apiUrl     = apiUrl;
        this.intervalMs = intervalMs;

        // Environment Model
        this.ambientTemperature = 28.0; // °C

        // Cold Storage Physical State
        this.internalTemperature = 4.0; // °C (actual physical state)
        this.targetTemperature   = 4.0; // °C
        this.power               = 'ON';     // ON | OFF
        this.door                = 'CLOSED'; // CLOSED | OPEN
        this.coolingStatus       = 'NORMAL'; // NORMAL | DEGRADED | FAILED

        // Hardware Diagnostics
        this.batteryLevel   = 86.0;
        this.signalStrength = -48;
        this.activeScenario = 'NORMAL';

        this.timer     = null;
        this.sentCount = 0;
    }

    setScenario(scenarioName) {
        this.activeScenario = scenarioName;

        switch (scenarioName) {
            case 'NORMAL':
                this.power               = 'ON';
                this.door                = 'CLOSED';
                this.coolingStatus       = 'NORMAL';
                this.ambientTemperature = 28.0;
                console.log(`[Digital Twin ${this.deviceId}] Scenario: NORMAL (Target 4.0°C, Power ON, Door CLOSED, Ambient 28.0°C)`);
                break;

            case 'POWER_OUTAGE':
                this.power               = 'OFF';
                this.door                = 'CLOSED';
                this.coolingStatus       = 'NORMAL';
                this.ambientTemperature = 28.0;
                console.log(`[Digital Twin ${this.deviceId}] Scenario: POWER OUTAGE (Power OFF, Door CLOSED, Passive Heat Ingress)`);
                break;

            case 'DOOR_OPEN':
                this.power               = 'ON';
                this.door                = 'OPEN';
                this.coolingStatus       = 'NORMAL';
                this.ambientTemperature = 28.0;
                console.log(`[Digital Twin ${this.deviceId}] Scenario: DOOR OPEN (Rapid Heat Transfer, Power ON)`);
                break;

            case 'COOLING_FAILURE':
                this.power               = 'ON';
                this.door                = 'CLOSED';
                this.coolingStatus       = 'FAILED';
                this.ambientTemperature = 28.0;
                console.log(`[Digital Twin ${this.deviceId}] Scenario: COOLING FAILURE (Compressor Failure, Power ON)`);
                break;

            case 'HIGH_AMBIENT':
                this.power               = 'ON';
                this.door                = 'CLOSED';
                this.coolingStatus       = 'DEGRADED';
                this.ambientTemperature = 38.0;
                console.log(`[Digital Twin ${this.deviceId}] Scenario: HIGH AMBIENT (Ambient 38.0°C, Degraded Cooling Efficiency)`);
                break;

            case 'RECOVERY':
                this.power               = 'ON';
                this.door                = 'CLOSED';
                this.coolingStatus       = 'NORMAL';
                this.ambientTemperature = 28.0;
                console.log(`[Digital Twin ${this.deviceId}] Scenario: RECOVERY (Cooling Restored, Target 4.0°C)`);
                break;

            case 'RESET':
                this.internalTemperature = 4.0;
                this.power               = 'ON';
                this.door                = 'CLOSED';
                this.coolingStatus       = 'NORMAL';
                this.ambientTemperature = 28.0;
                this.activeScenario      = 'NORMAL';
                console.log(`[Digital Twin ${this.deviceId}] State RESET to baseline 4.0°C`);
                break;

            default:
                console.warn(`[Digital Twin ${this.deviceId}] Unknown scenario: ${scenarioName}`);
                return;
        }

        // Sync state to backend so UI controls remain in sync
        this.publishScenarioState().catch(() => {});
    }

    /**
     * Executes first-principles thermal differential update per interval.
     */
    updateThermalPhysics() {
        // In NORMAL mode with door CLOSED and power ON, maintain 4.0°C baseline
        if (this.activeScenario === 'NORMAL' && this.power === 'ON' && this.door === 'CLOSED' && this.coolingStatus === 'NORMAL') {
            this.internalTemperature = 4.0;
            this.batteryLevel = Math.max(5.0, Number((this.batteryLevel - 0.003).toFixed(2)));
            this.signalStrength = -48 + Math.floor((Math.random() - 0.5) * 6);
            return;
        }

        // Heat ingress from ambient environment
        const kLeakage = (this.door === 'OPEN') ? 0.15 : 0.03;
        const heatGain = (this.ambientTemperature - this.internalTemperature) * kLeakage;

        // Active cooling heat removal
        let coolingRate = 0.0;
        if (this.power === 'ON' && this.coolingStatus === 'NORMAL') {
            coolingRate = Math.max(0.0, (this.internalTemperature - this.targetTemperature) * 0.35);
        } else if (this.power === 'ON' && this.coolingStatus === 'DEGRADED') {
            coolingRate = Math.max(0.0, (this.internalTemperature - this.targetTemperature) * 0.04);
        }

        // Thermal delta
        const deltaT = heatGain - coolingRate;
        this.internalTemperature = Math.max(0.0, Number((this.internalTemperature + deltaT).toFixed(2)));

        // Battery drain & RSSI fluctuation
        this.batteryLevel = Math.max(5.0, Number((this.batteryLevel - 0.003).toFixed(2)));
        this.signalStrength = -48 + Math.floor((Math.random() - 0.5) * 6);
    }

    /**
     * Reads temperature via Virtual DS18B20 (adds realistic sensor noise ±0.08°C)
     */
    readSensor() {
        const noise = (Math.random() - 0.5) * 0.16;
        return Number((this.internalTemperature + noise).toFixed(2));
    }

    async emitTelemetry() {
        // Check if scenario was updated via Dashboard UI
        await this.syncScenarioFromBackend();

        this.updateThermalPhysics();
        const measuredTemp = this.readSensor();

        const payload = {
            deviceId:       this.deviceId,
            temperature:    measuredTemp,
            timestamp:      Date.now(),
            batteryLevel:   Math.round(this.batteryLevel),
            signalStrength: this.signalStrength
        };

        try {
            const response = await fetch(this.apiUrl, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify(payload)
            });

            if (!response.ok) {
                console.warn(`[Digital Twin] HTTP ${response.status} emitting telemetry`);
                return;
            }

            this.sentCount++;
            console.log(`[Digital Twin #${this.sentCount}] Scenario: ${this.activeScenario.padEnd(15)} Physical: ${this.internalTemperature.toFixed(2)}°C | DS18B20: ${measuredTemp.toFixed(2)}°C | Ambient: ${this.ambientTemperature}°C | Power: ${this.power} | Door: ${this.door}`);
        } catch (err) {
            console.error(`[Digital Twin] Connection error: ${err.message}`);
        }
    }

    async publishScenarioState() {
        try {
            await fetch(SCENARIO_ENDPOINT, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({
                    scenario:           this.activeScenario,
                    ambientTemperature: this.ambientTemperature,
                    internalTemperature: this.internalTemperature,
                    power:              this.power,
                    door:               this.door,
                    coolingStatus:      this.coolingStatus,
                    deviceId:           this.deviceId
                })
            });
        } catch (e) {
            // Ignore backend connection errors during offline testing
        }
    }

    async syncScenarioFromBackend() {
        try {
            const res = await fetch(`${SCENARIO_ENDPOINT}?deviceId=${this.deviceId}`);
            if (res.ok) {
                const data = await res.json();
                if (data.scenario && data.scenario !== this.activeScenario && data.updatedBy === 'UI') {
                    this.setScenario(data.scenario);
                }
            }
        } catch (e) {
            // Silence poll errors
        }
    }

    start() {
        console.log('');
        console.log('╔══════════════════════════════════════════════════════════════╗');
        console.log('║   ColdChain Advanced Digital Twin Thermal Simulator (Phase 6)║');
        console.log('╠══════════════════════════════════════════════════════════════╣');
        console.log(`║ Device ID:     ${this.deviceId.padEnd(44)} ║`);
        console.log(`║ API Target:    ${this.apiUrl.padEnd(44)} ║`);
        console.log(`║ Target Temp:   ${(this.targetTemperature + '°C').padEnd(44)} ║`);
        console.log('╠══════════════════════════════════════════════════════════════╣');
        console.log('║ Controls:                                                    ║');
        console.log('║  [1] NORMAL         [2] POWER OUTAGE    [3] DOOR OPEN        ║');
        console.log('║  [4] COOLING FAIL   [5] HIGH AMBIENT    [6] RECOVERY         ║');
        console.log('║  [r] RESET          [q] QUIT                                 ║');
        console.log('╚══════════════════════════════════════════════════════════════╝');
        console.log('');

        this.publishScenarioState().catch(() => {});
        this.emitTelemetry();

        this.timer = setInterval(() => this.emitTelemetry(), this.intervalMs);

        if (process.stdin.isTTY) {
            process.stdin.setRawMode(true);
            process.stdin.resume();
            process.stdin.setEncoding('utf8');
            process.stdin.on('data', (key) => {
                if (key === '1') this.setScenario('NORMAL');
                if (key === '2') this.setScenario('POWER_OUTAGE');
                if (key === '3') this.setScenario('DOOR_OPEN');
                if (key === '4') this.setScenario('COOLING_FAILURE');
                if (key === '5') this.setScenario('HIGH_AMBIENT');
                if (key === '6') this.setScenario('RECOVERY');
                if (key === 'r') this.setScenario('RESET');
                if (key === '\u0003' || key === 'q') {
                    console.log('\n[Digital Twin] Shutting down...');
                    this.stop();
                    process.exit(0);
                }
            });
        }
    }

    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }
}

class DigitalTwinFleet {
    constructor(deviceIds = ['ESP-001', 'ESP-002', 'ESP-003'], apiUrl = API_ENDPOINT, intervalMs = INTERVAL_MS) {
        this.deviceIds = deviceIds;
        this.apiUrl = apiUrl;
        this.intervalMs = intervalMs;
        this.twins = new Map();
        this.targetDeviceId = 'ALL';

        deviceIds.forEach(id => {
            this.twins.set(id, new AdvancedDigitalTwin(id, apiUrl, intervalMs));
        });
    }

    start() {
        console.log('');
        console.log('╔══════════════════════════════════════════════════════════════╗');
        console.log('║   ColdChain Multi-Device Digital Twin Fleet Manager (Phase 8)║');
        console.log('╠══════════════════════════════════════════════════════════════╣');
        console.log(`║ Devices:       ${Array.from(this.twins.keys()).join(', ').padEnd(44)} ║`);
        console.log(`║ API Target:    ${this.apiUrl.padEnd(44)} ║`);
        console.log('╠══════════════════════════════════════════════════════════════╣');
        console.log('║ Controls:                                                    ║');
        console.log('║  Select Device: [1] ESP-001  [2] ESP-002  [3] ESP-003  [a] ALL ║');
        console.log('║  Apply Scenario to Selected Target:                          ║');
        console.log('║   [n] NORMAL        [p] POWER OUTAGE    [d] DOOR OPEN        ║');
        console.log('║   [c] COOLING FAIL  [h] HIGH AMBIENT    [rec] RECOVERY       ║');
        console.log('║   [r] RESET         [q] QUIT                                 ║');
        console.log('╚══════════════════════════════════════════════════════════════╝');
        console.log('');

        this.twins.forEach(twin => twin.start());

        if (process.stdin.isTTY) {
            process.stdin.setRawMode(true);
            process.stdin.resume();
            process.stdin.setEncoding('utf8');
            process.stdin.on('data', (key) => {
                const input = key.trim();
                if (input === '1') { this.targetDeviceId = 'ESP-001'; console.log('\n[Fleet] Targeted: ESP-001'); }
                else if (input === '2') { this.targetDeviceId = 'ESP-002'; console.log('\n[Fleet] Targeted: ESP-002'); }
                else if (input === '3') { this.targetDeviceId = 'ESP-003'; console.log('\n[Fleet] Targeted: ESP-003'); }
                else if (input === 'a') { this.targetDeviceId = 'ALL'; console.log('\n[Fleet] Targeted: ALL DEVICES'); }
                else if (input === 'n') this.applyScenario('NORMAL');
                else if (input === 'p') this.applyScenario('POWER_OUTAGE');
                else if (input === 'd') this.applyScenario('DOOR_OPEN');
                else if (input === 'c') this.applyScenario('COOLING_FAILURE');
                else if (input === 'h') this.applyScenario('HIGH_AMBIENT');
                else if (input === 'rec') this.applyScenario('RECOVERY');
                else if (input === 'r') this.applyScenario('RESET');
                else if (key === '\u0003' || input === 'q') {
                    console.log('\n[Fleet] Shutting down multi-device simulator...');
                    this.stop();
                    process.exit(0);
                }
            });
        }
    }

    applyScenario(scenario) {
        if (this.targetDeviceId === 'ALL') {
            this.twins.forEach(twin => twin.setScenario(scenario));
        } else if (this.twins.has(this.targetDeviceId)) {
            this.twins.get(this.targetDeviceId).setScenario(scenario);
        }
    }

    stop() {
        this.twins.forEach(twin => twin.stop());
    }
}

if (require.main === module) {
    const devicesEnv = process.env.DEVICES;
    const deviceList = devicesEnv ? devicesEnv.split(',').map(s => s.trim()) : ['ESP-001', 'ESP-002', 'ESP-003'];

    if (process.env.SINGLE_DEVICE === 'true') {
        const twin = new AdvancedDigitalTwin(deviceList[0] || 'ESP-001', API_ENDPOINT, INTERVAL_MS);
        twin.start();
    } else {
        const fleet = new DigitalTwinFleet(deviceList, API_ENDPOINT, INTERVAL_MS);
        fleet.start();
    }
}

module.exports = AdvancedDigitalTwin;
module.exports.DigitalTwinFleet = DigitalTwinFleet;
