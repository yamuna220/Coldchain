// ==================== TELEMETRY ====================
// Simulated 1-second telemetry loop, live clock, and IoT device interactions.
// Dependencies (resolved at runtime): config, appState, getCurrentBatch, createAlert,
//   updateMetrics, updateStatusBanner, updateBatchTable, updateCharts,
//   updateExposureAnalysis, updateLogTable (all globals from other modules).
// Exposed as: window.Telemetry

/**
 * Formats a Date object as HH:MM:SS.
 * Used by multiple modules; defined here as the telemetry utility.
 */
function formatTime(date) {
    const h = String(date.getHours()).padStart(2, '0');
    const m = String(date.getMinutes()).padStart(2, '0');
    const s = String(date.getSeconds()).padStart(2, '0');
    return `${h}:${m}:${s}`;
}

/**
 * Updates the live clock display in the header.
 */
function updateClock() {
    const now = new Date();
    document.getElementById('headerClock').textContent = formatTime(now);
}

/**
 * Main telemetry tick — runs every telemetryUpdateMs milliseconds.
 * Applies the active demo mode, accumulates AUC damage, checks spoilage,
 * fires throttled alerts, appends log entries, and refreshes all UI panels.
 */
async function tick() {
    if (appState.isFetchingTelemetry) return;
    appState.isFetchingTelemetry = true;

    try {
        const batch = getCurrentBatch();

        if (batch.isSpoiled && appState.demoMode !== 'reset') {
            updateMetrics();
            updateStatusBanner();
            return;
        }

        // Fetch telemetry reading from the active provider
        const reading = await appState.activeProvider.fetchReading();

        // Cache the raw reading so the IoT Devices panel can display
        // live deviceId, batteryLevel, and signalStrength values.
        appState.lastReading = reading;
        
        // Update batch temperature with the incoming reading
        batch.temp = reading.temperature;

        // Track 24-hour min / max
        batch.tempMin = Math.min(batch.tempMin, batch.temp);
        batch.tempMax = Math.max(batch.tempMax, batch.temp);

        // Accumulate thermal exposure damage (AUC integration step)
        // delta = (temperature - threshold) * 1 second
        if (batch.temp > config.threshold && !batch.isSpoiled) {
            const delta = batch.temp - config.threshold;
            batch.damage += delta; 
            batch.timeAboveThreshold += 1;
        }

        // Recalculate viability
        batch.viability = Math.max(0, 100 - (batch.damage / config.maxDamage) * 100);
        batch.updated = 'Just now';

        // Spoilage check — fires once per crossing the limit
        if (batch.damage >= config.maxDamage && !batch.isSpoiled) {
            batch.isSpoiled = true;
            batch.status = 'compromised';
            if (Date.now() - appState.alertUpdateTime > 2000) {
                createAlert('critical', '🔒 BATCH COMPROMISED', `Exposure limit exceeded for batch ${batch.id}. Digital batch lock activated.`);
                appState.alertUpdateTime = Date.now();
            }
        }

        // Excursion alert — throttled to once every 5 seconds
        if (batch.temp > config.threshold && !batch.isSpoiled && Date.now() - appState.lastExcursionAlertTime > 5000) {
            createAlert('warning', 'Thermal Excursion', `Temperature ${batch.temp.toFixed(1)}°C above threshold (${batch.id})`);
            appState.lastExcursionAlertTime = Date.now();
        }

        // Append log entry — throttled to once every 5 seconds to avoid spam
        if (Date.now() - appState.lastLogUpdate > 5000) {
            const delta = Math.max(0, batch.temp - config.threshold);
            const addedPoints = delta > 0 ? delta : 0;

            batch.logEntries.push({
                timestamp: formatTime(new Date()),
                temp: batch.temp.toFixed(1),
                delta: delta.toFixed(1),
                addedPoints: addedPoints.toFixed(0),
                cumulative: Math.floor(batch.damage),
                status: batch.isSpoiled ? 'Locked' : (delta > 0 ? 'Excursion' : 'Safe')
            });

            if (batch.logEntries.length > 100) batch.logEntries.shift();
            appState.lastLogUpdate = Date.now();
            updateLogTable();
        }

        // Refresh all live UI panels
        updateMetrics();
        updateStatusBanner();
        updateBatchTable();
        updateCharts();
        updateExposureAnalysis();
        updateDevicePanel(); // live battery / signal from cached reading
        if (typeof updateHistoricalAnalyticsUI === 'function') updateHistoricalAnalyticsUI();
        if (typeof updatePredictiveAnalyticsUI === 'function') updatePredictiveAnalyticsUI();
        if (typeof updateAnomalyAlertsUI === 'function') updateAnomalyAlertsUI();
        if (typeof updateDecisionSupportUI === 'function') updateDecisionSupportUI();
        if (typeof updateScenarioControlUI === 'function') updateScenarioControlUI();

        // Slide the 60-point rolling window for the charts
        batch.chartData.push(batch.temp);
        if (batch.chartData.length > 60) batch.chartData.shift();

        batch.aucData.push(batch.damage);
        if (batch.aucData.length > 60) batch.aucData.shift();

    } catch (err) {
        console.error("Telemetry engine error:", err);
        // Handle API failures gracefully and visibly without silently faking data
        if (appState.activeProvider === window.HardwareProvider) {
            if (Date.now() - appState.lastExcursionAlertTime > 10000) {
                createAlert('critical', 'API Disconnected', err.message);
                appState.lastExcursionAlertTime = Date.now();
            }
        }
    } finally {
        appState.isFetchingTelemetry = false;
    }
}

/**
 * Manually triggers a device sync and records the timestamp.
 */
function syncDevice() {
    appState.lastSyncTime = Date.now();
    document.getElementById('lastSyncTime').textContent = 'Just now';
    createAlert('info', 'Device Sync', 'IoT device synchronized successfully');
}

/**
 * Runs a quick sensor diagnostic and posts the result as an info alert.
 */
function testSensor() {
    const batch = getCurrentBatch();
    const testResult = `Sensor test: ${batch.temp.toFixed(1)}°C (${batch.temp <= config.threshold ? 'PASS' : 'WARN'})`;
    createAlert('info', 'Sensor Diagnostics', testResult);
}

window.Telemetry = {
    formatTime,
    updateClock,
    tick,
    syncDevice,
    testSensor
};
