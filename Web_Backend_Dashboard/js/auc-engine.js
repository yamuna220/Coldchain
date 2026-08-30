// ==================== AUC ENGINE ====================
// Thermal exposure calculation and viability assessment.
// No DOM access. No dependencies.
// Exposed as: window.AUCEngine

const config = {
    threshold: 8.0,
    maxDamage: 500,
    telemetryUpdateMs: 1000
};

/**
 * Returns the instantaneous exposure delta for a given temperature.
 * Matches the existing formula: max(0, T - threshold)
 */
function calculateExposureDelta(temp) {
    return Math.max(0, temp - config.threshold);
}

/**
 * Returns viability percentage given current damage and max damage.
 */
function calculateViability(damage, maxDamage) {
    return Math.max(0, 100 - (damage / maxDamage) * 100);
}

/**
 * Returns true when accumulated damage meets or exceeds the max damage budget.
 */
function isSpoiledCheck(damage, maxDamage) {
    return damage >= maxDamage;
}

window.AUCEngine = {
    config,
    calculateExposureDelta,
    calculateViability,
    isSpoiledCheck
};
