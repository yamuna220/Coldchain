// ==================== DEMO ====================
// Hackathon demo simulation modes for hardware telemetry presentation.
// Dependencies (resolved at runtime): appState, getCurrentBatch, config,
//   createAlert, formatTime, updateAllUI — all globals from other modules.
// Exposed as: window.Demo

/**
 * Instantly snaps temperature back to normal cold-chain range (4°C).
 * Clears itself after one tick.
 */
function demoNormal() {
    if (getCurrentBatch().isSpoiled) return;
    appState.demoMode = 'normal';
    setTimeout(() => { appState.demoMode = null; }, 1000);
}

/**
 * Starts a gradual warm-water excursion (+0.5°C per tick, up to 25°C).
 */
function demoWarmExcursion() {
    if (getCurrentBatch().isSpoiled) return;
    appState.demoMode = 'warm';
}

/**
 * Simulates a power outage — temperature rises +1°C per tick, up to 25°C.
 */
function demoPowerOutage() {
    if (getCurrentBatch().isSpoiled) return;
    appState.demoMode = 'outage';
}

/**
 * Starts gradual temperature recovery (–0.5°C per tick, down to 4°C).
 * Stays active until the batch temperature actually reaches 4°C,
 * rather than clearing on a fixed 3-second timeout that is always too short.
 */
function demoRecoverTemp() {
    appState.demoMode = 'recover';

    // Poll every second and clear the mode only once temp has reached 4°C.
    const recoverCheck = setInterval(() => {
        const batch = getCurrentBatch();
        if (batch.temp <= 4.0 || appState.demoMode !== 'recover') {
            appState.demoMode = null;
            clearInterval(recoverCheck);
        }
    }, 1000);
}

/**
 * Instantly triggers a critical spoilage state for presentation purposes.
 */
function demoTriggerCritical() {
    const batch = getCurrentBatch();
    appState.demoMode = 'critical';
    batch.temp = 25.0;
    batch.damage = config.maxDamage + 50;
    batch.isSpoiled = true;
    batch.status = 'compromised';
    createAlert('critical', '🔒 BATCH COMPROMISED', `Batch ${batch.id} exposure limit exceeded. Digital batch lock activated.`);
    setTimeout(() => { appState.demoMode = null; }, 1000);
}

/**
 * Resets the active batch to its initial safe state for another demo run.
 * Calls updateAllUI() (app.js) to refresh all panels after reset.
 */
function demoResetState() {
    const batch = getCurrentBatch();
    batch.temp = batch.id === 'A-9041' ? 4.2 : (batch.id === 'B-1088' ? 4.5 : 4.2);
    batch.damage = batch.id === 'A-9041' ? 14 : (batch.id === 'B-1088' ? 28 : 14);
    batch.viability = batch.id === 'A-9041' ? 97.2 : (batch.id === 'B-1088' ? 94.4 : 97.0);
    batch.isSpoiled = false;
    batch.timeAboveThreshold = 0;
    batch.status = 'safe';
    batch.chartData = Array(60).fill(batch.temp);
    batch.aucData = Array(60).fill(batch.damage);
    batch.logEntries = [{
        timestamp: formatTime(new Date()),
        temp: batch.temp,
        delta: 0,
        addedPoints: 0,
        cumulative: Math.floor(batch.damage),
        status: 'Safe'
    }];
    appState.demoMode = null;
    createAlert('info', 'Demo Reset', `Batch ${batch.id} reset to initial safe state`);
    updateAllUI();
}

window.Demo = {
    demoNormal,
    demoWarmExcursion,
    demoPowerOutage,
    demoRecoverTemp,
    demoTriggerCritical,
    demoResetState
};
