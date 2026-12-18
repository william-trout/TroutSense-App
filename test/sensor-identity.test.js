import test from 'node:test';import assert from 'node:assert/strict';
import {sensorMac,knownMac,sameSensor,reconcile,matchingTanks,pendingRecord,tankSensorLabel} from '../src/sensor-identity.js';
const name='XM126 - D4:C2:D1:51:CB:2C', names={old:{advertisedName:name},next:{advertisedName:name.toLowerCase().replace('xm126','XM126')},other:{advertisedName:'XM126 - AA:BB:CC:DD:EE:FF'}};
test('strict full name and case normalization',()=>{assert.equal(sensorMac(name),'D4:C2:D1:51:CB:2C');assert.equal(sensorMac('XM126'),null);assert.equal(sensorMac('Other - D4:C2:D1:51:CB:2C'),null);assert.equal(sameSensor('old','next',names),true);assert.equal(sameSensor('old','other',names),false);});
test('browser ID changes preserve tank identity and reconcile new handle',()=>{const aliases={bucket:'old'},macs={};assert.deepEqual(reconcile('next',aliases,names,macs),{tankId:'bucket',conflict:false,changed:true});assert.equal(aliases.bucket,'next');assert.equal(macs.bucket,'D4:C2:D1:51:CB:2C');assert.deepEqual(matchingTanks('old',aliases,names,macs),['bucket']);assert.equal(reconcile('other',aliases,names,macs).tankId,null);});
test('stable persisted MAC works without old browser metadata',()=>{const aliases={bucket:'lost'},macs={bucket:'D4:C2:D1:51:CB:2C'};assert.equal(reconcile('next',aliases,names,macs).tankId,'bucket');});
test('ambiguous assignments never silently merge',()=>{const aliases={a:'old',b:'next'},macs={};assert.equal(reconcile('next',aliases,names,macs).conflict,true);assert.deepEqual(aliases,{a:'old',b:'next'});});
test('legacy pending firmware follows physical identity, canonical takes precedence',()=>{const x={hash:'a',version:'0.1.2'},y={hash:'b',version:'0.1.4'};assert.equal(pendingRecord('next',names,{old:x}),x);assert.equal(pendingRecord('next',names,{old:x,'D4:C2:D1:51:CB:2C':y}),y);assert.equal(pendingRecord('other',names,{old:x}),undefined);});
test('conflicting names are not treated as an exact MAC match',()=>{assert.equal(knownMac('x',{x:{advertisedName:name,pairName:'XM126 - AA:BB:CC:DD:EE:FF'}}),null);});

test('tank dashboard shows stable sensor name and MAC without exposing browser handles',()=>{
 assert.equal(tankSensorLabel('D4:C2:D1:51:CB:2C','browser-handle',{}),name);
 assert.equal(tankSensorLabel('d4:c2:d1:51:cb:2c',undefined,{}),name);
 assert.equal(tankSensorLabel('', 'next', names),name);
 assert.equal(tankSensorLabel('', 'old-handle', {},'XM126'),'XM126 · MAC Not Available');
 assert.equal(tankSensorLabel('',undefined,{}),'');
});
