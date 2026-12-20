import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeBackgroundReadings} from '../src/background-readings.js';
const row={tankId:'a',sensorMac:'D4:C2:D1:51:CB:2C',fingerprint:'40005c015e02fc080cc70b40ad0055ef800700',observedAt:2000,rssi:-91};
const tanks=[{id:'a'}],macs={a:row.sensorMac};
test('restores full background measurement with original timestamp',()=>{
 const readings={a:{observedAt:1000}};
 assert.equal(mergeBackgroundReadings(readings,tanks,macs,[row]),true);
 assert.equal(readings.a.distanceMm,173);assert.equal(readings.a.batteryPct,94);
 assert.equal(readings.a.temperatureC,23);assert.equal(readings.a.voltageV,3.015);
 assert.equal(readings.a.observedAt,2000);assert.equal(readings.a.packetId,92);
 assert.equal(readings.a.source,'Bluetooth');assert.equal(mergeBackgroundReadings(readings,tanks,macs,[row]),false);
});
test('ignores mismatched, removed, malformed, and stale readings',()=>{
 const readings={a:{observedAt:3000}};
 assert.equal(mergeBackgroundReadings(readings,tanks,macs,[row,{...row,observedAt:4000,sensorMac:'00:11:22:33:44:55'},{...row,tankId:'b',observedAt:4000},{...row,observedAt:4000,fingerprint:'4000'}]),false);
 assert.deepEqual(readings,{a:{observedAt:3000}});
});
