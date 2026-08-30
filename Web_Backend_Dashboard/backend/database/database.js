// ==================== DATABASE INITIALIZATION ====================
// ColdChain AUC — SQLite database module.
// Uses better-sqlite3 for synchronous, high-performance local storage.

'use strict';

const fs     = require('fs');
const path   = require('path');
const Database = require('better-sqlite3');

const dbDir  = process.env.DB_DIR || path.join(__dirname);
const dbFile = process.env.DB_PATH || path.join(dbDir, 'coldchain.db');
const schemaFile = path.join(__dirname, 'schema.sql');

// Ensure database directory exists
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
}

// Open or create SQLite database
const db = new Database(dbFile, { verbose: null });

// Enable WAL mode for better concurrency performance
db.pragma('journal_mode = WAL');

// Execute schema file to create tables and indexes if they don't exist
const schemaSql = fs.readFileSync(schemaFile, 'utf8');
db.exec(schemaSql);

// Seed default fleet devices if table is empty
const countStmt = db.prepare('SELECT COUNT(*) as count FROM devices');
const { count } = countStmt.get();

if (count === 0) {
    const insertDevice = db.prepare(`
        INSERT INTO devices (deviceId, unitName, location, sensorType, status)
        VALUES (?, ?, ?, ?, ?)
    `);
    
    db.transaction(() => {
        insertDevice.run('ESP-001', 'Cold Room A', 'Warehouse North', 'DS18B20', 'ONLINE');
        insertDevice.run('ESP-002', 'Cold Room B', 'Warehouse South', 'DS18B20', 'ONLINE');
        insertDevice.run('ESP-003', 'Transport Container 1', 'Transit', 'DS18B20', 'ONLINE');
    })();
    console.log('[ColdChain DB] Seeded 3 default fleet devices (ESP-001, ESP-002, ESP-003)');
}

console.log('[ColdChain DB] SQLite database initialized:', dbFile);

module.exports = db;
