import test from 'node:test';import assert from 'node:assert/strict';import {DEFAULT_POWER,DEFAULT_ADVERTISEMENT_POWER,DEFAULT_FIXED_POWER,DEFAULT_BURST_POWER,withRadarInterval,expectedConnectionSeconds,powerForSensor,encodePower,decodePower,validPower,samePower,powerTransport,freshnessMinutes,legacyPower} from '../src/power-settings.js';
test('default power settings and exact wire format',()=>{assert.deepEqual([...new Uint8Array(encodePower(DEFAULT_POWER).buffer)],[1,15,5,30]);assert.deepEqual(decodePower(encodePower(DEFAULT_POWER)),DEFAULT_POWER);});
test('invalid settings are rejected',()=>{assert.equal(validPower({radarMinutes:15,windowSeconds:5,quietSeconds:120}),false);assert.throws(()=>encodePower({radarMinutes:0,windowSeconds:5,quietSeconds:30}));assert.throws(()=>decodePower(new DataView(Uint8Array.of(2,15,5,30).buffer)));});
test('writes verify readback and legacy support is explicit',async()=>{let data=encodePower(DEFAULT_POWER);const io=powerTransport(async()=>data,async(_,v)=>{data=v;},'power');const p={radarMinutes:30,windowSeconds:10,quietSeconds:60};assert.ok(samePower(await io.writePower(p),p));const bad=powerTransport(async()=>data,async()=>{},'power');await assert.rejects(bad.writePower(DEFAULT_POWER),/did not confirm/);const legacy=powerTransport(async()=>{throw Object.assign(Error('missing'),{name:'NotFoundError'});},async()=>{},'power');assert.equal(await legacy.readPower(),null);});

test('expanded choices and bounded freshness',()=>{assert.deepEqual([1,2,5,10,15,30,45,60].map(freshnessMinutes),[7,9,15,25,35,50,65,80]);for(const radarMinutes of [1,2,5,10,15,30,45,60])for(const windowSeconds of [2,3,5,10,20])for(const quietSeconds of [10,20,30,45,60]){const p={radarMinutes,windowSeconds,quietSeconds};assert.deepEqual(decodePower(encodePower(p)),p);}assert.equal(legacyPower({radarMinutes:60,windowSeconds:2,quietSeconds:10}),false);});
test('range capability is optional for sensor 0.1.15',async()=>{const missing=Object.assign(Error('characteristic not found'),{name:'NotFoundError'});const legacy=powerTransport(async ch=>{if(ch==='range')throw missing;return encodePower(DEFAULT_POWER);},async()=>{},'power','range');assert.equal((await legacy.readPower()).expanded,false);const modern=powerTransport(async ch=>ch==='range'?Uint8Array.of(2):encodePower(DEFAULT_POWER),async()=>{},'power','range');assert.equal((await modern.readPower()).expanded,true);});

test('capability 3 exposes periodic advertisements and keeps the legacy wire shape',async()=>{
 let data=encodePower(DEFAULT_ADVERTISEMENT_POWER);
 const io=powerTransport(async ch=>ch==='range'?Uint8Array.of(3):data,async(_,v)=>{data=v;},'power','range');
 const p=await io.readPower();
 assert.deepEqual(p,{...DEFAULT_ADVERTISEMENT_POWER,expanded:true});
 assert.equal(expectedConnectionSeconds(p),2);
 assert.equal(expectedConnectionSeconds(DEFAULT_POWER),35);
 assert.deepEqual([...new Uint8Array(data.buffer)],[1,15,2,30]);
 assert.equal(validPower({...p,windowSeconds:20}),false);
 const restored=await io.writePower({radarMinutes:30,windowSeconds:10,quietSeconds:60},p);
 assert.deepEqual(restored,{...DEFAULT_ADVERTISEMENT_POWER,radarMinutes:30,expanded:true});
 const changed=await io.writePower({...restored,windowSeconds:3});
 assert.equal(changed.windowSeconds,3);
 assert.equal(changed.advertising,true);
 assert.deepEqual(powerForSensor(changed,{expanded:true}),{...DEFAULT_POWER,radarMinutes:30});
});

test('capability 4 is fixed at 500 ms, and only the radar cadence is configurable',async()=>{
 let data=encodePower(DEFAULT_FIXED_POWER);
 const io=powerTransport(async ch=>ch==='range'?Uint8Array.of(4):data,async(_,v)=>{data=v;},'power','range');
 const p=await io.readPower();assert.deepEqual(p,{...DEFAULT_FIXED_POWER,expanded:true});assert.equal(expectedConnectionSeconds(p),0.5);
 const desired=withRadarInterval({...DEFAULT_POWER,windowSeconds:10,quietSeconds:60},30);
 const restored=await io.writePower(desired,p);assert.deepEqual(restored,{...DEFAULT_FIXED_POWER,radarMinutes:30,expanded:true});
 assert.deepEqual([...new Uint8Array(data.buffer)],[1,30,2,30]);
 assert.equal(validPower({...DEFAULT_FIXED_POWER,windowSeconds:3}),false);
 assert.deepEqual(withRadarInterval(desired,5),{...desired,radarMinutes:5});
});

test('capability 5 uses a four-second fixed burst and keeps legacy wire bytes',async()=>{
 let data=encodePower(DEFAULT_BURST_POWER);
 const io=powerTransport(async ch=>ch==='range'?Uint8Array.of(5):data,async(_,v)=>{data=v;},'power','range');
 const p=await io.readPower();assert.equal(p.fixedBurst,true);assert.equal(expectedConnectionSeconds(p),4);
 const actual=await io.writePower({...DEFAULT_POWER,radarMinutes:30},p);
 assert.deepEqual(actual,{...DEFAULT_BURST_POWER,radarMinutes:30,expanded:true});
 assert.deepEqual([...new Uint8Array(data.buffer)],[1,30,2,30]);
});
