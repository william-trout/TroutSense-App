import test from 'node:test';
import assert from 'node:assert/strict';
import {DemoHardware,DEMO_SENSORS,DEMO_RELAY_ID,DEMO_NETWORK,demoAdvertisement} from '../src/demo-hardware.js';
import {sensorMac} from '../src/sensor-identity.js';
import {decodeDetector,defaults,encodeDetector} from '../src/detector.js';
const configured={id:DEMO_RELAY_ID,network:DEMO_NETWORK,provisioned:true,tankIds:['fresh','gray']};
const macs={fresh:DEMO_SENSORS[0].mac,gray:DEMO_SENSORS[1].mac,black:DEMO_SENSORS[2].mac};
test('virtual scan emits three real-format BTHome packets and one relay',async()=>{
 const d=new DemoHardware(100000000),events=[],raw=[];
 await d.scan(x=>events.push(x),x=>raw.push(x));
 assert.equal(events.length,4);assert.equal(new Set(raw).size,4);
 for(let i=0;i<3;i++){assert.equal(sensorMac(events[i].name),DEMO_SENSORS[i].mac);assert.equal(events[i].simulated,true);assert.match(events[i].reading.fingerprint,/^[a-f0-9]{38}$/);assert.ok(events[i].reading.distanceMm>=30&&events[i].reading.distanceMm<=330);}
 assert.equal(events[3].id,DEMO_RELAY_ID);
 const before=events[0].reading.distanceMm;d.advance();assert.ok(events[4].reading.distanceMm>before);
 d.phoneInRange=false;d.advance();assert.equal(events.length,8);
 await d.stop();d.phoneInRange=true;d.advance();assert.equal(events.length,8);
});
test('paused phone keeps virtual discovery but manual steps still request a reading',async()=>{
 const d=new DemoHardware(100000000),frames=[];
 await d.scan(x=>frames.push(x));
 d.phonePaused=true;d.advance();
 assert.equal(frames.slice(4,7).every(frame=>!frame.reading),true);
 d.advance({manual:true});
 assert.equal(frames.slice(8,11).every(frame=>!!frame.reading),true);
 assert.equal(d.phonePaused,true);
 d.phonePaused=false;d.advance();assert.equal(frames.slice(12,15).every(frame=>!!frame.reading),true);
});
test('background elapsed steps advance sensor time without emitting phone advertisements',async()=>{
 const d=new DemoHardware(100000000),frames=[];
 await d.scan(x=>frames.push(x));
 d.advance({steps:5,emit:false});
 assert.equal(d.step,5);assert.equal(d.now,103000000);assert.equal(frames.length,4);
 assert.deepEqual(d.relayDeliveries([configured],macs),[]);
 d.relayOnline=true;const rows=d.relayDeliveries([configured],macs);
 assert.equal(rows.length,2);assert.equal(rows[0].reading.observedAt,d.now);
});
test('relay only delivers configured assigned sensor readings, even with phone out of range',()=>{
 const d=new DemoHardware(100000000);d.phoneInRange=false;
 assert.deepEqual(d.relayDeliveries([],macs),[]);
 assert.deepEqual(d.relayDeliveries([{...configured,provisioned:false}],macs),[]);
 assert.equal(d.relayOnline,false);
 assert.deepEqual(d.relayDeliveries([configured],macs),[]);
 d.relayOnline=true;
 const rows=d.relayDeliveries([configured],macs);
 assert.deepEqual(rows.map(x=>x.tankId),['fresh','gray']);assert.equal(rows[0].reading.distanceMm,demoAdvertisement(DEMO_SENSORS[0],0,d.now).reading.distanceMm);
 assert.deepEqual(d.relayDeliveries([configured],macs),[]);
 d.advance();assert.equal(d.relayDeliveries([configured],macs).length,2);
});
test('removing or unconfiguring a relay disconnects Wi-Fi',()=>{
 const d=new DemoHardware(100000000);
 d.relayOnline=true;d.relayDeliveries([configured],macs);
 assert.equal(d.relayOnline,true);
 d.relayDeliveries([],macs);assert.equal(d.relayOnline,false);
 assert.deepEqual(d.relayDeliveries([configured],macs),[]);
 d.relayOnline=true;d.relayDeliveries([{...configured,network:''}],macs);
 assert.equal(d.relayOnline,false);
});
test('offline relay buffers the latest assigned readings and drops removed assignments',()=>{
 const d=new DemoHardware(100000000);d.relayOnline=false;d.relayDeliveries([configured],macs);d.advance();d.relayDeliveries([configured],macs);assert.equal(d.queue.size,2);
 d.advance();d.relayDeliveries([{...configured,tankIds:['fresh']}],macs);assert.equal(d.queue.size,1);
 d.relayOnline=true;const rows=d.relayDeliveries([{...configured,tankIds:['fresh']}],macs);assert.equal(rows.length,1);assert.equal(rows[0].reading.observedAt,d.now);assert.equal(d.queue.size,0);
 assert.equal(d.relayDeliveries([{...configured,tankIds:['fresh']}],macs).length,0);
});
test('mock detector settings and capture work independently per virtual sensor',async()=>{
 const a=new DemoHardware(100000000),b=new DemoHardware(100000000);
 const config=encodeDetector({...defaults,end:250});await a.applyDetector(DEMO_SENSORS[0].id,config);
 assert.equal(decodeDetector((await a.readDetector(DEMO_SENSORS[0].id)).activeConfig).end,250);
 assert.equal(decodeDetector((await b.readDetector(DEMO_SENSORS[0].id)).activeConfig).end,defaults.end);
 const batches=[];await a.capture(DEMO_SENSORS[0].id,{count:2,includeCurve:true,onBatch:x=>batches.push(x)});assert.equal(batches.length,2);assert.notEqual(batches[0].seq,batches[1].seq);assert.equal(batches[0].frames.length,6);assert.equal(batches[0].curve.points.length,25);
 a.phoneInRange=false;await assert.rejects(a.readDetector(DEMO_SENSORS[0].id),/out of Bluetooth range/);await assert.rejects(a.firmwareSession(),/disabled/);
});

test('restore sensor settings verifies saved power and tank radar range in one operation',async()=>{
 const d=new DemoHardware(100000000),id=DEMO_SENSORS[0].id;
 const p={radarMinutes:60,windowSeconds:2,quietSeconds:60};
 const restored=await d.restoreSensor(id,DEMO_SENSORS[0].mac,p,250,()=>{},encodeDetector(defaults));
 assert.deepEqual(restored.settings,{...p,expanded:true});
 assert.equal(decodeDetector(restored.radar.activeConfig).end,301);
 assert.deepEqual(await d.readPowerSettings(id),{...p,expanded:true});
 assert.equal((await d.readDetector(id)).activeConfig,restored.radar.activeConfig);
});
