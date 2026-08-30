// ==================== DEVICES ROUTES ====================
// ColdChain AUC — REST API endpoints for device registry management (Phase 8).

'use strict';

const express      = require('express');
const router       = express.Router();
const fleetService = require('../services/fleet-service');

/**
 * GET /api/devices
 * Returns a list of all registered devices in the fleet.
 */
router.get('/', (req, res) => {
    try {
        const devices = fleetService.getAllDevices();
        res.status(200).json(devices);
    } catch (err) {
        console.error('[Devices API] GET / error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * GET /api/devices/:deviceId
 * Returns details for a specific registered device.
 */
router.get('/:deviceId', (req, res) => {
    try {
        const deviceId = req.params.deviceId;
        const device = fleetService.getDeviceById(deviceId);

        if (!device) {
            return res.status(404).json({ error: `Device ${deviceId} not found` });
        }

        res.status(200).json(device);
    } catch (err) {
        console.error('[Devices API] GET /:deviceId error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

/**
 * POST /api/devices
 * Registers a new device in the fleet registry.
 * Body: { "deviceId": "ESP-004", "unitName": "Cold Room C", "location": "Warehouse East", "sensorType": "DS18B20" }
 */
router.post('/', (req, res) => {
    try {
        const { deviceId, unitName, location, sensorType, status } = req.body || {};

        if (!deviceId || typeof deviceId !== 'string' || deviceId.trim() === '') {
            return res.status(400).json({ error: 'Missing or invalid required field: deviceId' });
        }
        if (!unitName || typeof unitName !== 'string' || unitName.trim() === '') {
            return res.status(400).json({ error: 'Missing or invalid required field: unitName' });
        }
        if (!location || typeof location !== 'string' || location.trim() === '') {
            return res.status(400).json({ error: 'Missing or invalid required field: location' });
        }

        const newDevice = fleetService.registerDevice({
            deviceId,
            unitName,
            location,
            sensorType: sensorType || 'DS18B20',
            status: status || 'ONLINE'
        });

        res.status(201).json(newDevice);
    } catch (err) {
        if (err.message.includes('already registered')) {
            return res.status(400).json({ error: err.message });
        }
        console.error('[Devices API] POST / error:', err.message);
        res.status(500).json({ error: 'Database unavailable' });
    }
});

module.exports = router;
