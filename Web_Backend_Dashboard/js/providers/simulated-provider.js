// ==================== SIMULATED PROVIDER ====================
// Generates simulated telemetry data identical to the original demo behavior.
// Exposes fetchReading() to conform to the Telemetry API Contract.

window.SimulatedProvider = {
    async fetchReading() {
        // In the original demo, the temperature was tied to the active batch.
        // We preserve this exact behavior by reading the active batch's current temp.
        const batch = getCurrentBatch();
        let newTemp = batch.temp;
        
        // Apply active demo mode to temperature
        if (appState.demoMode === 'normal') {
            newTemp = 4.0;
        } else if (appState.demoMode === 'warm') {
            newTemp = Math.min(25.0, newTemp + 0.5);
        } else if (appState.demoMode === 'outage') {
            newTemp = Math.min(25.0, newTemp + 1.0);
        } else if (appState.demoMode === 'recover') {
            newTemp = Math.max(4.0, newTemp - 0.5);
        }

        // Return the standardized API contract payload
        return {
            deviceId: "ESP-001",
            temperature: newTemp,
            timestamp: Date.now(),
            batteryLevel: 86,
            signalStrength: -48
        };
    }
};
