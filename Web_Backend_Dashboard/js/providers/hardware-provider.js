// ==================== HARDWARE PROVIDER ====================
// Fetches real ESP8266 + DS18B20 telemetry data from the backend API via REST polling.
// Exposes fetchReading() to conform to the Telemetry API Contract.

window.HardwareProvider = {
    getActiveDeviceId(overrideId) {
        if (overrideId) return overrideId;
        if (window.appState && window.appState.selectedDeviceId) {
            return window.appState.selectedDeviceId;
        }
        return 'ESP-001';
    },

    async fetchDevices() {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/devices`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Devices API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchDevice(deviceId) {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/devices/${deviceId}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Device API unavailable: ${response.status}`);
        return await response.json();
    },

    async registerDevice(deviceData) {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/devices`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify(deviceData)
        });
        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData.error || `Device registration failed with status ${response.status}`);
        }
        return await response.json();
    },

    async fetchFleetLatest() {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/fleet`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Fleet telemetry API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchFleetRisk() {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/fleet/risk`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Fleet risk API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchFleetIntelligence() {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/fleet/intelligence`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Fleet intelligence API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchReading(deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry?deviceId=${dId}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });

        if (!response.ok) {
            throw new Error(`Telemetry API unavailable: ${response.status} ${response.statusText}`);
        }

        const data = await response.json();
        if (typeof data.deviceId !== 'string' || typeof data.temperature !== 'number' || typeof data.timestamp !== 'number') {
            throw new Error('Invalid telemetry payload format received from API');
        }

        return data;
    },

    async fetchAnalytics(limit = 500, deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/analytics?deviceId=${dId}&limit=${limit}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Analytics API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchPredictiveAnalytics(deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/predictive?deviceId=${dId}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Predictive API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchAnomalies(deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/anomalies?deviceId=${dId}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Anomalies API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchAlerts(activeOnly = false, deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/alerts?deviceId=${dId}&activeOnly=${activeOnly}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Alerts API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchDecision(deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/decision?deviceId=${dId}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Decision API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchDecisionHistory(limit = 20, deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/decisions?deviceId=${dId}&limit=${limit}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Decision History API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchScenario(deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/scenario?deviceId=${dId}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Scenario API unavailable: ${response.status}`);
        return await response.json();
    },

    async setScenario(scenarioName, deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/scenario`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ deviceId: dId, scenario: scenarioName, updatedBy: 'UI' })
        });
        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData.error || `Scenario API failed with status ${response.status}`);
        }
        return await response.json();
    },

    async fetchScenarioHistory(limit = 20, deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/scenarios/history?deviceId=${dId}&limit=${limit}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Scenario History API unavailable: ${response.status}`);
        return await response.json();
    },

    async evaluateWhatIf(scenarioName = 'POWER_OUTAGE', durationMinutes = 10, deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/whatif`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ deviceId: dId, scenario: scenarioName, durationMinutes: durationMinutes })
        });
        if (!response.ok) throw new Error(`What-If API unavailable: ${response.status}`);
        return await response.json();
    },

    // ==================== PHASE 9A: ACTION ENGINE METHODS ====================

    async fetchAction(deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/action?deviceId=${dId}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Action API unavailable: ${response.status}`);
        return await response.json();
    },

    async approveAction(deviceId, action) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/action/approve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ deviceId: dId, action, source: 'OPERATOR' })
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            throw new Error(err.error || `Action approve failed: ${response.status}`);
        }
        return await response.json();
    },

    async executeAction(deviceId, action) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ deviceId: dId, action, source: 'OPERATOR' })
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            throw new Error(err.error || `Action execution failed: ${response.status}`);
        }
        return await response.json();
    },

    async fetchActionHistory(deviceId, limit = 20) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/actions?deviceId=${dId}&limit=${limit}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Action History API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchFleetActions() {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/fleet/actions`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Fleet Actions API unavailable: ${response.status}`);
        return await response.json();
    },

    // ==================== PHASE 9B: RECOVERY ENGINE METHODS ====================

    async fetchRecoveryStatus(deviceId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/recovery/status?deviceId=${dId}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Recovery Status API unavailable: ${response.status}`);
        return await response.json();
    },

    async fetchRecoveryHistory(deviceId, limit = 10) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/recovery/history?deviceId=${dId}&limit=${limit}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) throw new Error(`Recovery History API unavailable: ${response.status}`);
        return await response.json();
    },

    async startRecovery(deviceId, action) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/recovery/start`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ deviceId: dId, action })
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            throw new Error(err.error || `Start Recovery failed: ${response.status}`);
        }
        return await response.json();
    },

    async cancelRecovery(deviceId, recoveryId) {
        const dId = this.getActiveDeviceId(deviceId);
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const response = await fetch(`${apiBase}/api/telemetry/recovery/cancel`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ deviceId: dId, recoveryId })
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            throw new Error(err.error || `Cancel Recovery failed: ${response.status}`);
        }
        return await response.json();
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.HardwareProvider;
}
