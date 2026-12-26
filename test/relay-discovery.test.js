import test from 'node:test';
import assert from 'node:assert/strict';
import {relayDiscoveryMessage as message} from '../src/relay-discovery.js';
const now=1700000000000;
test('distinguishes an empty current relay scan from missing and stale scan reports',()=>{
 assert.match(message({sensors:[],observedAt:now-10000},{now,done:true}),/scan received, but no XM126/);
 for(const observedAt of [null,now-61000])assert.match(message({sensors:[],observedAt},{now,done:true}),/No recent Bluetooth scan report/);
 assert.match(message(null,{now,done:true,error:'Network unavailable'}),/Could not retrieve relay scan results.*Network unavailable/);
 assert.match(message({sensors:[],observedAt:now},{now,elapsed:42}),/42 seconds.*waiting for a sensor to advertise/);
 assert.match(message({sensors:[{sensorMac:'AA:BB:CC:DD:EE:FF'}],observedAt:now},{now,done:true}),/1 nearby sensor/);
});
