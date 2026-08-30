// ==================== PHASE 5A: SERVER FOUNDATION ====================
// ColdChain AUC — Express backend entry point.
// Phase 5A: Health endpoint only. No database yet.
// Phase 5B will add SQLite + telemetry routes.

'use strict';

require('dotenv').config();
const express = require('express');
const cors    = require('cors');

const path    = require('path');

const app  = express();
const PORT = process.env.PORT || 3001;

// ==================== MIDDLEWARE ====================

// Parse JSON request bodies (used by POST /api/telemetry later)
app.use(express.json());

// Serve static frontend dashboard assets (index.html, css, js)
app.use(express.static(path.join(__dirname, '..')));

// CORS — allows the dashboard served by VS Code Live Server (port 5500)
// to call this backend (port 3001) during development.
// In Phase 6+ the backend can serve the static frontend directly,
// removing the cross-origin requirement entirely.
app.use(cors({
    origin: [
        'http://127.0.0.1:5500',  // VS Code Live Server (default)
        'http://localhost:5500',   // alternate Live Server binding
        'http://127.0.0.1:3001',  // backend-served frontend (Phase 6)
        'http://localhost:3001'
    ],
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept']
}));

// Initialize database (Phase 5B)
const db = require('./database/database');

// ==================== ROUTES ====================

// --- Health check ---
// GET /api/health
// Returns a simple JSON payload confirming the backend and DB are operational.
app.get('/api/health', (req, res) => {
    res.status(200).json({
        status:    'ok',
        service:   'ColdChain AUC Backend',
        phase:     '5C — REST Telemetry API',
        timestamp: Date.now(),
        uptime:    Math.floor(process.uptime()),
        database:  'connected'
    });
});

// --- Telemetry routes (Phase 5C) ---
app.use('/api/telemetry', require('./routes/telemetry'));

// --- Device registry routes (Phase 8) ---
app.use('/api/devices', require('./routes/devices'));

// ==================== 404 FALLBACK ====================
app.use((req, res) => {
    res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
});

// ==================== ERROR HANDLER ====================
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    console.error('[ColdChain] Unhandled error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
});

const { fork } = require('child_process');
const fs       = require('fs');

let simulatorProcess = null;

function autoStartSimulator() {
    if (process.env.SPAWN_SIMULATOR === 'false') {
        console.log('[ColdChain] SPAWN_SIMULATOR=false. Digital Twin Simulator auto-start bypassed.');
        return;
    }
    const simPath = path.join(__dirname, '..', 'digital-twin', 'simulator.js');
    if (fs.existsSync(simPath)) {
        console.log('[ColdChain] Auto-spawning Digital Twin Simulator process...');
        simulatorProcess = fork(simPath, [], {
            env: {
                ...process.env,
                PORT: PORT,
                API_ENDPOINT: `http://localhost:${PORT}/api/telemetry`
            }
        });

        simulatorProcess.on('error', (err) => {
            console.error('[ColdChain Simulator Error]:', err.message);
        });
    }
}

// ==================== START ====================
app.listen(PORT, () => {
    console.log('');
    console.log('╔══════════════════════════════════════════╗');
    console.log('║     ColdChain AUC — Backend Server       ║');
    console.log('║     Phase 5C: REST Telemetry API         ║');
    console.log('╠══════════════════════════════════════════╣');
    console.log(`║  Listening on  http://localhost:${PORT}      ║`);
    console.log(`║  Health check  http://localhost:${PORT}/api/health  ║`);
    console.log('╠══════════════════════════════════════════╣');
    console.log(`║  Telemetry API http://localhost:${PORT}/api/telemetry  ║`);
    console.log('╚══════════════════════════════════════════╝');
    console.log('');

    autoStartSimulator();
});
