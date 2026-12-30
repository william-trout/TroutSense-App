import test from 'node:test';
import assert from 'node:assert/strict';
import {readingRoute,relayRequired} from '../src/relay-routing.js';
test('registered relay presence is independent of Cloud account',()=>{
 assert.equal(relayRequired({demoMode:false,realAccountMode:false,local:true}),true);
 assert.equal(readingRoute({accountEstablished:true,cloudReachable:true,relayRegistered:true}), 'cloud');
 assert.equal(readingRoute({accountEstablished:true,cloudReachable:false,relayRegistered:true,ios:true}),'relay-wifi');
 assert.equal(readingRoute({cloudReachable:true,relayRegistered:true,ios:true}),'relay-wifi');
 assert.equal(readingRoute({cloudReachable:true,relayRegistered:false}),'sensor-ble');
 assert.equal(readingRoute({ios:true}),'unavailable');
});
