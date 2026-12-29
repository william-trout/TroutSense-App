import test from 'node:test';import assert from 'node:assert/strict';
import {hex} from '../src/smp.js';
import {requestFirmwareRestart,reconnectFirmware,verifyRadar,verifyAndConfirmFirmware} from '../src/firmware-update.js';
const hash=new Uint8Array(32).fill(7),other=new Uint8Array(32).fill(8);
const active=(h=hash,confirmed=false)=>({slot:0,active:true,bootable:true,hash:h,confirmed,version:'0.1.4'});
const state=(a=active())=>({active:a,images:[a]});
const snapshot=(seq,filteredMm=180)=>({seq,filteredMm,frames:[{peaks:[]}]});
function clock(){let t=0;return {now:()=>t,wait:async ms=>{t+=ms;}};}
test('reset reply loss does not imply activation failure',async()=>{const c=clock();assert.equal(await requestFirmwareRestart({reset:async()=>{throw Error('GATT disconnected');}},c),'GATT disconnected');});
test('restart waits for advertising and retries failed and still-staged connections',async()=>{const c=clock();let sessions=0;const result=await reconnectFirmware(async inspect=>{sessions++;if(sessions===1)throw Error('GATT failed');return inspect();},async()=>({done:sessions===3}),c);assert.equal(result.done,true);assert.equal(sessions,3);assert.equal(c.now(),20000);});
test('repeated/cached or invalid readings cannot confirm a test image',async()=>{const c=clock();let confirms=0;const s={confirm:async()=>{confirms++;}};const r=await verifyAndConfirmFirmware(s,async()=>snapshot(1),state(),hex(hash),{...c,duration:3000});assert.equal(r.confirmed,false);assert.equal(confirms,0);const r2=await verifyRadar(async()=>snapshot(2,null),{...clock(),duration:2000});assert.equal(r2.ok,false);});
test('two distinct fresh valid radar batches confirm only expected active image',async()=>{let seq=0,confirmed=0;const s={confirm:async h=>{assert.deepEqual(h,hash);confirmed++;},state:async()=>state(active(hash,true))};const r=await verifyAndConfirmFirmware(s,async()=>snapshot(++seq),state(),hex(hash),clock());assert.equal(r.confirmed,true);assert.equal(confirmed,1);assert.equal(r.reading.lastMm,180);});
test('unexpected active image cannot be confirmed',async()=>{await assert.rejects(verifyAndConfirmFirmware({confirm:async()=>assert.fail('wrong image confirmed')},async()=>assert.fail('wrong firmware read'),state(active(other)),hex(hash),clock()),/not active/);});
test('lost confirm acknowledgement can be recovered by verified confirmed state',async()=>{const r=await verifyAndConfirmFirmware({confirm:async()=>assert.fail('already confirmed')},async()=>assert.fail('already confirmed'),state(active(hash,true)),hex(hash),clock());assert.equal(r.confirmed,true);});

test('sensor connection retries span quiet advertising period without replaying upload',async()=>{const {connectSensorWindow}=await import('../src/firmware-update.js');const c=clock();let attempts=0,cleanups=0;const result=await connectSensorWindow(async ms=>{attempts++;if(c.now()<60000){await c.wait(ms);throw Error('Connection timeout');}return 'connected';},async()=>{cleanups++;},{now:c.now,wait:c.wait});assert.equal(result,'connected');assert.equal(attempts,3);assert.equal(cleanups,2);});
test('five-minute measurement cadence permits two fresh distinct radar batches',async()=>{const c=clock();const r=await verifyRadar(async()=>snapshot(1+Math.floor(c.now()/300000)),c);assert.equal(r.ok,true);assert.equal(c.now(),300000);});

test('verification reports progress while awaiting the five-minute measurement',async()=>{const c=clock(),messages=[];const r=await verifyRadar(async()=>snapshot(1),{...c,duration:32000,status:m=>messages.push(m)});assert.equal(r.ok,false);assert(messages.some(m=>m.includes('Verification elapsed 0:15')));assert(messages.some(m=>m.includes('1/2 radar readings')));});

test('on-demand verification requests two NEW batches without waiting for normal cadence',async()=>{
 const c=clock();let seq=1,requests=0,ready=Infinity;
 const r=await verifyRadar(async()=>{if(c.now()>=ready){seq++;ready=Infinity;}return snapshot(seq);},{...c,requestMeasurement:async()=>{requests++;ready=c.now()+4000;return true;}});
 assert.equal(r.ok,true);assert.equal(requests,2);assert.equal(c.now(),8000);
});
test('unsupported on-demand command falls back to scheduled readings',async()=>{
 const c=clock();let requests=0;
 const r=await verifyRadar(async()=>snapshot(1+Math.floor(c.now()/300000)),{...c,requestMeasurement:async()=>{requests++;return false;}});
 assert.equal(r.ok,true);assert.equal(requests,1);assert.equal(c.now(),300000);
});
test('on-demand verification never confirms cached data and bounds requests',async()=>{
 const c=clock();let requests=0;
 const r=await verifyRadar(async()=>snapshot(9),{...c,requestMeasurement:async()=>{requests++;return true;}});
 assert.equal(r.ok,false);assert.equal(requests,4);assert.equal(c.now(),60000);
});

test('Android window discovery precedes GATT and retries the next window without replaying an operation',async()=>{
 const {connectSensorWindow}=await import('../src/firmware-update.js');const c=clock();let scans=0,attempts=0,cleanups=0;const messages=[];
 const result=await connectSensorWindow(async ms=>{assert(ms<=15000);attempts++;if(attempts===1)throw Error('GATT failed');return 'connected';},async()=>{cleanups++;},{...c,timeout:120000,status:m=>messages.push(m),awaitWindow:async ms=>{assert(ms<=90000);scans++;await c.wait(35000);}});
 assert.equal(result,'connected');assert.equal(scans,2);assert.equal(attempts,2);assert.equal(cleanups,1);assert.equal(c.now(),70250);assert(messages.some(m=>m.includes('Sensor detected')));
});
test('no detected connectable window never starts GATT and stops at the bounded deadline',async()=>{
 const {connectSensorWindow}=await import('../src/firmware-update.js');const c=clock();let attempts=0;
 await assert.rejects(connectSensorWindow(async()=>{attempts++;},async()=>{},{...c,timeout:120000,awaitWindow:async ms=>{await c.wait(ms);throw Error('No connectable advertisement');}}),/timed out/);
 assert.equal(attempts,0);assert(c.now()<=120000);
});
test('Android scan registration failure permits a bounded direct connection',async()=>{
 const {connectSensorWindow}=await import('../src/firmware-update.js');const c=clock();let attempts=0;
 const result=await connectSensorWindow(async ms=>{assert(ms<=30000);attempts++;return 'connected';},async()=>{},{...c,awaitWindow:async()=>{throw Error('Connectable scan failed (2).');}});
 assert.equal(result,'connected');assert.equal(attempts,1);
});

test('180 second retry covers an 80 second cycle and a second short window',async()=>{const {connectSensorWindow,SENSOR_CONNECT_WINDOW_MS}=await import('../src/firmware-update.js');const c=clock();let scans=0,attempts=0;const result=await connectSensorWindow(async ms=>{attempts++;if(attempts===1){await c.wait(ms);throw Error('Missed first short window');}return 'connected';},async()=>{},{...c,awaitWindow:async ms=>{scans++;const delay=scans===1?80_000:60_000;assert(ms>=delay);await c.wait(delay);}});assert.equal(result,'connected');assert.equal(attempts,2);assert(c.now()<=SENSOR_CONNECT_WINDOW_MS);});

test('cancelling a connectable-window scan prevents a late connection or retry',async()=>{
 const {connectSensorWindow}=await import('../src/firmware-update.js');let release,attempts=0,cleanups=0,cancelled=false;
 const pending=connectSensorWindow(async()=>{attempts++;},async()=>{cleanups++;},{awaitWindow:()=>new Promise(r=>{release=r;}),cancelled:()=>cancelled});
 assert.equal(typeof release,'function');cancelled=true;release();
 await assert.rejects(pending,{name:'AbortError'});assert.equal(attempts,0);assert.equal(cleanups,1);
});
test('cancelling a pending GATT connection cleans up the late connection without retrying',async()=>{
 const {connectSensorWindow}=await import('../src/firmware-update.js');let release,attempts=0,cleanups=0,cancelled=false;
 const pending=connectSensorWindow(async()=>{attempts++;return new Promise(r=>{release=r;});},async()=>{cleanups++;},{cancelled:()=>cancelled});
 cancelled=true;release('connected late');
 await assert.rejects(pending,{name:'AbortError'});assert.equal(attempts,1);assert.equal(cleanups,1);
});

test('direct initiation remains pending for a sparse sensor and does not pre-scan',async()=>{
 const {connectSensorWindow}=await import('../src/firmware-update.js');const c=clock();let attempts=0;
 const result=await connectSensorWindow(async ms=>{attempts++;assert(ms>=8000);await c.wait(4000);return 'connected';},async()=>assert.fail('unexpected cleanup'),c);
 assert.equal(result,'connected');assert.equal(attempts,1);assert.equal(c.now(),4000);
});
