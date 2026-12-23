import test from 'node:test';
import assert from 'node:assert/strict';
import {newestReading,onDemandReading,nativeReadingConfig,pendingRelayCloudStatus,readNowCountdown} from '../src/reading-policy.js';

test('Read Now records the new radar level without inventing fresh battery or radio telemetry',()=>{
 const prior={distanceMm:150,observedAt:1000,batteryPct:75,temperatureC:24,voltageV:2.91,rssi:-69,packetId:98,fingerprint:'abcd'};
 const now=2000,r=onDemandReading({seq:2,filteredMm:128,ts:now},prior,now);
 assert.deepEqual(r,{distanceMm:128,observedAt:2000,batteryPct:75,temperatureC:24,voltageV:2.91,onDemand:true,source:'Bluetooth (Read Now)'});
 assert.equal(newestReading(r,prior),r);
 assert.equal(newestReading(r,{...prior,observedAt:3000}).observedAt,3000);
 assert.equal(onDemandReading({seq:3,filteredMm:128,ts:1500},r,now),r);
 assert.throws(()=>onDemandReading({seq:2,filteredMm:null,ts:now},prior,now),/valid fresh radar/);
});
test('background reading collection continues with alerts disabled and stops for covered tanks or explicit monitoring stop',()=>{
 const tanks=[{id:'one',name:'Bucket',fullMm:20,emptyMm:300,alert:{enabled:true}},{id:'two',name:'Other',alert:{enabled:true}}];
 const macs={one:'D4:C2:D1:51:CB:2C',two:'AA:BB:CC:DD:EE:FF'};
 const fallback=nativeReadingConfig(tanks,macs,{}, {monitor:true,notifications:false,covered:t=>t.id==='two'});
 assert.equal(fallback.length,1);assert.equal(fallback[0].alert.enabled,false);
 assert.equal(nativeReadingConfig(tanks,macs,{}, {notifications:true})[0].alert.enabled,true);
 assert.deepEqual(nativeReadingConfig(tanks,macs,{}, {monitor:false}),[]);
 assert.deepEqual(nativeReadingConfig(tanks,macs,{}, {covered:()=>true}),[]);
});
test('pending relay states distinguish signed-out from unprovisioned and unavailable',()=>{
 const unconfigured={wifiIp:'192.168.1.51'};
 assert.match(pendingRelayCloudStatus(unconfigured,{available:true,signedIn:false}),/Sign in to check registration/);
 assert.match(pendingRelayCloudStatus({...unconfigured,cloudCredentialReady:true},{available:true,signedIn:false}),/Sign in to view readings/);
 assert.match(pendingRelayCloudStatus(unconfigured,{available:true,signedIn:true}),/Finish Provision Relay/);
 assert.match(pendingRelayCloudStatus(unconfigured,{available:true,signedIn:true,owned:true}),/Registered/);
 assert.match(pendingRelayCloudStatus(unconfigured,{available:false,signedIn:false}),/Unavailable/);
});

test('Read Now timer displays actual remaining connection or measurement time',()=>{
 assert.equal(readNowCountdown(35000,0),'0:35');
 assert.equal(readNowCountdown(180000,1200),'2:59');
 assert.equal(readNowCountdown(35000,34000),'0:01');
 assert.match(readNowCountdown(35000,35000),/Finishing/);
});

test('relay-assigned tanks still collect background Bluetooth for Cloud, without duplicate local alerts',()=>{
 const t={id:'one',name:'Bucket',radarMinutes:5,alert:{enabled:true}};
 const config=nativeReadingConfig([t],{one:'D4:C2:D1:51:CB:2C'},{},{notifications:true,covered:()=>true,cloud:()=>({cloudOrigin:'https://cloud.example',cloudAccountId:'owner'})});
 assert.equal(config.length,1);assert.equal(config[0].alert.enabled,false);assert.equal(config[0].cloudAccountId,'owner');assert.equal(config[0].radarMinutes,5);
});

test('Read Now uses fresh battery, voltage and temperature from the same burst, including zero percent',()=>{
 const prior={batteryPct:75,temperatureC:24,voltageV:2.91,observedAt:1000};
 const r=onDemandReading({seq:2,filteredMm:128,ts:2000,batteryPct:0,temperatureC:26.5,voltageV:1.8,telemetryFresh:true},prior,2000);
 assert.equal(r.batteryPct,0);assert.equal(r.voltageV,1.8);assert.equal(r.temperatureC,26.5);assert.equal(r.telemetryFresh,true);
 assert.equal(onDemandReading({...r,seq:3,filteredMm:129,ts:3000,telemetryFresh:false},r,3000).telemetryFresh,undefined);
});
