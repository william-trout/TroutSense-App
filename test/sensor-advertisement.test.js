import test from 'node:test';
import assert from 'node:assert/strict';
import {sensorAdvertisement} from '../src/sensor-advertisement.js';
const telemetry=Uint8Array.from([0x40,0,1,1,95,2,0xc4,0x09,12,0xb8,0x0b,64,0x96,0,85,0xe8,3,0,0]);
test('unnamed valid XM126 telemetry is discoverable on the first advertisement',()=>{
 const r=sensorAdvertisement({bytes:telemetry,rssi:-55,now:123});
 assert.equal(r.name,'XM126');assert.equal(r.reading.distanceMm,150);assert.equal(r.reading.observedAt,123);assert.equal(r.reading.rssi,-55);
});
test('full stable identity is preferred over generic or missing names',()=>{
 const name='XM126 - D4:C2:D1:51:CB:2C';
 assert.equal(sensorAdvertisement({names:['XM126',null,name],bytes:telemetry}).name,name);
 assert.deepEqual(sensorAdvertisement({names:[name]}),{name,reading:null});
});
test('unrelated, malformed and encrypted advertisements are rejected',()=>{
 assert.equal(sensorAdvertisement({names:['Other Device']}),null);
 assert.equal(sensorAdvertisement({bytes:Uint8Array.from([0x40,1,95])}),null);
 assert.equal(sensorAdvertisement({bytes:Uint8Array.from([0x41,...telemetry.slice(1)])}),null);
 assert.equal(sensorAdvertisement({names:['XM126'],bytes:Uint8Array.from([0x40,1,95])}),null);
});
