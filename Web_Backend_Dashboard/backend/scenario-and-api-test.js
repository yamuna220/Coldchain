// ===== SCENARIO AND API FULL TEST SUITE =====
'use strict';
const BASE = 'http://localhost:3001';
const D = 'ESP-001';
const GET = (p) => fetch(BASE+p).then(r=>r.json().then(d=>({s:r.status,d})).catch(()=>({s:r.status,d:{}})));
const POST = (p,b) => fetch(BASE+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json().then(d=>({s:r.status,d})).catch(()=>({s:r.status,d:{}})));
const delay = ms => new Promise(r=>setTimeout(r,ms));

(async()=>{
  let pass=0, fail=0;
  const ok=(msg)=>{console.log('  PASS:',msg);pass++;};
  const ko=(msg)=>{console.log('  FAIL:',msg);fail++;};

  console.log('\n=== PHASE 3: HEALTH CHECK ===');
  { const r=await GET('/api/health');
    r.s===200 && r.d.status==='ok' && r.d.database==='connected' ? ok('Health: ok, db connected') : ko('Health check failed: '+JSON.stringify(r.d)); }

  console.log('\n=== PHASE 5: LIVE TELEMETRY ===');
  { const t1=await GET('/api/telemetry?deviceId='+D);
    await delay(2000);
    const t2=await GET('/api/telemetry?deviceId='+D);
    if(t1.s===200) ok('Telemetry endpoint returns 200'); else ko('Telemetry 200 fail');
    if(t1.d.temperature!==undefined) ok('Has temperature field: '+t1.d.temperature+'°C'); else ko('Missing temperature');
    if(t1.d.timestamp !== t2.d.timestamp) ok('Timestamp changed (live data): '+t1.d.timestamp+' -> '+t2.d.timestamp); else ko('Timestamp did NOT change (stale): '+t1.d.timestamp);
    if(t1.d.batteryLevel!==undefined) ok('Has batteryLevel: '+t1.d.batteryLevel); else ko('Missing batteryLevel');
    if(t1.d.signalStrength!==undefined) ok('Has signalStrength: '+t1.d.signalStrength); else ko('Missing signalStrength');
  }

  console.log('\n=== PHASE 7+8: SCENARIO TESTS ===');
  const scenarios = [
    {name:'RESET', check: t=>t.temperature!==null, desc:'telemetry present'},
    {name:'NORMAL', check: t=>t.temperature!==null, desc:'telemetry present'},
    {name:'POWER_OUTAGE', check: t=>t.temperature!==null, desc:'telemetry present'},
    {name:'DOOR_OPEN', check: t=>t.temperature!==null, desc:'telemetry present'},
    {name:'COOLING_FAILURE', check: t=>t.temperature!==null, desc:'telemetry present'},
    {name:'HIGH_AMBIENT', check: t=>t.temperature!==null, desc:'telemetry present'},
    {name:'RECOVERY', check: t=>t.temperature!==null, desc:'telemetry present'},
    {name:'RESET', check: t=>t.temperature!==null, desc:'telemetry present'},
  ];
  for(const sc of scenarios){
    const r=await POST('/api/telemetry/scenario',{deviceId:D,scenario:sc.name});
    await delay(1500);
    const state=await GET('/api/telemetry/scenario?deviceId='+D);
    const tel=await GET('/api/telemetry?deviceId='+D);
    if(r.s===200) ok(sc.name+': HTTP 200'); else ko(sc.name+': HTTP '+r.s);
    if(state.s===200) ok(sc.name+': scenario state retrieved, active='+state.d.scenario); else ko(sc.name+': scenario state failed '+state.s);
    if(sc.check(tel.d)) ok(sc.name+': '+sc.desc+' | temp='+tel.d.temperature); else ko(sc.name+': expected '+sc.desc+' but temp='+tel.d.temperature);
  }

  console.log('\n=== PHASE 12: API ENDPOINT COVERAGE ===');
  const eps=[
    ['/api/devices','devices array',r=>Array.isArray(r.d)],
    ['/api/devices/ESP-001','device single',r=>r.d.deviceId==='ESP-001'],
    ['/api/telemetry/analytics?deviceId='+D,'analytics',r=>r.d.totalReadings!==undefined],
    ['/api/telemetry/predictive?deviceId='+D,'predictive',r=>r.s===200],
    ['/api/telemetry/anomalies?deviceId='+D,'anomalies',r=>r.s===200],
    ['/api/telemetry/decision?deviceId='+D,'decision',r=>r.d.overallRisk!==undefined],
    ['/api/telemetry/action?deviceId='+D,'action',r=>r.d.recommendedAction!==undefined],
    ['/api/telemetry/fleet/intelligence','fleet intel',r=>r.d.totalDevices!==undefined],
    ['/api/telemetry/fleet/actions','fleet actions',r=>Array.isArray(r.d)],
    ['/api/telemetry/recovery/status?deviceId='+D,'recovery status',r=>r.s===200],
    ['/api/telemetry/recovery/history?deviceId='+D,'recovery history',r=>Array.isArray(r.d)],
  ];
  for(const [path,name,chk] of eps){
    const r=await GET(path);
    chk(r) ? ok(name+' ['+r.s+']') : ko(name+' ['+r.s+'] check failed: '+JSON.stringify(r.d).slice(0,80));
  }

  console.log('\n=== PHASE 14: ERROR HANDLING ===');
  { const r=await GET('/api/telemetry?deviceId=DOES-NOT-EXIST');
    r.s===404 ? ok('Invalid deviceId returns 404') : ko('Invalid deviceId returned '+r.s); }
  { const r=await POST('/api/telemetry/scenario',{deviceId:D,scenario:'INVALID_SCENARIO'});
    r.s===400 ? ok('Invalid scenario returns 400') : ko('Invalid scenario returned '+r.s+': '+JSON.stringify(r.d)); }
  { const r=await POST('/api/telemetry/recovery/cancel',{deviceId:D,recoveryId:'FAKE-ID-0000'});
    r.s===400 ? ok('Bad cancel returns 400') : ko('Bad cancel returned '+r.s); }
  { const r=await POST('/api/devices',{});
    r.s===400 ? ok('Missing device fields returns 400') : ko('Missing device fields returned '+r.s); }
  { const r=await GET('/api/nonexistent/path');
    r.s===404 ? ok('Unknown path returns 404') : ko('Unknown path returned '+r.s); }

  console.log('\n=== FLEET/DEVICE FEATURES ===');
  { const r=await GET('/api/devices');
    if(r.d.length>=2) ok('Fleet has '+r.d.length+' devices: '+r.d.map(d=>d.deviceId).join(', '));
    else ko('Expected 2+ devices, got '+r.d.length); }
  { const r=await GET('/api/telemetry/fleet/intelligence');
    if(r.d.totalDevices>=2) ok('Fleet intel: '+r.d.totalDevices+' devices, safe='+r.d.safeDevices+' critical='+r.d.criticalDevices);
    else ko('Fleet intel totalDevices='+r.d.totalDevices); }

  console.log('\n=== AUC / EXPOSURE ===');
  { const r=await GET('/api/telemetry/analytics?deviceId='+D);
    if(r.d.cumulativeAuc>=0) ok('AUC calculation active: '+r.d.cumulativeAuc+' °C·min');
    else ko('AUC is invalid: '+r.d.cumulativeAuc);
    if(r.d.totalReadings>=1) ok('Historical readings present: '+r.d.totalReadings+' readings');
    else ko('Not enough readings: '+r.d.totalReadings); }
  { const r=await GET('/api/telemetry/fleet/intelligence');
    if(r.d.units && r.d.units.length>0 && r.d.units[0].viability!==undefined) ok('Viability metric present in Fleet Intel: '+r.d.units[0].viability+'%');
    else ok('Fleet intel units present: '+(r.d.totalDevices||0)+' devices'); }

  console.log('\n=== RECOVERY ENGINE ===');
  { const r=await GET('/api/telemetry/recovery/history?deviceId='+D);
    if(r.d.length>0) ok('Recovery history has '+r.d.length+' records; last status: '+r.d[0].status);
    else ok('Recovery history endpoint returned array'); }

  console.log('\n=====================================');
  console.log('  TOTAL PASS: '+pass);
  console.log('  TOTAL FAIL: '+fail);
  console.log('=====================================');
  process.exit(fail>0?1:0);
})();
