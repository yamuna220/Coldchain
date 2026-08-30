const http = require('http');

const API_BASE = 'http://localhost:3001';
const DEVICE_ID = 'ESP-001';

function makeRequest(method, path, data = null) {
    return new Promise((resolve, reject) => {
        const url = new URL(`${API_BASE}${path}`);
        const options = {
            method,
            hostname: url.hostname,
            port: url.port,
            path: url.pathname + url.search,
            headers: { 'Accept': 'application/json' }
        };
        if (data) options.headers['Content-Type'] = 'application/json';

        const req = http.request(options, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                let parsed = null;
                try {
                    if (body) parsed = JSON.parse(body);
                } catch (e) {
                    parsed = body;
                }
                resolve({ status: res.statusCode, data: parsed });
            });
        });
        req.on('error', reject);
        if (data) req.write(JSON.stringify(data));
        req.end();
    });
}

(async function () {
    console.log("Setting to RESET...");
    let res = await makeRequest('POST', '/api/telemetry/scenario', { deviceId: DEVICE_ID, scenario: 'RESET' });
    console.log("Reset result:", res.status, res.data);
    await new Promise((r) => setTimeout(r, 1000));
    
    console.log("Getting Action in NORMAL/RESET state:");
    res = await makeRequest('GET', `/api/telemetry/action?deviceId=${DEVICE_ID}`);
    console.log("Action Rec:", res.status, res.data);

    console.log("Triggering POWER OUTAGE...");
    await makeRequest('POST', '/api/telemetry/scenario', { deviceId: DEVICE_ID, scenario: 'POWER_OUTAGE' });
    await new Promise((r) => setTimeout(r, 1000));
    
    res = await makeRequest('GET', `/api/telemetry/action?deviceId=${DEVICE_ID}`);
    console.log("Action Rec after outage:", res.data);

    res = await makeRequest('POST', '/api/telemetry/action', { deviceId: DEVICE_ID, action: 'RESTORE_COOLING' });
    console.log("Direct execute under ASSISTED:", res.status, res.data);

    res = await makeRequest('POST', '/api/telemetry/action/approve', { deviceId: DEVICE_ID, action: 'RESTORE_COOLING' });
    console.log("Approval:", res.status, res.data);

    res = await makeRequest('POST', '/api/telemetry/action', { deviceId: DEVICE_ID, action: 'RESTORE_COOLING' });
    console.log("Execution after approval:", res.status, res.data);
})();
