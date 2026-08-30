// ==================== BATCH MANAGER ====================
// Batch state, lifecycle, selection, table rendering, drawer, and CSV export.
// Dependencies: config (auc-engine.js), createAlert (alert-engine.js), appState (app.js) — all at runtime.
// Exposed as: window.BatchManager

const batches = {
    'A-9041': {
        id: 'A-9041',
        name: 'Batch #A-9041 (Insulin)',
        product: 'Insulin (Lantus)',
        unit: 'Unit-01',
        temp: 4.2,
        tempMin: 3.8,
        tempMax: 4.2,
        damage: 14,
        viability: 97.2,
        isSpoiled: false,
        timeAboveThreshold: 0,
        status: 'safe',
        updated: 'Just now',
        chartData: Array(60).fill(4.2),
        aucData: Array(60).fill(14),
        logEntries: [{
            timestamp: '22:04:15',
            temp: 4.2,
            delta: 0,
            addedPoints: 0,
            cumulative: 14,
            status: 'Safe'
        }]
    },
    'B-1088': {
        id: 'B-1088',
        name: 'Batch #B-1088 (MMR Vaccine)',
        product: 'MMR Vaccine',
        unit: 'Unit-01',
        temp: 4.5,
        tempMin: 4.0,
        tempMax: 4.5,
        damage: 28,
        viability: 94.4,
        isSpoiled: false,
        timeAboveThreshold: 0,
        status: 'safe',
        updated: 'Just now',
        chartData: Array(60).fill(4.5),
        aucData: Array(60).fill(28),
        logEntries: [{
            timestamp: '22:04:15',
            temp: 4.5,
            delta: 0,
            addedPoints: 0,
            cumulative: 28,
            status: 'Safe'
        }]
    },
    'C-3302': {
        id: 'C-3302',
        name: 'Batch #C-3302 (Polio Vaccine)',
        product: 'Polio Vaccine',
        unit: 'Unit-02',
        temp: 12.3,
        tempMin: 4.0,
        tempMax: 12.3,
        damage: 187,
        viability: 62.6,
        isSpoiled: false,
        timeAboveThreshold: 45,
        status: 'excursion',
        updated: 'Just now',
        chartData: Array(60).fill(4.2).map((v, i) => i < 30 ? 4.2 : 8.0 + (i - 30) * 0.2),
        aucData: Array(60).fill(0).map((v, i) => i < 30 ? 0 : (i - 30) * 6),
        logEntries: [{
            timestamp: '22:04:15',
            temp: 12.3,
            delta: 4.3,
            addedPoints: 4.3,
            cumulative: 187,
            status: 'Excursion'
        }]
    }
};

/**
 * Returns the batch object for the currently active batch ID.
 */
function getCurrentBatch() {
    return batches[appState.activeBatchId];
}

/**
 * Switches the active batch and resets the demo state.
 * Calls demoResetState() (demo.js) and updateAllUI() (app.js) at runtime.
 */
function switchBatch(batchId) {
    if (batches[batchId]) {
        appState.activeBatchId = batchId;
        demoResetState();
        updateAllUI();
        console.log(`Switched to batch: ${batchId}`);
    }
}

/**
 * Re-renders the batch integrity table, respecting the active filter tab.
 */
function updateBatchTable() {
    const tbody = document.getElementById('batchTableBody');
    const filterValue = document.querySelector('.filter-tab.active')?.textContent || 'All Batches';
    tbody.innerHTML = '';

    for (const batchId in batches) {
        const batch = batches[batchId];

        if (filterValue === 'Safe' && batch.status !== 'safe') continue;
        if (filterValue === 'Excursion / Warning' && batch.status !== 'excursion') continue;
        if (filterValue === 'Compromised' && !batch.isSpoiled) continue;

        const row = document.createElement('tr');
        const statusBadgeClass = batch.isSpoiled ? 'badge-critical' :
            (batch.status === 'safe' ? 'badge-safe' : 'badge-warning');
        const statusText = batch.isSpoiled ? 'COMPROMISED' : batch.status.toUpperCase();

        row.innerHTML = `
            <td><span class="font-times">${batch.id}</span></td>
            <td>${batch.product}</td>
            <td>${batch.unit}</td>
            <td><span class="font-times">${batch.temp.toFixed(1)}</span></td>
            <td><span class="font-times">${Math.floor(batch.damage)}</span></td>
            <td><span class="font-times">${batch.viability.toFixed(1)}%</span></td>
            <td><span class="badge ${statusBadgeClass}">${statusText}</span></td>
            <td>${batch.updated}</td>
            <td><button class="btn btn-outline text-xs" onclick="openBatchDrawer('${batch.id}')"><i class="fas fa-chevron-right"></i></button></td>
        `;
        tbody.appendChild(row);
    }
}

/**
 * Opens the side drawer with full details and event timeline for a batch.
 */
function openBatchDrawer(batchId) {
    const batch = batches[batchId];
    if (!batch) return;

    const statusBadgeClass = batch.isSpoiled ? 'badge-critical' :
        (batch.status === 'safe' ? 'badge-safe' : 'badge-warning');

    const content = `
        <div class="space-y-4 font-alegreya">
            <div>
                <p class="text-xs font-bold text-slate-500 uppercase">Batch ID</p>
                <p class="text-lg font-bold text-slate-800"><span class="font-times">${batch.id}</span></p>
            </div>
            <div>
                <p class="text-xs font-bold text-slate-500 uppercase">Product</p>
                <p class="text-sm text-slate-800">${batch.product}</p>
            </div>
            <div>
                <p class="text-xs font-bold text-slate-500 uppercase">Storage Unit</p>
                <p class="text-sm text-slate-800">${batch.unit}</p>
            </div>
            <div>
                <p class="text-xs font-bold text-slate-500 uppercase">Current Temperature</p>
                <p class="text-lg font-bold text-slate-800"><span class="font-times">${batch.temp.toFixed(1)}</span>°C</p>
            </div>
            <div>
                <p class="text-xs font-bold text-slate-500 uppercase">Prototype Exposure (AUC)</p>
                <p class="text-lg font-bold text-slate-800"><span class="font-times">${Math.floor(batch.damage)}</span> DM</p>
            </div>
            <div>
                <p class="text-xs font-bold text-slate-500 uppercase">Prototype Viability Index</p>
                <p class="text-lg font-bold text-slate-800"><span class="font-times">${batch.viability.toFixed(1)}</span>%</p>
            </div>
            <div>
                <p class="text-xs font-bold text-slate-500 uppercase">Status</p>
                <span class="badge ${statusBadgeClass}">${batch.isSpoiled ? 'COMPROMISED' : batch.status.toUpperCase()}</span>
            </div>
            <div class="pt-4 border-t border-slate-200">
                <h4 class="font-bold text-slate-800 mb-3">Recent Events</h4>
                <div class="timeline">
                    ${batch.logEntries.slice(-5).reverse().map((entry) => {
                        const entryClass = entry.status === 'Safe' ? 'safe' :
                            (entry.status === 'Excursion' ? 'warning' : 'critical');
                        return `
                            <div class="timeline-item ${entryClass}">
                                <div class="timeline-dot"></div>
                                <p class="text-sm font-bold text-slate-800"><span class="font-times">${entry.timestamp}</span> — <span class="font-times">${entry.temp}°C</span></p>
                                <p class="text-xs text-slate-500">${entry.status} (${entry.addedPoints > 0 ? '+' : ''}${entry.addedPoints} pts)</p>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
            <div class="pt-4 border-t border-slate-200 flex gap-2">
                <button class="btn btn-primary text-xs w-1/2" onclick="exportBatchPDF('${batch.id}')">
                    <i class="fas fa-file-csv"></i>
                    Export CSV
                </button>
                <button class="btn btn-secondary text-xs w-1/2" onclick="closeBatchDrawer()">
                    <i class="fas fa-times"></i>
                    Close
                </button>
            </div>
        </div>
    `;
    document.getElementById('drawerContent').innerHTML = content;
    document.getElementById('batchDrawer').classList.add('active');
    document.getElementById('drawerOverlay').classList.add('active');
}

/**
 * Closes the batch detail drawer.
 */
function closeBatchDrawer() {
    document.getElementById('batchDrawer').classList.remove('active');
    document.getElementById('drawerOverlay').classList.remove('active');
}

/**
 * Exports a single batch's audit log as a CSV download.
 */
function exportBatchPDF(batchId) {
    const batch = batches[batchId];
    if (!batch) return;

    let csv = `Batch ID,Product,Unit,Status,Export Date\n`;
    csv += `${batch.id},${batch.product},${batch.unit},${batch.isSpoiled ? 'COMPROMISED' : batch.status.toUpperCase()},${new Date().toISOString()}\n\n`;
    csv += `Timestamp,Temperature (°C),Delta (°C),Added Damage,Cumulative Damage,Event Status\n`;
    batch.logEntries.forEach(entry => {
        csv += `${entry.timestamp},${entry.temp},${entry.delta},${entry.addedPoints},${entry.cumulative},${entry.status}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `coldchain_batch_${batch.id}_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);

    createAlert('info', `CSV exported for batch ${batch.id}`, 'Batch export successful');
    closeBatchDrawer();
}

/**
 * Activates a filter tab and re-renders the batch table.
 */
function setBatchFilter(filter, element) {
    document.querySelectorAll('.filter-tab').forEach(tab => tab.classList.remove('active'));
    element.classList.add('active');
    updateBatchTable();
}

/**
 * Hides batch table rows that don't match the search query.
 */
function filterBatches(query) {
    const rows = document.querySelectorAll('#batchTableBody tr');
    rows.forEach(row => {
        const text = row.textContent.toLowerCase();
        row.style.display = text.includes(query.toLowerCase()) ? '' : 'none';
    });
}

/**
 * Re-renders the thermal excursion log table (last 30 entries, newest first).
 */
function updateLogTable() {
    const batch = getCurrentBatch();
    const logBody = document.getElementById('logBody');
    logBody.innerHTML = '';
    batch.logEntries.slice(-30).reverse().forEach(entry => {
        const badgeClass = entry.status === 'Safe' ? 'badge-safe' :
            (entry.status === 'Excursion' ? 'badge-warning' : 'badge-critical');
        const row = document.createElement('tr');
        row.innerHTML = `
            <td><span class="font-times">${entry.timestamp}</span></td>
            <td><span class="font-times">${entry.temp}</span></td>
            <td><span class="font-times">${entry.delta}</span></td>
            <td><span class="font-times">${entry.addedPoints}</span></td>
            <td><span class="font-times">${entry.cumulative}</span></td>
            <td><span class="badge ${badgeClass}">${entry.status.toUpperCase()}</span></td>
        `;
        logBody.appendChild(row);
    });
}

/**
 * Updates the current temperature display in the Storage Units view.
 */
function updateStorageUnitsView() {
    const batchA = batches['A-9041'];
    const batchC = batches['C-3302'];

    const u1 = document.getElementById('unit01Temp'); if (u1) u1.textContent = `${batchA.temp.toFixed(1)}°C`;
    const u2 = document.getElementById('unit02Temp'); if (u2) u2.textContent = `${batchC.temp.toFixed(1)}°C`;
}

window.BatchManager = {
    batches,
    getCurrentBatch,
    switchBatch,
    updateBatchTable,
    openBatchDrawer,
    closeBatchDrawer,
    exportBatchPDF,
    setBatchFilter,
    filterBatches,
    updateLogTable,
    updateStorageUnitsView
};
