// ==================== APP.JS ====================
// Application root: shared state, UI coordination, Chart.js, navigation,
// report exports, and DOMContentLoaded initialization.
// Loaded last — all other modules are already in scope.

// ==================== SHARED APPLICATION STATE ====================
// Single source of truth for cross-module state.
// All modules reference window.appState (or just appState) at runtime.
window.appState = {
    activeProvider: window.HardwareProvider, // Phase 4 provider contract
    activeBatchId: 'A-9041',
    selectedDeviceId: 'ESP-001', // Phase 8 Multi-Device active unit selection
    telemetryInterval: null,
    clockInterval: null,
    demoMode: null,
    lastSyncTime: Date.now(),
    alertUpdateTime: 0,
    lastExcursionAlertTime: 0,
    chartsInitialized: false,
    lastLogUpdate: 0,
    isFetchingTelemetry: false,
    // Caches the last successfully received provider payload so the
    // IoT Devices panel can display live deviceId / battery / signal.
    lastReading: null
};

// ==================== CHART.JS INSTANCES ====================
let tempChart = null;
let aucChart = null;
let sparklineChart = null;

// ==================== UPDATE ALL UI ====================
/**
 * Refreshes every UI panel at once. Called after batch switch, reset, or init.
 */
function updateAllUI() {
    updateMetrics();
    updateStatusBanner();
    updateBatchTable();
    updateLogTable();
    updateExposureAnalysis();
    updateStorageUnitsView();
    updateAlertBadge();
    updateDevicePanel();
    updateDataSourceIndicator();
    updateHistoricalAnalyticsUI();
    updatePredictiveAnalyticsUI();
    updateAnomalyAlertsUI();
    updateDecisionSupportUI();
    updateScenarioControlUI();
    updateFleetIntelligenceUI();
    updateActionEngineUI();
    updateRecoveryUI();
}

// ==================== METRICS UPDATE ====================
/**
 * Updates the Overview hero panel and the four key metric cards.
 */
function updateMetrics() {
    const batch = getCurrentBatch();

    document.getElementById('heroTemp').innerHTML = `<span class="font-times">${batch.temp.toFixed(1)}</span>`;
    document.getElementById('heroTemp').className = batch.temp <= config.threshold ? 'metric-value safe' : 'metric-value critical';

    document.getElementById('metricAuc').innerHTML = `<span class="font-times">${Math.floor(batch.damage)}</span>`;
    const budgetPercent = (batch.damage / config.maxDamage) * 100;
    document.getElementById('metricBudget').innerHTML = `<span class="font-times">${budgetPercent.toFixed(1)}</span>%`;
    document.getElementById('budgetBar').style.width = budgetPercent + '%';

    if (budgetPercent < 33) {
        document.getElementById('budgetBar').style.backgroundColor = '#16805D';
    } else if (budgetPercent < 66) {
        document.getElementById('budgetBar').style.backgroundColor = '#B7791F';
    } else {
        document.getElementById('budgetBar').style.backgroundColor = '#C24141';
    }

    const viabilityText = batch.isSpoiled
        ? 'SPOILED'
        : `<span class="font-times">${batch.viability.toFixed(1)}</span>%`;
    document.getElementById('metricViability').innerHTML = viabilityText;
    document.getElementById('metricViability').className = batch.isSpoiled ? 'metric-value critical' : 'metric-value safe';

    const totalSeconds = Math.floor(batch.timeAboveThreshold);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    document.getElementById('metricTimer').innerHTML =
        `<span class="font-times">${String(hours).padStart(2, '0')}h : ${String(minutes).padStart(2, '0')}m : ${String(seconds).padStart(2, '0')}s</span>`;
}

// ==================== STATUS BANNER ====================
/**
 * Flips the status banner between VIABLE (green) and COMPROMISED (red).
 */
function updateStatusBanner() {
    const batch = getCurrentBatch();
    const banner = document.getElementById('statusBanner');
    const icon = document.getElementById('statusIcon');
    const title = document.getElementById('statusTitle');
    const subtitle = document.getElementById('statusSubtitle');

    if (batch.isSpoiled) {
        banner.className = 'status-banner critical';
        icon.className = 'alert-icon fas fa-triangle-exclamation';
        title.textContent = '🔒 DIGITAL BATCH LOCK: BATCH COMPROMISED - DO NOT USE';
        subtitle.textContent = 'Configured exposure limit exceeded. Batch marked as compromised. Historical thermal damage is irreversible. This is a frontend demonstration lock only.';
    } else {
        banner.className = 'status-banner viable';
        icon.className = 'alert-icon fas fa-circle-check';
        title.textContent = 'BATCH VIABLE - SAFE FOR CLINICAL INJECTION';
        subtitle.textContent = 'Prototype exposure model within safe threshold. Continuous monitoring active.';
    }
}

// ==================== EXPOSURE ANALYSIS ====================
/**
 * Updates the Exposure Analysis panel: breakdown bars, budget remaining,
 * exposure rate, and time-to-critical estimate.
 */
function updateExposureAnalysis() {
    const batch = getCurrentBatch();
    const safeCount = batch.chartData.filter(t => t <= config.threshold).length;
    const warningCount = batch.chartData.filter(t => t > config.threshold && t <= 15).length;
    const criticalCount = batch.chartData.filter(t => t > 15).length;
    const total = batch.chartData.length;

    const safePercent = ((safeCount / total) * 100).toFixed(1);
    const warningPercent = ((warningCount / total) * 100).toFixed(1);
    const criticalPercent = ((criticalCount / total) * 100).toFixed(1);

    document.getElementById('safePercent').textContent = safePercent;
    document.getElementById('warningPercent').textContent = warningPercent;
    document.getElementById('criticalPercent').textContent = criticalPercent;

    document.getElementById('safeBar').style.width = safePercent + '%';
    document.getElementById('warningBar').style.width = warningPercent + '%';
    document.getElementById('criticalBar').style.width = criticalPercent + '%';

    const remainingBudget = Math.max(0, config.maxDamage - batch.damage);
    document.getElementById('budgetRemaining').innerHTML = `<span class="font-times">${remainingBudget.toFixed(0)}</span>`;

    if (batch.temp > config.threshold && batch.damage < config.maxDamage && !batch.isSpoiled) {
        const exposureRate = batch.temp - config.threshold;
        const minsToCompromise = remainingBudget / exposureRate;
        document.getElementById('exposureRate').innerHTML = `<span class="font-times">${exposureRate.toFixed(2)}</span>`;
        document.getElementById('timeToCritical').innerHTML = minsToCompromise < 1000
            ? `<span class="font-times">${minsToCompromise.toFixed(0)}m</span>`
            : `<span class="font-times">∞</span>`;
    } else {
        document.getElementById('exposureRate').innerHTML = `<span class="font-times">0.0</span>`;
        document.getElementById('timeToCritical').innerHTML = `<span class="font-times">∞</span>`;
    }
}

// ==================== CHART INITIALIZATION ====================
/**
 * Initializes all three Chart.js instances when the Temperature History view is first shown.
 * Guard flag appState.chartsInitialized prevents duplicate initialization.
 */
function initCharts() {
    if (appState.chartsInitialized) return;

    try {
        const batch = getCurrentBatch();

        // --- Temperature History Chart ---
        const ctxTemp = document.getElementById('tempChart');
        if (!ctxTemp) return;

        tempChart = new Chart(ctxTemp.getContext('2d'), {
            type: 'line',
            data: {
                labels: Array.from({ length: 60 }, (_, i) => {
                    const d = new Date();
                    d.setSeconds(d.getSeconds() - (60 - i));
                    return formatTime(d);
                }),
                datasets: [{
                    label: 'Temperature (°C)',
                    data: batch.chartData,
                    borderColor: '#277DA1',
                    backgroundColor: 'rgba(39, 125, 161, 0.1)',
                    borderWidth: 2,
                    fill: true,
                    tension: 0.4,
                    pointRadius: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        labels: {
                            color: '#68756F',
                            font: { family: "'Alegreya', serif" }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: '#E5E7EB' },
                        ticks: { color: '#68756F', font: { family: "'Alegreya', serif" } }
                    },
                    y: {
                        min: 0,
                        max: 30,
                        grid: { color: '#E5E7EB' },
                        ticks: {
                            color: '#277DA1',
                            font: { family: "'Times New Roman', serif" }
                        }
                    }
                }
            },
            plugins: [{
                id: 'thresholdLine',
                afterDatasetsDraw(chart) {
                    const { ctx, scales: { y } } = chart;
                    const yPos = y.getPixelForValue(config.threshold);
                    ctx.save();
                    ctx.strokeStyle = '#C24141';
                    ctx.lineWidth = 2;
                    ctx.setLineDash([5, 5]);
                    ctx.beginPath();
                    ctx.moveTo(chart.chartArea.left, yPos);
                    ctx.lineTo(chart.chartArea.right, yPos);
                    ctx.stroke();
                    ctx.restore();
                }
            }]
        });

        // --- AUC Accumulation Chart ---
        const ctxAuc = document.getElementById('aucChart');
        if (ctxAuc) {
            aucChart = new Chart(ctxAuc.getContext('2d'), {
                type: 'line',
                data: {
                    labels: Array.from({ length: 60 }, (_, i) => {
                        const d = new Date();
                        d.setSeconds(d.getSeconds() - (60 - i));
                        return formatTime(d);
                    }),
                    datasets: [{
                        label: 'Prototype Exposure (DM)',
                        data: batch.aucData,
                        borderColor: '#C24141',
                        backgroundColor: 'rgba(194, 65, 65, 0.2)',
                        borderWidth: 2,
                        fill: true,
                        tension: 0.4,
                        pointRadius: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            labels: {
                                color: '#68756F',
                                font: { family: "'Alegreya', serif" }
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: { color: '#E5E7EB' },
                            ticks: { color: '#68756F', font: { family: "'Alegreya', serif" } }
                        },
                        y: {
                            min: 0,
                            max: 550,
                            grid: { color: '#E5E7EB' },
                            ticks: {
                                color: '#C24141',
                                font: { family: "'Times New Roman', serif" }
                            }
                        }
                    }
                }
            });
        }

        // --- 24h Sparkline Chart (Overview hero panel) ---
        const ctxSparkline = document.getElementById('sparklineChart');
        if (ctxSparkline) {
            sparklineChart = new Chart(ctxSparkline.getContext('2d'), {
                type: 'line',
                data: {
                    labels: Array(24).fill(''),
                    datasets: [{
                        data: [3.8, 4.0, 4.1, 4.3, 5.2, 6.8, 9.4, 12.1, 14.2, 12.8, 10.1, 8.5, 6.3, 5.1, 4.8, 4.6, 4.5, 4.4, 4.3, 4.2, 4.1, 4.0, 3.9, 3.8],
                        borderColor: '#176B61',
                        borderWidth: 1.5,
                        fill: false,
                        tension: 0.4,
                        pointRadius: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { display: false },
                        y: { display: false, min: 0, max: 30 }
                    }
                }
            });
        }

        appState.chartsInitialized = true;
    } catch (e) {
        console.error('Chart initialization error:', e);
    }
}

// ==================== CHART UPDATE ====================
/**
 * Slides both live charts forward by one data point on each telemetry tick.
 */
function updateCharts() {
    if (!tempChart || !aucChart) return;

    const batch = getCurrentBatch();

    tempChart.data.labels.shift();
    tempChart.data.labels.push(formatTime(new Date()));
    tempChart.data.datasets[0].data.shift();
    tempChart.data.datasets[0].data.push(batch.temp);
    tempChart.update('none');

    aucChart.data.labels.shift();
    aucChart.data.labels.push(formatTime(new Date()));
    aucChart.data.datasets[0].data.shift();
    aucChart.data.datasets[0].data.push(batch.damage);
    aucChart.update('none');
}

/**
 * Activates the selected time-range pill button on the Temperature History view.
 */
function setChartRange(range, element) {
    document.querySelectorAll('.pill-badge').forEach(btn => btn.classList.remove('active'));
    element.classList.add('active');
    console.log('Chart range set to:', range);
}

// ==================== DEVICE PANEL UPDATE ====================
/**
 * Refreshes the IoT Devices view with live data from the last telemetry reading.
 * Falls back to static defaults when no reading has been received yet.
 * Called after every successful telemetry tick and on full UI refresh.
 */
function updateDevicePanel() {
    const reading = appState.lastReading;

    const isHardware = appState.activeProvider === window.HardwareProvider;

    // Device ID
    const deviceIdEl = document.getElementById('devicePanelId');
    if (deviceIdEl) deviceIdEl.textContent = reading ? reading.deviceId : 'ESP-001';

    // Battery level
    const batteryEl = document.getElementById('devicePanelBattery');
    const batteryBarEl = document.getElementById('devicePanelBatteryBar');
    const batteryLevel = (reading && reading.batteryLevel != null) ? reading.batteryLevel : 86;
    if (batteryEl) batteryEl.textContent = batteryLevel + '%';
    if (batteryBarEl) {
        batteryBarEl.style.width = batteryLevel + '%';
        batteryBarEl.style.backgroundColor =
            batteryLevel > 50 ? '#16805D' : (batteryLevel > 20 ? '#B7791F' : '#C24141');
    }

    // Signal strength
    const signalEl = document.getElementById('devicePanelSignal');
    const signalStrength = (reading && reading.signalStrength != null) ? reading.signalStrength : -48;
    if (signalEl) signalEl.textContent = signalStrength + ' dBm';

    // Connection status — shows 'Disconnected' only for HardwareProvider with no reading
    const statusDotEl = document.getElementById('devicePanelStatusDot');
    const statusTextEl = document.getElementById('devicePanelStatusText');
    const isConnected = !isHardware || reading !== null;
    if (statusDotEl) {
        statusDotEl.style.backgroundColor = isConnected ? '#16AB7A' : '#C24141';
    }
    if (statusTextEl) {
        statusTextEl.textContent = isConnected ? 'Connected' : 'Disconnected';
    }

    // Refresh Digital Twin physical state card (Phase 6)
    refreshDigitalTwinPanel();
}

/**
 * Polls /api/telemetry/scenario and updates the Digital Twin physical state card.
 */
async function refreshDigitalTwinPanel() {
    const badgeEl = document.getElementById('twinScenarioBadge');
    const internalTempEl = document.getElementById('twinInternalTemp');
    const ambientTempEl = document.getElementById('twinAmbientTemp');
    const powerEl = document.getElementById('twinPower');
    const doorEl = document.getElementById('twinDoor');
    const coolingEl = document.getElementById('twinCooling');

    if (!badgeEl) return;

    try {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const res = await fetch(`${apiBase}/api/telemetry/scenario?deviceId=ESP-001`);
        if (!res.ok) return;

        const state = await res.json();
        badgeEl.textContent = `SCENARIO: ${state.scenario || 'NORMAL'}`;

        if (internalTempEl) internalTempEl.textContent = `${(state.internalTemperature || 4.0).toFixed(1)}°C`;
        if (ambientTempEl) ambientTempEl.textContent = `${(state.ambientTemperature || 28.0).toFixed(1)}°C`;
        if (powerEl) {
            powerEl.textContent = state.power || 'ON';
            powerEl.className = `device-health-value font-alegreya ${state.power === 'ON' ? 'text-emerald-700' : 'text-rose-700'}`;
        }
        if (doorEl) {
            doorEl.textContent = state.door || 'CLOSED';
            doorEl.className = `device-health-value font-alegreya ${state.door === 'CLOSED' ? 'text-slate-700' : 'text-amber-700'}`;
        }
        if (coolingEl) {
            coolingEl.textContent = state.coolingStatus || 'NORMAL';
            coolingEl.className = `device-health-value font-alegreya ${state.coolingStatus === 'NORMAL' ? 'text-emerald-700' : 'text-rose-700'}`;
        }
    } catch (e) {
        // Silence poll errors when offline
    }
}

/**
 * Triggers a Digital Twin scenario change from the UI control buttons.
 */
async function setTwinScenario(scenarioName) {
    try {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const res = await fetch(`${apiBase}/api/telemetry/scenario`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scenario: scenarioName, deviceId: 'ESP-001', updatedBy: 'UI' })
        });
        if (res.ok) {
            createAlert('info', 'Digital Twin Scenario', `Scenario changed to ${scenarioName}`);
            refreshDigitalTwinPanel();
        }
    } catch (err) {
        createAlert('critical', 'Digital Twin API Error', 'Could not send scenario command to backend server');
    }
}

// ==================== HISTORICAL TELEMETRY & ANALYTICS (PHASE 7A) ====================
/**
 * Fetches historical analytics summary from backend SQLite API (or falls back to batch memory)
 * and updates the Temperature History view analytics metrics.
 */
async function updateHistoricalAnalyticsUI() {
    const maxTempEl = document.getElementById('histMaxTemp');
    const excursionDurationEl = document.getElementById('histExcursionDuration');
    const recoveryTimeEl = document.getElementById('histRecoveryTime');
    const cumulativeAucEl = document.getElementById('histCumulativeAuc');
    const totalReadingsEl = document.getElementById('histTotalReadings');

    if (!maxTempEl) return;

    try {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const res = await fetch(`${apiBase}/api/telemetry/analytics?deviceId=ESP-001&limit=500`);
        if (res.ok) {
            const data = await res.json();
            maxTempEl.textContent = data.maxTemperature !== null ? `${data.maxTemperature.toFixed(1)}°C` : 'N/A';
            excursionDurationEl.textContent = `${data.excursionDurationSeconds || 0}s`;
            
            if (data.lastRecoveryTime) {
                const recDate = new Date(data.lastRecoveryTime);
                recoveryTimeEl.textContent = `${String(recDate.getHours()).padStart(2, '0')}:${String(recDate.getMinutes()).padStart(2, '0')}:${String(recDate.getSeconds()).padStart(2, '0')}`;
            } else {
                recoveryTimeEl.textContent = 'None';
            }

            cumulativeAucEl.textContent = `${data.cumulativeAuc || 0} DM`;
            totalReadingsEl.textContent = `${data.totalReadings || 0}`;
            return;
        }
    } catch (e) {
        // Silence API connection errors in simulation mode
    }

    // Fallback to active batch runtime metrics when API is offline
    const batch = getCurrentBatch();
    maxTempEl.textContent = `${batch.tempMax.toFixed(1)}°C`;
    excursionDurationEl.textContent = `${Math.floor(batch.timeAboveThreshold)}s`;
    recoveryTimeEl.textContent = batch.timeAboveThreshold > 0 && batch.temp <= config.threshold ? 'Recovered' : 'None';
    cumulativeAucEl.textContent = `${Math.floor(batch.damage)} DM`;
    totalReadingsEl.textContent = `${batch.chartData.length}`;
}

// ==================== PREDICTIVE ANALYTICS (PHASE 7B) ====================
/**
 * Updates the Phase 7B Predictive Thermal Analytics panel UI metrics and forecasting indicators.
 */
async function updatePredictiveAnalyticsUI() {
    const rateEl = document.getElementById('predRateOfChange');
    const temp60sEl = document.getElementById('predTemp60s');
    const timeToThreshEl = document.getElementById('predTimeToThreshold');
    const recoveryTimeEl = document.getElementById('predRecoveryTime');
    const riskBadgeEl = document.getElementById('predRiskBadge');
    const explanationTextEl = document.getElementById('predExplanationText');
    const timeToCriticalEl = document.getElementById('timeToCritical');

    if (!rateEl) return;

    let pred = null;

    try {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const res = await fetch(`${apiBase}/api/telemetry/predictive?deviceId=ESP-001`);
        if (res.ok) {
            pred = await res.json();
        }
    } catch (e) {
        // API offline
    }

    // Fallback predictive engine when running offline simulator
    if (!pred) {
        const batch = getCurrentBatch();
        const dataPoints = batch.chartData || [];
        let dTdt = 0;
        if (dataPoints.length > 5) {
            const latest = dataPoints[dataPoints.length - 1];
            const prev = dataPoints[dataPoints.length - 6];
            dTdt = (latest - prev) / 5;
        }

        const currentTemp = batch.temp;
        const ratePerMin = dTdt * 60;
        const temp60s = currentTemp + ratePerMin;
        
        let timeToThresh = null;
        if (currentTemp > 8.0) timeToThresh = 0;
        else if (dTdt > 0.001) timeToThresh = Math.round((8.0 - currentTemp) / dTdt);

        let recTime = null;
        if (currentTemp > 4.0 && dTdt < -0.001) recTime = Math.round((currentTemp - 4.0) / Math.abs(dTdt));
        else if (currentTemp <= 4.0) recTime = 0;

        const remainingBudget = Math.max(0, 500 - batch.damage);
        let timeToSpoilage = null;
        if (batch.damage >= 500) timeToSpoilage = 0;
        else if (currentTemp > 8.0) timeToSpoilage = Math.round(remainingBudget / (currentTemp - 8.0));

        let risk = 'SAFE';
        let expl = 'Temperature stable within safe operating range (2-8°C)';

        if (batch.damage >= 500) { risk = 'COMPROMISED'; expl = 'Exposure limit exceeded (500 DM). Batch locked.'; }
        else if (currentTemp > 8.0) { risk = 'CRITICAL'; expl = `Active thermal excursion (${currentTemp.toFixed(1)}°C). Cumulative damage accumulating.`; }
        else if (timeToThresh !== null && timeToThresh <= 60) { risk = 'HIGH'; expl = `Warming trend (+${ratePerMin.toFixed(1)}°C/min). Predicted to exceed 8°C in ~${timeToThresh}s.`; }
        else if (dTdt > 0.01) { risk = 'WARNING'; expl = `Temperature rising (+${ratePerMin.toFixed(1)}°C/min). Monitoring thermal trajectory.`; }

        pred = {
            currentTemperature: currentTemp,
            rateOfChangePerMin: Number(ratePerMin.toFixed(2)),
            predictedTemp60s: Number(temp60s.toFixed(1)),
            timeToThresholdSec: timeToThresh,
            estimatedRecoveryTimeSec: recTime,
            timeToSpoilageSec: timeToSpoilage,
            riskLevel: risk,
            riskExplanation: expl
        };
    }

    // Render predictive metrics
    rateEl.textContent = `${pred.rateOfChangePerMin >= 0 ? '+' : ''}${pred.rateOfChangePerMin.toFixed(2)}°C/min`;
    temp60sEl.textContent = `${pred.predictedTemp60s.toFixed(1)}°C`;

    if (pred.timeToThresholdSec === 0) {
        timeToThreshEl.textContent = 'Excursion Active';
        timeToThreshEl.className = 'metric-value font-times text-rose-700';
    } else if (pred.timeToThresholdSec !== null && pred.timeToThresholdSec !== undefined) {
        timeToThreshEl.textContent = `${pred.timeToThresholdSec}s`;
        timeToThreshEl.className = 'metric-value font-times text-amber-700';
    } else {
        timeToThreshEl.textContent = '∞ (Safe)';
        timeToThreshEl.className = 'metric-value font-times text-slate-800';
    }

    if (pred.estimatedRecoveryTimeSec !== null && pred.estimatedRecoveryTimeSec !== undefined) {
        recoveryTimeEl.textContent = `${pred.estimatedRecoveryTimeSec}s`;
    } else {
        recoveryTimeEl.textContent = 'N/A';
    }

    if (explanationTextEl) explanationTextEl.textContent = pred.riskExplanation;

    if (riskBadgeEl) {
        const badgeStyles = {
            SAFE: 'bg-emerald-100 text-emerald-800 border-emerald-300',
            WARNING: 'bg-amber-100 text-amber-800 border-amber-300',
            HIGH: 'bg-orange-100 text-orange-800 border-orange-300',
            CRITICAL: 'bg-rose-100 text-rose-800 border-rose-300 animate-pulse',
            COMPROMISED: 'bg-red-200 text-red-900 border-red-400 font-black'
        };
        riskBadgeEl.className = `status-badge px-4 py-2 text-sm font-bold border rounded-full ${badgeStyles[pred.riskLevel] || badgeStyles.SAFE}`;
        riskBadgeEl.textContent = `${pred.riskLevel} • TRAJECTORY`;
    }

    if (timeToCriticalEl) {
        if (pred.timeToSpoilageSec === 0) {
            timeToCriticalEl.innerHTML = '<span class="font-times text-rose-700">Spoiled (0s)</span>';
        } else if (pred.timeToSpoilageSec !== null && pred.timeToSpoilageSec !== undefined) {
            timeToSpoilageSec = pred.timeToSpoilageSec;
            timeToCriticalEl.innerHTML = `<span class="font-times text-amber-700">${pred.timeToSpoilageSec}s</span>`;
        } else {
            timeToCriticalEl.innerHTML = '<span class="font-times">∞</span>';
        }
    }
}

// ==================== ANOMALY & INTELLIGENT ALERTS (PHASE 7C) ====================
/**
 * Fetches anomaly evaluation and alert records from API (or builds fallback evaluation)
 * and updates the Alert Center view.
 */
async function updateAnomalyAlertsUI() {
    const overallBadgeEl = document.getElementById('anomalyOverallBadge');
    const activeContainerEl = document.getElementById('activeAnomaliesContainer');
    const alertsListEl = document.getElementById('alertsList');

    if (!activeContainerEl) return;

    let evalData = null;
    let alertsData = [];

    try {
        const apiBase = window.API_BASE_URL || 'http://localhost:3001';
        const resEval = await fetch(`${apiBase}/api/telemetry/anomalies?deviceId=ESP-001`);
        if (resEval.ok) evalData = await resEval.json();

        const resAlerts = await fetch(`${apiBase}/api/telemetry/alerts?deviceId=ESP-001&limit=20`);
        if (resAlerts.ok) alertsData = await resAlerts.json();
    } catch (e) {
        // API connection offline
    }

    if (!evalData) {
        // Fallback evaluation for simulation mode
        const batch = getCurrentBatch();
        const temp = batch.temp;
        const anomalies = [];
        let overall = 'SAFE';

        if (batch.damage >= 500) {
            overall = 'COMPROMISED';
            anomalies.push({
                type: 'COMPROMISED_INTEGRITY',
                severity: 'COMPROMISED',
                message: 'Cold-chain integrity has been compromised.',
                explanation: `Cumulative damage (${Math.floor(batch.damage)} DM) has reached 500 DM budget threshold.`,
                recommendation: 'Do NOT administer vaccines. Quarantine batch immediately.',
                value: Math.floor(batch.damage),
                threshold: 500
            });
        } else if (temp > 8.0) {
            overall = temp >= 15.0 ? 'CRITICAL' : 'HIGH';
            anomalies.push({
                type: 'HIGH_TEMPERATURE',
                severity: overall,
                message: 'High temperature excursion detected.',
                explanation: `Internal storage temperature is ${temp.toFixed(1)}°C, exceeding safe upper boundary (8.0°C).`,
                recommendation: 'Check refrigeration operation and verify door seal integrity.',
                value: Number(temp.toFixed(1)),
                threshold: 8.0
            });
        }

        evalData = {
            deviceId: 'ESP-001',
            anomalyDetected: anomalies.length > 0,
            overallSeverity: overall,
            anomalies: anomalies,
            evaluatedAt: Date.now()
        };
    }

    // Render overall risk badge
    if (overallBadgeEl) {
        const badgeStyles = {
            SAFE: 'bg-emerald-100 text-emerald-800 border-emerald-300',
            WARNING: 'bg-amber-100 text-amber-800 border-amber-300',
            HIGH: 'bg-orange-100 text-orange-800 border-orange-300',
            CRITICAL: 'bg-rose-100 text-rose-800 border-rose-300 animate-pulse',
            COMPROMISED: 'bg-red-200 text-red-900 border-red-400 font-black'
        };
        overallBadgeEl.className = `status-badge px-4 py-2 text-sm font-bold border rounded-full ${badgeStyles[evalData.overallSeverity] || badgeStyles.SAFE}`;
        overallBadgeEl.textContent = `${evalData.overallSeverity} • ANOMALY RISK`;
    }

    // Render active anomalies cards
    if (evalData.anomalies.length === 0) {
        activeContainerEl.innerHTML = `
            <div class="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 font-alegreya flex items-center gap-3">
                <i class="fas fa-check-circle text-xl text-emerald-600"></i>
                <div>
                    <p class="font-bold">No Active Thermal Anomalies</p>
                    <p class="text-xs text-emerald-700">All telemetry parameters operating within normal clinical baseline limits.</p>
                </div>
            </div>
        `;
    } else {
        activeContainerEl.innerHTML = evalData.anomalies.map(anom => {
            const severityColors = {
                WARNING: 'border-amber-300 bg-amber-50 text-amber-900',
                HIGH: 'border-orange-300 bg-orange-50 text-orange-900',
                CRITICAL: 'border-rose-300 bg-rose-50 text-rose-900',
                COMPROMISED: 'border-red-400 bg-red-100 text-red-950'
            };
            const style = severityColors[anom.severity] || severityColors.WARNING;

            return `
                <div class="p-4 border rounded-xl shadow-sm ${style} font-alegreya mb-3">
                    <div class="flex items-center justify-between mb-2">
                        <div class="flex items-center gap-2">
                            <span class="px-2 py-0.5 text-xs font-bold font-mono rounded bg-white/70 border border-current">
                                ${anom.type}
                            </span>
                            <span class="font-bold text-base">${anom.message}</span>
                        </div>
                        <span class="text-xs font-bold uppercase tracking-wider">${anom.severity}</span>
                    </div>

                    <div class="grid grid-cols-2 gap-4 text-xs mb-3 py-2 border-y border-current/20">
                        <div>
                            <span class="text-slate-500">Current Value:</span>
                            <span class="font-bold font-times">${anom.value !== null ? anom.value : 'N/A'}</span>
                        </div>
                        <div>
                            <span class="text-slate-500">Threshold:</span>
                            <span class="font-bold font-times">${anom.threshold !== null ? anom.threshold : 'N/A'}</span>
                        </div>
                    </div>

                    <p class="text-sm mb-2"><strong>Explanation:</strong> ${anom.explanation}</p>
                    <p class="text-xs text-slate-700"><strong>Recommendation:</strong> ${anom.recommendation}</p>
                </div>
            `;
        }).join('');
    }

    // Render historical SQLite alerts log
    if (alertsListEl && alertsData.length > 0) {
        alertsListEl.innerHTML = alertsData.map(alert => {
            const isResolved = alert.resolved === 1;
            const timeStr = new Date(alert.timestamp).toLocaleTimeString();
            return `
                <div class="p-3 border border-slate-200 rounded-lg bg-slate-50 flex items-center justify-between text-sm font-alegreya">
                    <div class="flex items-center gap-3">
                        <span class="px-2 py-1 text-xs font-bold rounded ${isResolved ? 'bg-slate-200 text-slate-700' : 'bg-rose-100 text-rose-800'}">
                            ${isResolved ? 'RESOLVED' : 'ACTIVE'}
                        </span>
                        <div>
                            <p class="font-bold text-slate-800">${alert.type} — ${alert.message}</p>
                            <p class="text-xs text-slate-500">${alert.explanation}</p>
                        </div>
                    </div>
                    <div class="text-right text-xs text-slate-400 font-mono">
                        ${timeStr}
                    </div>
                </div>
            `;
        }).join('');
    }
}

// ==================== DECISION SUPPORT ENGINE (PHASE 7D) ====================
/**
 * Fetches decision support and recommendation data from API (or builds fallback)
 * and updates the Decision Support panel in Alert Center.
 */
async function updateDecisionSupportUI() {
    const urgencyBadgeEl      = document.getElementById('decisionUrgencyBadge');
    const levelBadgeEl        = document.getElementById('decisionLevelBadge');
    const primaryActionEl     = document.getElementById('decisionPrimaryAction');
    const explanationEl       = document.getElementById('decisionExplanation');
    const additionalActionsEl = document.getElementById('decisionAdditionalActions');

    const ctxTempEl       = document.getElementById('decisionCtxTemp');
    const ctxVelocityEl   = document.getElementById('decisionCtxVelocity');
    const ctxTimeToThreshEl = document.getElementById('decisionCtxTimeToThresh');
    const ctxAucEl        = document.getElementById('decisionCtxAuc');
    const ctxViabilityEl  = document.getElementById('decisionCtxViability');
    const ctxScenarioEl   = document.getElementById('decisionCtxScenario');

    if (!primaryActionEl) return;

    let decisionData = null;

    try {
        if (window.HardwareProvider && typeof window.HardwareProvider.fetchDecision === 'function') {
            decisionData = await window.HardwareProvider.fetchDecision();
        }
    } catch (e) {
        // API offline
    }

    if (!decisionData) {
        // Fallback decision synthesis for simulation mode
        const batch = getCurrentBatch();
        const temp = batch.temp;
        const damage = batch.damage;
        const viability = typeof getViabilityPercent === 'function' ? getViabilityPercent() : Math.max(0, 100 - (damage / 5)).toFixed(1);

        let decision = 'MONITOR';
        let urgency  = 'LOW';
        let action   = 'Maintain current storage conditions and routine monitoring.';
        let expl     = 'Cold-chain storage parameters are optimal and fully compliant.';
        let addActions = ['Sustain cold-chain thermal stability within 2-8°C clinical limits.'];

        if (damage >= 500) {
            decision = 'INTEGRITY_COMPROMISED';
            urgency  = 'IMMEDIATE';
            action   = 'Cold-chain integrity is compromised. Stop normal distribution/handling and perform the required product integrity assessment.';
            expl     = `Cumulative thermal exposure (${Math.floor(damage)} DM) has reached the 500 DM safety limit.`;
            addActions = ['Quarantine batch immediately.', 'Log breach event in clinical audit ledger.'];
        } else if (temp > 15.0) {
            decision = 'IMMEDIATE_ACTION_REQUIRED';
            urgency  = 'IMMEDIATE';
            action   = 'Immediately assess cold-chain integrity and restrict normal handling until product integrity is evaluated.';
            expl     = `Severe thermal excursion (${temp.toFixed(1)}°C) detected inside storage unit.`;
            addActions = ['Verify refrigeration power state.', 'Check storage door closure seal.'];
        } else if (temp > 8.0) {
            decision = 'ACTION_REQUIRED';
            urgency  = 'HIGH';
            action   = 'Take corrective action to restore the cold-storage temperature.';
            expl     = `Internal temperature is ${temp.toFixed(1)}°C, exceeding safe upper boundary (8.0°C).`;
            addActions = ['Inspect compressor operation.', 'Monitor temperature recovery trajectory.'];
        } else if (temp <= 8.0 && damage > 0) {
            decision = 'MONITOR';
            urgency  = 'LOW';
            action   = 'Continue routine thermal monitoring.';
            expl     = `Temperature has returned to safe range (${temp.toFixed(1)}°C), but accumulated thermal exposure (${Math.floor(damage)} DM) remains.`;
            addActions = ['Verify thermal stability remains between 2.0°C and 8.0°C.'];
        }

        decisionData = {
            deviceId: 'ESP-001',
            overallRisk: temp > 15 ? 'CRITICAL' : temp > 8 ? 'HIGH' : damage >= 500 ? 'COMPROMISED' : 'SAFE',
            decision: decision,
            urgency: urgency,
            primaryAction: action,
            explanation: expl,
            additionalActions: addActions,
            telemetryContext: {
                currentTemperature: temp,
                rateOfChangePerMin: 0.0,
                timeToThresholdSec: null,
                cumulativeAuc: damage,
                remainingBudget: Math.max(0, 500 - damage),
                twinScenario: 'NORMAL'
            }
        };
    }

    // Render decision & urgency badges
    if (levelBadgeEl) {
        const levelStyles = {
            MONITOR: 'bg-emerald-100 text-emerald-800 border-emerald-300',
            ATTENTION_REQUIRED: 'bg-amber-100 text-amber-800 border-amber-300',
            ACTION_REQUIRED: 'bg-orange-100 text-orange-800 border-orange-300',
            IMMEDIATE_ACTION_REQUIRED: 'bg-rose-100 text-rose-800 border-rose-300 animate-pulse',
            INTEGRITY_COMPROMISED: 'bg-red-200 text-red-900 border-red-400 font-black'
        };
        levelBadgeEl.className = `status-badge px-4 py-2 text-sm font-bold border rounded-full ${levelStyles[decisionData.decision] || levelStyles.MONITOR}`;
        levelBadgeEl.textContent = decisionData.decision.replace(/_/g, ' ');
    }

    if (urgencyBadgeEl) {
        const urgencyStyles = {
            LOW: 'bg-slate-100 text-slate-700 border-slate-300',
            MEDIUM: 'bg-amber-100 text-amber-800 border-amber-300',
            HIGH: 'bg-orange-100 text-orange-800 border-orange-300',
            IMMEDIATE: 'bg-rose-100 text-rose-800 border-rose-300 font-bold animate-pulse'
        };
        urgencyBadgeEl.className = `status-badge px-3 py-1 text-xs font-bold border rounded-full ${urgencyStyles[decisionData.urgency] || urgencyStyles.LOW}`;
        urgencyBadgeEl.textContent = `URGENCY: ${decisionData.urgency}`;
    }

    if (primaryActionEl) primaryActionEl.textContent = decisionData.primaryAction;
    if (explanationEl)   explanationEl.textContent = decisionData.explanation;

    if (additionalActionsEl && decisionData.additionalActions) {
        additionalActionsEl.innerHTML = decisionData.additionalActions.map(act => `<li>${act}</li>`).join('');
    }

    // Render real-time context panel values
    const ctx = decisionData.telemetryContext || {};
    const batch = getCurrentBatch();

    if (ctxTempEl) ctxTempEl.textContent = `${(ctx.currentTemperature !== undefined && ctx.currentTemperature !== null ? ctx.currentTemperature : batch.temp).toFixed(1)}°C`;
    if (ctxVelocityEl) ctxVelocityEl.textContent = `${ctx.rateOfChangePerMin !== undefined && ctx.rateOfChangePerMin !== null ? (ctx.rateOfChangePerMin >= 0 ? '+' : '') + ctx.rateOfChangePerMin.toFixed(2) : '0.00'}°C/min`;
    if (ctxTimeToThreshEl) {
        if (ctx.timeToThresholdSec === 0) {
            ctxTimeToThreshEl.textContent = 'Excursion Active';
        } else if (ctx.timeToThresholdSec !== null && ctx.timeToThresholdSec !== undefined) {
            ctxTimeToThreshEl.textContent = `${ctx.timeToThresholdSec}s`;
        } else {
            ctxTimeToThreshEl.textContent = '∞ (Safe)';
        }
    }
    if (ctxAucEl) ctxAucEl.textContent = `${(ctx.cumulativeAuc !== undefined ? ctx.cumulativeAuc : batch.damage).toFixed(1)} DM`;
    if (ctxViabilityEl) {
        const viab = (typeof getViabilityPercent === 'function' ? getViabilityPercent() : Math.max(0, 100 - (batch.damage / 5)).toFixed(1));
        ctxViabilityEl.textContent = `${viab}%`;
        ctxViabilityEl.className = `font-bold font-times ${parseFloat(viab) > 80 ? 'text-emerald-700' : parseFloat(viab) > 0 ? 'text-amber-700' : 'text-rose-700'}`;
    }
    if (ctxScenarioEl) ctxScenarioEl.textContent = (ctx.twinScenario || 'NORMAL').toUpperCase();
}

// ==================== PHASE 8: MULTI-DEVICE FLEET INTELLIGENCE ====================

/**
 * Changes the active unit focus across the application.
 */
function changeActiveDevice(deviceId) {
    if (!deviceId) return;
    appState.selectedDeviceId = deviceId;

    // Sync header dropdown & fleet target select
    const headerSel = document.getElementById('activeDeviceHeaderSelect');
    const fleetSel = document.getElementById('fleetUnitTargetSelect');
    if (headerSel && headerSel.value !== deviceId) headerSel.value = deviceId;
    if (fleetSel && fleetSel.value !== deviceId) fleetSel.value = deviceId;

    // Sync Digital Twin target label
    const label = document.getElementById('twinTargetDeviceLabel');
    if (label) label.textContent = deviceId;

    // Trigger full UI refresh for selected device
    updateAllUI();
    createAlert('info', 'Active Unit Changed', `Switched monitoring focus to device ${deviceId}`);
}

/**
 * Updates the Multi-Device Fleet Intelligence section UI.
 */
async function updateFleetIntelligenceUI() {
    const fleetTableBody = document.getElementById('fleetTableBody');
    if (!fleetTableBody) return;

    let fleetIntel = null;

    try {
        if (appState.activeProvider === window.HardwareProvider && typeof HardwareProvider.fetchFleetIntelligence === 'function') {
            fleetIntel = await HardwareProvider.fetchFleetIntelligence();
        } else {
            // Simulated fleet intelligence for demo mode
            const curBatch = getCurrentBatch();
            const devices = [
                { deviceId: 'ESP-001', unitName: 'Cold Room A', location: 'Main Pharmacy', sensorType: 'DS18B20', status: 'ONLINE', isConnected: true, temperature: curBatch ? curBatch.temp : 4.2, auc: curBatch ? Math.floor(curBatch.damage) : 0, viability: curBatch ? curBatch.viability : 100, thermalVelocity: 0.0, riskLevel: 'SAFE', activeAnomaliesCount: 0, decisionLevel: 'MONITOR', primaryRecommendedAction: 'Monitor cold room baseline conditions.' },
                { deviceId: 'ESP-002', unitName: 'Cold Room B', location: 'Emergency Dept', sensorType: 'DS18B20', status: 'ONLINE', isConnected: true, temperature: 4.8, auc: 5, viability: 99.5, thermalVelocity: 0.05, riskLevel: 'SAFE', activeAnomaliesCount: 0, decisionLevel: 'MONITOR', primaryRecommendedAction: 'Normal operation. Maintain 2-8°C baseline.' },
                { deviceId: 'ESP-003', unitName: 'Container 1', location: 'Transport Fleet #4', sensorType: 'DS18B20', status: 'ONLINE', isConnected: true, temperature: 7.6, auc: 24, viability: 96.0, thermalVelocity: 0.35, riskLevel: 'WARNING', activeAnomaliesCount: 1, decisionLevel: 'CHECK_DOOR', primaryRecommendedAction: 'Inspect door seal and verify transport power connection.' }
            ];
            fleetIntel = {
                totalDevices: 3,
                safeDevices: 2,
                warningDevices: 1,
                highRiskDevices: 0,
                criticalDevices: 0,
                compromisedDevices: 0,
                highestRiskDevice: devices[2],
                fleet: devices
            };
        }
    } catch (err) {
        console.error('[App] Fleet Intelligence fetch error:', err.message);
        return;
    }

    if (!fleetIntel) return;

    // Update fleet counter metrics
    if (document.getElementById('fleetTotalCount')) document.getElementById('fleetTotalCount').textContent = fleetIntel.totalDevices || 0;
    if (document.getElementById('fleetSafeCount')) document.getElementById('fleetSafeCount').textContent = fleetIntel.safeDevices || 0;
    if (document.getElementById('fleetWarningCount')) document.getElementById('fleetWarningCount').textContent = fleetIntel.warningDevices || 0;
    if (document.getElementById('fleetHighRiskCount')) document.getElementById('fleetHighRiskCount').textContent = fleetIntel.highRiskDevices || 0;
    if (document.getElementById('fleetCriticalCount')) document.getElementById('fleetCriticalCount').textContent = fleetIntel.criticalDevices || 0;
    if (document.getElementById('fleetCompromisedCount')) document.getElementById('fleetCompromisedCount').textContent = fleetIntel.compromisedDevices || 0;

    // Update Highest Risk Unit Priority Card
    const topDev = fleetIntel.highestRiskDevice;
    if (topDev) {
        const badgeEl = document.getElementById('highestRiskBadge');
        if (badgeEl) {
            badgeEl.textContent = topDev.riskLevel || 'SAFE';
            badgeEl.className = `px-3 py-1 text-xs font-bold rounded-full font-alegreya ${
                topDev.riskLevel === 'SAFE' ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' :
                topDev.riskLevel === 'WARNING' ? 'bg-amber-100 text-amber-800 border border-amber-300' :
                topDev.riskLevel === 'HIGH' ? 'bg-orange-100 text-orange-800 border border-orange-300' :
                topDev.riskLevel === 'CRITICAL' ? 'bg-rose-100 text-rose-800 border border-rose-300' :
                'bg-purple-100 text-purple-900 border border-purple-300'
            }`;
        }

        if (document.getElementById('highestRiskName')) {
            document.getElementById('highestRiskName').textContent = `${topDev.deviceId} (${topDev.unitName || topDev.location})`;
        }
        if (document.getElementById('highestRiskTemp')) {
            document.getElementById('highestRiskTemp').textContent = topDev.temperature !== null ? `${topDev.temperature.toFixed(1)}°C` : '--';
        }
        if (document.getElementById('highestRiskVelocity')) {
            const vel = topDev.thermalVelocity || 0;
            document.getElementById('highestRiskVelocity').textContent = `${vel >= 0 ? '+' : ''}${vel.toFixed(2)}°C/min`;
        }
        if (document.getElementById('highestRiskAction')) {
            document.getElementById('highestRiskAction').textContent = topDev.primaryRecommendedAction || 'Monitor baseline storage parameters.';
        }
    }

    // Update Active Fleet Alerts Summary list
    const alertsContainer = document.getElementById('fleetAlertsListContainer');
    const fleetAlertsBadge = document.getElementById('fleetActiveAlertsTotal');
    if (alertsContainer) {
        let activeAlertCount = 0;
        let alertHTML = '';

        fleetIntel.fleet.forEach(dev => {
            if (dev.activeAnomalies && dev.activeAnomalies.length > 0) {
                dev.activeAnomalies.forEach(anom => {
                    activeAlertCount++;
                    alertHTML += `
                        <div class="p-2 bg-amber-50 border border-amber-200 rounded flex items-center justify-between">
                            <span class="font-bold text-amber-900">${dev.deviceId} (${dev.unitName}): ${anom.type || anom.code}</span>
                            <span class="text-slate-500 font-mono text-[10px]">${anom.severity || 'WARNING'}</span>
                        </div>
                    `;
                });
            }
        });

        if (fleetAlertsBadge) fleetAlertsBadge.textContent = `${activeAlertCount} Active Alert${activeAlertCount === 1 ? '' : 's'}`;

        if (activeAlertCount === 0) {
            alertsContainer.innerHTML = `<p class="text-slate-500 text-center py-4">All fleet units operating within normal parameters.</p>`;
        } else {
            alertsContainer.innerHTML = alertHTML;
        }
    }

    // Render Fleet Units Table
    if (fleetIntel.fleet && fleetIntel.fleet.length > 0) {
        fleetTableBody.innerHTML = fleetIntel.fleet.map(dev => {
            const isSelected = (appState.selectedDeviceId || 'ESP-001') === dev.deviceId;
            const rowClass = isSelected ? 'bg-teal-50/70 font-semibold' : 'hover:bg-slate-50';

            const riskBadge = `
                <span class="px-2 py-0.5 text-[11px] font-bold rounded-full ${
                    dev.riskLevel === 'SAFE' ? 'bg-emerald-100 text-emerald-800' :
                    dev.riskLevel === 'WARNING' ? 'bg-amber-100 text-amber-800' :
                    dev.riskLevel === 'HIGH' ? 'bg-orange-100 text-orange-800' :
                    dev.riskLevel === 'CRITICAL' ? 'bg-rose-100 text-rose-800' :
                    'bg-purple-100 text-purple-900'
                }">${dev.riskLevel || 'SAFE'}</span>
            `;

            const statusBadge = `
                <span class="px-2 py-0.5 text-[11px] font-bold rounded-full ${
                    dev.status === 'ONLINE' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                }">${dev.status || 'ONLINE'}</span>
            `;

            const tempStr = dev.temperature !== null ? `<span class="font-times font-bold">${dev.temperature.toFixed(1)}°C</span>` : '--';
            const velStr = dev.thermalVelocity !== undefined ? `<span class="font-times">${dev.thermalVelocity >= 0 ? '+' : ''}${dev.thermalVelocity.toFixed(2)}°C/min</span>` : '--';
            const aucStr = dev.auc !== undefined ? Math.floor(dev.auc) : 0;
            const viabilityStr = dev.viability !== undefined ? `${dev.viability.toFixed(1)}%` : '100%';

            return `
                <tr class="border-b border-slate-200 ${rowClass}">
                    <td class="p-3 font-mono font-bold text-slate-800">${dev.deviceId}</td>
                    <td class="p-3 font-bold text-slate-700">${dev.unitName || dev.deviceId}</td>
                    <td class="p-3 text-slate-600">${dev.location || 'Warehouse'}</td>
                    <td class="p-3">${tempStr}</td>
                    <td class="p-3 font-times">${aucStr}</td>
                    <td class="p-3 font-times">${viabilityStr}</td>
                    <td class="p-3">${velStr}</td>
                    <td class="p-3">${riskBadge}</td>
                    <td class="p-3">${statusBadge}</td>
                    <td class="p-3 text-center">
                        <button onclick="changeActiveDevice('${dev.deviceId}')" class="btn ${isSelected ? 'btn-primary bg-teal-700' : 'btn-secondary'} px-2 py-1 text-[11px]">
                            ${isSelected ? 'Active Unit' : 'Inspect Unit'}
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    }
}

// ==================== PHASE 7E: DIGITAL TWIN SCENARIO CONTROL & WHAT-IF SIMULATION ====================

/**
 * Updates the Digital Twin Scenario Control panel, physical state parameters, and scenario history timeline.
 */
async function updateScenarioControlUI() {
    const targetDev = appState.selectedDeviceId || 'ESP-001';
    let scenarioData = {
        scenario: 'NORMAL',
        power: 'ON',
        door: 'CLOSED',
        coolingStatus: 'NORMAL',
        ambientTemperature: 28.0,
        internalTemperature: 4.0
    };

    try {
        if (appState.activeProvider === window.HardwareProvider && typeof HardwareProvider.fetchScenario === 'function') {
            scenarioData = await HardwareProvider.fetchScenario(targetDev);
        } else if (window.SimulatedProvider && typeof SimulatedProvider.getScenario === 'function') {
            scenarioData = SimulatedProvider.getScenario();
        }
    } catch (e) {
        // Fallback to defaults
    }

    // Update badges
    const scenarioBadge = document.getElementById('twinScenarioBadge');
    const powerBadge = document.getElementById('twinPowerBadge');
    const doorBadge = document.getElementById('twinDoorBadge');

    if (scenarioBadge) {
        scenarioBadge.textContent = (scenarioData.scenario || 'NORMAL').toUpperCase();
        scenarioBadge.className = `status-badge px-4 py-2 text-sm font-bold rounded-full ${
            scenarioData.scenario === 'NORMAL' ? 'bg-indigo-100 text-indigo-800 border border-indigo-300' :
            scenarioData.scenario === 'RECOVERY' ? 'bg-teal-100 text-teal-800 border border-teal-300' :
            'bg-rose-100 text-rose-800 border border-rose-300'
        }`;
    }

    if (powerBadge) {
        powerBadge.textContent = `POWER: ${scenarioData.power || 'ON'}`;
        powerBadge.className = `status-badge px-3 py-1 text-xs font-bold rounded-full ${
            scenarioData.power === 'ON' ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-rose-100 text-rose-800 border border-rose-300'
        }`;
    }

    if (doorBadge) {
        doorBadge.textContent = `DOOR: ${scenarioData.door || 'CLOSED'}`;
        doorBadge.className = `status-badge px-3 py-1 text-xs font-bold rounded-full ${
            scenarioData.door === 'CLOSED' ? 'bg-slate-100 text-slate-700 border border-slate-300' : 'bg-amber-100 text-amber-800 border border-amber-300'
        }`;
    }

    // Update metrics
    const intTempEl = document.getElementById('twinStateInternalTemp');
    const ambTempEl = document.getElementById('twinStateAmbientTemp');
    const coolingEl = document.getElementById('twinStateCooling');
    const velEl     = document.getElementById('twinStateVelocity');
    const decEl     = document.getElementById('twinStateDecision');

    const batch = getCurrentBatch();
    const curTemp = scenarioData.internalTemperature !== undefined ? scenarioData.internalTemperature : batch.temp;

    if (intTempEl) intTempEl.textContent = `${curTemp.toFixed(1)}°C`;
    if (ambTempEl) ambTempEl.textContent = `${(scenarioData.ambientTemperature || 28.0).toFixed(1)}°C`;
    if (coolingEl) {
        coolingEl.textContent = scenarioData.coolingStatus || 'NORMAL';
        coolingEl.className = `text-sm font-bold mt-1 ${
            scenarioData.coolingStatus === 'NORMAL' ? 'text-emerald-700' :
            scenarioData.coolingStatus === 'DEGRADED' ? 'text-amber-700' : 'text-rose-700'
        }`;
    }

    // Fetch velocity & decision context for target device
    if (typeof HardwareProvider.fetchDecision === 'function') {
        HardwareProvider.fetchDecision(targetDev).then(dec => {
            if (velEl) velEl.textContent = `${dec.telemetryContext.rateOfChangePerMin >= 0 ? '+' : ''}${dec.telemetryContext.rateOfChangePerMin.toFixed(2)}°C/min`;
            if (decEl) decEl.textContent = dec.decision;
        }).catch(() => {});
    }

    // Fetch scenario history log for target device
    try {
        let history = [];
        if (appState.activeProvider === window.HardwareProvider && typeof HardwareProvider.fetchScenarioHistory === 'function') {
            history = await HardwareProvider.fetchScenarioHistory(15, targetDev);
        }
        renderScenarioTimeline(history);
    } catch (e) {
        // Ignore
    }
}

/**
 * Triggers a Digital Twin scenario via POST /api/telemetry/scenario.
 */
async function setDigitalTwinScenario(scenarioName) {
    const targetDev = appState.selectedDeviceId || 'ESP-001';
    if (scenarioName === 'RESET') {
        if (!confirm(`Reset Digital Twin baseline state for ${targetDev} to 4.0°C (Power ON, Door CLOSED, Cooling NORMAL)?`)) {
            return;
        }
    }

    try {
        if (appState.activeProvider === window.HardwareProvider && typeof HardwareProvider.setScenario === 'function') {
            await HardwareProvider.setScenario(scenarioName, targetDev);
        } else if (window.SimulatedProvider && typeof SimulatedProvider.setScenario === 'function') {
            SimulatedProvider.setScenario(scenarioName);
        } else {
            // Fetch directly
            const apiBase = window.API_BASE_URL || 'http://localhost:3001';
            await fetch(`${apiBase}/api/telemetry/scenario`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ deviceId: targetDev, scenario: scenarioName, updatedBy: 'UI' })
            });
        }

        createAlert('info', `Scenario Set: ${scenarioName}`, `Digital Twin scenario for ${targetDev} updated to ${scenarioName}`);
        updateScenarioControlUI();
        updateAllUI();
    } catch (err) {
        createAlert('danger', 'Scenario Error', err.message || 'Failed to update Digital Twin scenario');
    }
}

/**
 * Runs isolated What-If simulation projection without modifying real database or active telemetry stream.
 */
async function runWhatIfSimulation() {
    const targetDev = appState.selectedDeviceId || 'ESP-001';
    const scenario = document.getElementById('whatifScenarioSelect')?.value || 'POWER_OUTAGE';
    const duration = parseInt(document.getElementById('whatifDurationSelect')?.value, 10) || 10;

    try {
        let res;
        if (appState.activeProvider === window.HardwareProvider && typeof HardwareProvider.evaluateWhatIf === 'function') {
            res = await HardwareProvider.evaluateWhatIf(scenario, duration, targetDev);
        } else {
            const apiBase = window.API_BASE_URL || 'http://localhost:3001';
            const resp = await fetch(`${apiBase}/api/telemetry/whatif`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ deviceId: targetDev, scenario: scenario, durationMinutes: duration })
            });
            res = await resp.json();
        }

        document.getElementById('whatifStartTemp').textContent = `${res.currentTemperature.toFixed(1)}°C`;
        document.getElementById('whatifProjectedTemp').textContent = `${res.projectedTemperature.toFixed(1)}°C`;
        document.getElementById('whatifTimeTo8C').textContent = res.projectedTimeTo8C !== null ? `${res.projectedTimeTo8C}s` : '∞ (Safe)';
        document.getElementById('whatifProjectedAuc').textContent = `${res.projectedTotalAuc} DM (+${res.projectedAddedAuc})`;
        document.getElementById('whatifProjectedRisk').textContent = res.projectedRisk;
        document.getElementById('whatifProjectedDecision').textContent = res.projectedDecision;

    } catch (err) {
        createAlert('warning', 'What-If Simulation', 'Using isolated client-side projection engine.');
    }
}

/**
 * Renders scenario event timeline log from SQLite.
 */
function renderScenarioTimeline(events = []) {
    const container = document.getElementById('scenarioEventsContainer');
    if (!container) return;

    if (!events || events.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-500 font-alegreya text-center py-4">No scenario transition events recorded in SQLite audit log yet.</p>`;
        return;
    }

    container.innerHTML = events.map(evt => {
        const timeStr = new Date(evt.timestamp).toLocaleTimeString();
        const badgeColor = evt.scenario === 'NORMAL' ? 'bg-indigo-100 text-indigo-800' :
                           evt.scenario === 'RECOVERY' ? 'bg-teal-100 text-teal-800' : 'bg-rose-100 text-rose-800';

        return `
            <div class="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between text-xs font-alegreya">
                <div class="flex items-center gap-3">
                    <span class="font-bold font-times text-slate-600">${timeStr}</span>
                    <span class="px-2 py-0.5 font-bold rounded ${badgeColor}">${evt.scenario}</span>
                    <span class="text-slate-500">Source: ${evt.source || 'UI'}</span>
                </div>
                <span class="text-slate-400 font-mono text-[10px]">ID #${evt.id}</span>
            </div>
        `;
    }).join('');
}

// ==================== DATA SOURCE INDICATOR ====================
/**
 * Updates the header telemetry pill to reflect the active data source:
 * "SIMULATION" (SimulatedProvider) or "LIVE API" (HardwareProvider).
 * This makes it visually obvious to judges which provider is active.
 */
function updateDataSourceIndicator() {
    const pillLabel = document.getElementById('telemetrySourceLabel');
    const pillDot = document.getElementById('telemetrySourceDot');
    if (!pillLabel || !pillDot) return;

    const isHardware = appState.activeProvider === window.HardwareProvider;
    if (isHardware) {
        pillLabel.textContent = 'LIVE API • ESP8266 • 1s interval';
        pillDot.style.backgroundColor = '#16AB7A';
    } else {
        pillLabel.textContent = 'SIMULATION • ESP8266 model • 1s interval';
        pillDot.style.backgroundColor = '#277DA1';
    }
}

// ==================== NAVIGATION ====================
/**
 * Switches the active sidebar link and shows the corresponding view panel.
 * Lazily initializes charts when the Temperature History view is first opened.
 */
function setActiveNav(element, viewId) {
    document.querySelectorAll('.sidebar-link').forEach(link => link.classList.remove('active'));
    element.classList.add('active');

    document.querySelectorAll('.view-panel').forEach(panel => panel.classList.add('hidden'));
    const targetView = document.getElementById(`view-${viewId}`);
    if (targetView) {
        targetView.classList.remove('hidden');

        if (viewId === 'history') {
            updateHistoricalAnalyticsUI();
            if (!appState.chartsInitialized) {
                setTimeout(() => initCharts(), 100);
            }
        } else if (viewId === 'exposure') {
            updatePredictiveAnalyticsUI();
        } else if (viewId === 'alerts') {
            updateAnomalyAlertsUI();
            updateDecisionSupportUI();
        } else if (viewId === 'units') {
            updateScenarioControlUI();
            updateActionEngineUI();
            updateActionHistoryUI();
            updateRecoveryUI();
        }
    }

    const titles = {
        overview: { title: 'Cold-Chain Overview',          subtitle: 'Real-time monitoring of storage conditions, thermal exposure and batch integrity' },
        units:    { title: 'Storage Units',                subtitle: 'Manage and configure cold storage infrastructure' },
        batches:  { title: 'Batch Integrity Monitoring',   subtitle: 'Track vaccine and insulin batch thermal exposure' },
        history:  { title: 'Temperature History',          subtitle: 'View historical temperature data and trends' },
        exposure: { title: 'Exposure Analysis',            subtitle: 'Analyze thermal exposure patterns and AUC data' },
        alerts:   { title: 'Alert Center',                 subtitle: 'View system alerts and notifications' },
        devices:  { title: 'IoT Devices',                  subtitle: 'Monitor connected IoT device health and status' },
        reports:  { title: 'Audit Reports',                subtitle: 'Generate and review compliance reports' },
        settings: { title: 'System Settings',              subtitle: 'Configure application and device settings' }
    };

    if (titles[viewId]) {
        document.getElementById('headerTitle').textContent = titles[viewId].title;
        document.getElementById('headerSubtitle').textContent = titles[viewId].subtitle;
    }
}

// ==================== EXPORT FUNCTIONS ====================
/**
 * Downloads a full CSV clinical report for the active batch.
 */
function exportClinicalReport() {
    const batch = getCurrentBatch();
    let csv = 'ColdChain AUC - Clinical Report\n';
    csv += `Report Generated: ${new Date().toISOString()}\n`;
    csv += `Node: KRH-04, Kaveri Rural Health Centre\n\n`;
    csv += `BATCH INFORMATION\n`;
    csv += `Batch ID,${batch.id}\n`;
    csv += `Product,${batch.product}\n`;
    csv += `Storage Unit,${batch.unit}\n`;
    csv += `Status,${batch.isSpoiled ? 'COMPROMISED' : batch.status.toUpperCase()}\n`;
    csv += `Current Temperature,${batch.temp.toFixed(1)}°C\n`;
    csv += `Prototype Exposure,${Math.floor(batch.damage)} DM\n`;
    csv += `Prototype Viability,${batch.viability.toFixed(1)}%\n`;
    csv += `Excursion Duration,${Math.floor(batch.timeAboveThreshold)}s\n\n`;
    csv += `AUDIT TRAIL\n`;
    csv += `Timestamp,Temperature (°C),Delta (°C),Added Damage,Cumulative Damage,Event Status\n`;
    batch.logEntries.forEach(entry => {
        csv += `${entry.timestamp},${entry.temp},${entry.delta},${entry.addedPoints},${entry.cumulative},${entry.status}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `coldchain_report_${batch.id}_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);

    createAlert('info', 'Report Exported', `Clinical report downloaded for batch ${batch.id}`);
}

/** Alias — Batches view "Export CSV Log" button calls this. */
function exportBatchCSV() {
    exportClinicalReport();
}

/**
 * Downloads a full compliance summary covering all batches.
 */
function generateFullReport() {
    const timestamp = new Date().toISOString();
    let csv = `COLDCHAIN AUC - FULL COMPLIANCE REPORT\n`;
    csv += `Generated: ${timestamp}\n`;
    csv += `Node: KRH-04, Kaveri Rural Health Centre\n\n`;
    csv += `BATCH STATUS SUMMARY\n`;
    csv += `Batch ID,Product,Status,Current Temp,Prototype Exposure,Viability,Unit\n`;

    for (const batchId in batches) {
        const b = batches[batchId];
        csv += `${b.id},${b.product},${b.isSpoiled ? 'COMPROMISED' : b.status.toUpperCase()},${b.temp.toFixed(1)},${Math.floor(b.damage)},${b.viability.toFixed(1)}%,${b.unit}\n`;
    }

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `coldchain_compliance_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);

    createAlert('info', 'Compliance Report Generated', 'Full compliance report downloaded');
}

/**
 * Downloads a report containing only excursion events across all batches.
 */
function generateExcursionReport() {
    let csv = `COLDCHAIN AUC - EXCURSION EVENTS REPORT\n`;
    csv += `Generated: ${new Date().toISOString()}\n\n`;

    for (const batchId in batches) {
        const b = batches[batchId];
        const excursions = b.logEntries.filter(e => e.status === 'Excursion');
        if (excursions.length > 0) {
            csv += `\nBATCH: ${b.id} (${b.product})\n`;
            csv += `Timestamp,Temperature,Delta Above Threshold,Damage Points\n`;
            excursions.forEach(e => {
                csv += `${e.timestamp},${e.temp}°C,${e.delta}°C,${e.addedPoints}\n`;
            });
        }
    }

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `coldchain_excursions_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);

    createAlert('info', 'Excursion Report Generated', 'Thermal excursion events report downloaded');
}

/**
 * Downloads a one-line-per-batch summary report covering min/max temps and exposure.
 */
function generateBatchSummary() {
    let csv = `COLDCHAIN AUC - BATCH SUMMARY REPORT\n`;
    csv += `Generated: ${new Date().toISOString()}\n\n`;
    csv += `Batch ID,Product,Status,Unit,Min Temp,Current Temp,Max Temp,Prototype Exposure,Viability,Excursion Time\n`;

    for (const batchId in batches) {
        const b = batches[batchId];
        csv += `${b.id},${b.product},${b.isSpoiled ? 'COMPROMISED' : b.status.toUpperCase()},${b.unit},${b.tempMin.toFixed(1)},${b.temp.toFixed(1)},${b.tempMax.toFixed(1)},${Math.floor(b.damage)},${b.viability.toFixed(1)}%,${Math.floor(b.timeAboveThreshold)}s\n`;
    }

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `coldchain_summary_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);

    createAlert('info', 'Batch Summary Generated', 'Batches summary report downloaded');
}

// ==================== INITIALIZATION ====================
document.addEventListener('DOMContentLoaded', () => {
    // Set initial batch selector value
    document.getElementById('batchSelector').value = appState.activeBatchId;

    // Full initial UI render (includes device panel + data source indicator)
    updateAllUI();
    updateClock();

    // Start the 1-second telemetry loop
    if (appState.telemetryInterval) clearInterval(appState.telemetryInterval);
    appState.telemetryInterval = setInterval(tick, config.telemetryUpdateMs);

    // Start the live clock
    if (appState.clockInterval) clearInterval(appState.clockInterval);
    appState.clockInterval = setInterval(updateClock, 1000);

    // Initialize charts only if the History view is already visible on load
    setTimeout(() => {
        if (!document.getElementById('view-history').classList.contains('hidden')) {
            initCharts();
        }
    }, 500);

    // Expose provider-switching helper in the console for Phase 5 testing:
    //   switchToHardware()  — switches to HardwareProvider
    //   switchToSimulation() — switches back to SimulatedProvider
    window.switchToHardware = function() {
        appState.activeProvider = window.HardwareProvider;
        appState.lastReading = null; // reset stale sim data
        updateDataSourceIndicator();
        updateDevicePanel();
        createAlert('info', 'Data Source Changed', 'Switched to HardwareProvider (REST API)');
        console.log('[ColdChain] Active provider: HardwareProvider');
    };
    window.switchToSimulation = function() {
        appState.activeProvider = window.SimulatedProvider;
        updateDataSourceIndicator();
        createAlert('info', 'Data Source Changed', 'Switched to SimulatedProvider (demo mode)');
        console.log('[ColdChain] Active provider: SimulatedProvider');
    };

    // Escape key closes the batch drawer
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeBatchDrawer();
    });

    console.log('ColdChain AUC application initialized. Provider: SimulatedProvider');
    console.log('To switch providers: switchToHardware() / switchToSimulation()');
});

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    if (appState.telemetryInterval) clearInterval(appState.telemetryInterval);
    if (appState.clockInterval) clearInterval(appState.clockInterval);
});

// ==================== PHASE 9A: ACTION ENGINE UI ====================

const ACTION_RISK_COLORS = {
    SAFE:         'text-emerald-700',
    WARNING:      'text-amber-700',
    HIGH:         'text-orange-700',
    CRITICAL:     'text-rose-700',
    COMPROMISED:  'text-red-900'
};

const ACTION_LABELS = {
    NO_ACTION:          { label: 'NO ACTION',         icon: 'fa-circle-check',     color: 'text-emerald-600' },
    MONITOR:            { label: 'MONITOR',            icon: 'fa-eye',              color: 'text-blue-600' },
    RESTORE_COOLING:    { label: 'RESTORE COOLING',    icon: 'fa-snowflake',        color: 'text-teal-700' },
    CLOSE_DOOR:         { label: 'CLOSE DOOR',         icon: 'fa-door-closed',      color: 'text-amber-700' },
    RESET_TO_NORMAL:    { label: 'RESET TO NORMAL',    icon: 'fa-rotate-left',      color: 'text-slate-700' },
    START_RECOVERY:     { label: 'START RECOVERY',     icon: 'fa-redo',             color: 'text-teal-600' },
    ESCALATE_OPERATOR:  { label: 'ESCALATE OPERATOR',  icon: 'fa-triangle-exclamation', color: 'text-rose-700' }
};

/**
 * Fetches action recommendation from backend and updates the Control & Response UI panel.
 */
async function updateActionEngineUI() {
    if (!window.HardwareProvider) return;

    const actionCard = document.getElementById('actionEngineCard');
    if (!actionCard) return;

    const deviceId = (window.appState && window.appState.selectedDeviceId) || 'ESP-001';

    try {
        const rec = await window.HardwareProvider.fetchAction(deviceId);
        window.appState._lastActionRec = rec;

        // Risk
        const riskEl = document.getElementById('actionCurrentRisk');
        if (riskEl) {
            riskEl.textContent = rec.currentRisk || 'SAFE';
            riskEl.className = `text-lg font-bold ${ACTION_RISK_COLORS[rec.currentRisk] || 'text-slate-800'}`;
        }

        // Decision Level
        const decisionEl = document.getElementById('actionDecisionLevel');
        if (decisionEl) decisionEl.textContent = rec.decisionLevel || 'MONITOR';

        // Recommended Action
        const actionEl = document.getElementById('actionRecommendedAction');
        const actionMeta = ACTION_LABELS[rec.recommendedAction] || { label: rec.recommendedAction, icon: 'fa-question', color: 'text-slate-700' };
        if (actionEl) {
            actionEl.textContent = actionMeta.label;
            actionEl.className = `text-sm font-bold font-mono ${actionMeta.color}`;
        }

        // Reason
        const reasonEl = document.getElementById('actionReason');
        if (reasonEl) reasonEl.textContent = rec.reason || '';

        // Control Mode badge
        const modeBadge = document.getElementById('actionControlModeBadge');
        if (modeBadge) modeBadge.textContent = rec.controlMode || 'ASSISTED';

        // Approval button — show only when action is meaningful & requires approval
        const approvalSection = document.getElementById('actionApprovalSection');
        const needsApproval = rec.requiresApproval &&
                              rec.recommendedAction !== 'NO_ACTION' &&
                              rec.recommendedAction !== 'MONITOR';
        if (approvalSection) {
            approvalSection.classList.toggle('hidden', !needsApproval);
        }

    } catch (err) {
        // Silently degrade — backend may not be running in simulation mode
        console.warn('[ActionEngineUI] fetchAction failed:', err.message);
    }
}

/**
 * Fetches action history from SQLite and renders the audit log table.
 */
async function updateActionHistoryUI() {
    if (!window.HardwareProvider) return;

    const container = document.getElementById('actionHistoryContainer');
    if (!container) return;

    const deviceId = (window.appState && window.appState.selectedDeviceId) || 'ESP-001';

    try {
        const history = await window.HardwareProvider.fetchActionHistory(deviceId, 15);

        if (!history || history.length === 0) {
            container.innerHTML = '<p class="text-slate-500 text-center py-3">No actions recorded yet for this device.</p>';
            return;
        }

        const rows = history.map(rec => {
            const ts = new Date(rec.timestamp).toLocaleTimeString();
            const executedBadge = rec.executed
                ? '<span class="px-1 py-0.5 bg-emerald-100 text-emerald-800 rounded text-xs font-mono">EXEC</span>'
                : '<span class="px-1 py-0.5 bg-slate-100 text-slate-600 rounded text-xs font-mono">PENDING</span>';
            const srcBadge = rec.source === 'OPERATOR'
                ? '<span class="px-1 py-0.5 bg-blue-100 text-blue-800 rounded text-xs">OP</span>'
                : '<span class="px-1 py-0.5 bg-violet-100 text-violet-800 rounded text-xs">SYS</span>';
            const riskColor = ACTION_RISK_COLORS[rec.risk] || 'text-slate-700';
            return `<div class="flex items-center gap-2 p-2 bg-white border border-slate-100 rounded-lg font-mono text-xs hover:bg-slate-50">
                <span class="text-slate-400 w-20 shrink-0">${ts}</span>
                <span class="font-bold text-slate-700 w-20 shrink-0">${rec.deviceId}</span>
                <span class="${riskColor} w-16 shrink-0">${rec.risk}</span>
                <span class="font-bold text-violet-800 flex-1">${rec.action}</span>
                ${executedBadge}
                ${srcBadge}
                <span class="text-slate-500 text-xs truncate max-w-xs" title="${rec.result || ''}">${rec.result || '--'}</span>
            </div>`;
        }).join('');

        container.innerHTML = rows;
    } catch (err) {
        container.innerHTML = '<p class="text-slate-400 text-center py-3">Action history unavailable.</p>';
    }
}

/**
 * PHASE 9B: Fetches the CLOSED-LOOP RECOVERY status and updates the panel.
 */
async function updateRecoveryUI() {
    if (!window.HardwareProvider) return;

    const panel = document.getElementById('recoveryEnginePanel');
    if (!panel) return;

    const deviceId = (window.appState && window.appState.selectedDeviceId) || 'ESP-001';

    try {
        const rec = await window.HardwareProvider.fetchRecoveryStatus(deviceId);

        if (!rec) {
            panel.classList.add('hidden');
            return;
        }
        
        panel.classList.remove('hidden');

        document.getElementById('recId').textContent = rec.recoveryId;
        document.getElementById('recAction').textContent = rec.action;
        document.getElementById('recAttempt').textContent = rec.attempt;

        const trend = (rec.currentVelocity || 0) > 0 ? `+${Number(rec.currentVelocity).toFixed(3)}` : Number(rec.currentVelocity || 0).toFixed(3);
        const trendEl = document.getElementById('recTrend');
        trendEl.textContent = `${trend} °C/s`;
        if (rec.currentVelocity <= 0) trendEl.className = 'text-emerald-700 font-mono font-bold';
        else trendEl.className = 'text-rose-700 font-mono font-bold';

        document.getElementById('recBeforeTemp').textContent = `${Number(rec.previousTemperature || 0).toFixed(1)}°C`;
        document.getElementById('recAfterTemp').textContent = `${Number(rec.currentTemperature || 0).toFixed(1)}°C`;

        const statusBadge = document.getElementById('recStatusBadge');
        statusBadge.textContent = rec.status;
        if (rec.status === 'VERIFIED') statusBadge.className = 'px-2 py-1 bg-emerald-200 text-emerald-800 text-xs font-bold rounded font-mono';
        else if (rec.status === 'ESCALATED') statusBadge.className = 'px-2 py-1 bg-red-200 text-red-800 text-xs font-bold rounded font-mono';
        else if (rec.status === 'OBSERVING') statusBadge.className = 'px-2 py-1 bg-cyan-200 text-cyan-800 text-xs font-bold rounded font-mono animate-pulse';
        else statusBadge.className = 'px-2 py-1 bg-amber-200 text-amber-800 text-xs font-bold rounded font-mono';

        const outcomeBadge = document.getElementById('recOutcomeBadge');
        outcomeBadge.textContent = rec.outcome || 'PENDING';
        if (rec.outcome === 'RECOVERED') outcomeBadge.className = 'text-emerald-700 font-bold';
        else if (rec.outcome === 'ESCALATED' || rec.outcome === 'FAILED') outcomeBadge.className = 'text-rose-700 font-bold';
        else outcomeBadge.className = 'text-amber-600 font-bold';

        document.getElementById('recReason').textContent = rec.reason || '--';

    } catch (err) {
        console.warn('[RecoveryEngineUI] fetchRecoveryStatus failed:', err.message);
    }
}

/**
 * Approve the current recommended action and then execute it via the backend.
 * Called by the "Approve & Execute" button.
 */
async function approveAndExecuteAction() {
    if (!window.HardwareProvider) return;

    const deviceId = (window.appState && window.appState.selectedDeviceId) || 'ESP-001';
    const rec = window.appState && window.appState._lastActionRec;

    if (!rec || !rec.recommendedAction) {
        alert('No recommended action available to execute.');
        return;
    }

    const action = rec.recommendedAction;
    const btn = document.getElementById('btnApproveAction');
    if (btn) { btn.disabled = true; btn.textContent = 'Executing...'; }

    try {
        // Step 1: Approve
        await window.HardwareProvider.approveAction(deviceId, action);

        // Step 2: Execute
        const result = await window.HardwareProvider.executeAction(deviceId, action);

        // Show feedback
        const feedbackPanel = document.getElementById('actionFeedbackPanel');
        if (feedbackPanel) {
            document.getElementById('feedbackDevice').textContent         = result.deviceId  || deviceId;
            document.getElementById('feedbackAction').textContent         = result.action    || action;
            document.getElementById('feedbackPreviousState').textContent  = result.previousState || '--';
            document.getElementById('feedbackNewState').textContent       = result.newState  || '--';
            feedbackPanel.classList.remove('hidden');
            feedbackPanel.classList.add('action-fade-in');
        }

        // Refresh action panel + history
        await updateActionEngineUI();
        await updateActionHistoryUI();
        // Also trigger full scenario state sync
        if (typeof updateScenarioControlUI === 'function') updateScenarioControlUI();

    } catch (err) {
        alert(`Action execution error: ${err.message}`);
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check-circle"></i> Approve &amp; Execute'; }
    }
}
