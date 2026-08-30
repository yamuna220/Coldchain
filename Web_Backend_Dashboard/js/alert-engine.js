// ==================== ALERT ENGINE ====================
// Alert state, creation, DOM rendering, and badge management.
// Dependencies: formatTime (telemetry.js - available at runtime), appState (app.js - available at runtime)
// Exposed as: window.AlertEngine

const alerts = [];

/**
 * Creates a new alert, pushes it to the list, and refreshes the UI.
 */
function createAlert(severity, title, message) {
    const alert = {
        id: Date.now(),
        severity: severity,
        title: title,
        message: message,
        timestamp: formatTime(new Date()),
        batchId: appState.activeBatchId
    };

    alerts.push(alert);
    if (alerts.length > 100) alerts.shift();

    updateAlertsList();
    updateAlertBadge();
}

/**
 * Re-renders the full alerts list in the Alert Center view.
 */
function updateAlertsList() {
    const list = document.getElementById('alertsList');
    if (alerts.length === 0) {
        list.innerHTML = '<p class="text-slate-500 font-alegreya text-center py-8">No active alerts</p>';
        return;
    }

    list.innerHTML = alerts.slice().reverse().map(alert => {
        const iconClass = alert.severity === 'info' ? 'fas fa-info-circle' :
            (alert.severity === 'warning' ? 'fas fa-exclamation-triangle' : 'fas fa-triangle-exclamation');
        const cardClass = `alert-card ${alert.severity}`;

        return `
            <div class="${cardClass}">
                <div class="flex gap-3">
                    <i class="${iconClass}" aria-hidden="true"></i>
                    <div class="flex-1">
                        <p class="alert-card-title">${alert.title}</p>
                        <p class="alert-card-message">${alert.message}</p>
                        <p class="alert-card-time"><span class="font-times">${alert.timestamp}</span> • Batch <span class="font-times">${alert.batchId}</span></p>
                    </div>
                    <button class="text-slate-400 hover:text-slate-600" onclick="removeAlert(${alert.id})" aria-label="Dismiss alert">
                        <i class="fas fa-times" aria-hidden="true"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

/**
 * Removes a single alert by its numeric ID.
 */
function removeAlert(alertId) {
    const idx = alerts.findIndex(a => a.id === alertId);
    if (idx > -1) {
        alerts.splice(idx, 1);
        updateAlertsList();
        updateAlertBadge();
    }
}

/**
 * Clears all alerts.
 */
function clearAlerts() {
    alerts.length = 0;
    updateAlertsList();
    updateAlertBadge();
}

/**
 * Updates the notification bell badge count in the header.
 */
function updateAlertBadge() {
    const badge = document.getElementById('notificationBadge');
    badge.textContent = alerts.length;
    badge.style.display = alerts.length > 0 ? 'flex' : 'none';
}

/**
 * Navigates to the Alert Center view when the bell icon is clicked.
 * setActiveNav is defined in app.js and available as a global at runtime.
 */
function toggleAlertPanel() {
    const alertsView = document.getElementById('view-alerts');
    if (alertsView && alertsView.classList.contains('hidden')) {
        setActiveNav(document.querySelector('.sidebar-link[onclick*="alerts"]'), 'alerts');
    }
}

window.AlertEngine = {
    alerts,
    createAlert,
    updateAlertsList,
    removeAlert,
    clearAlerts,
    updateAlertBadge,
    toggleAlertPanel
};
