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

test('automatic Wi-Fi fallback selects a registered physical relay and rejects stale or virtual relays',async()=>{
 const {relayLanUrl,localWifiCandidate}=await import('../src/relay-routing.js');
 const local={id:'AABBCCDDEEFF',localRegistered:true,registrationStatus:'registered'};
 const linked={relayId:'1CDBD4401234',lanReady:true};
 assert.equal(relayLanUrl(local.id),'http://troutsense-aabbccddeeff.local/');
 assert.equal(relayLanUrl('02:00:00:00:00:01'),null);
 assert.equal(relayLanUrl('example.com/'),null);
 assert.equal(localWifiCandidate([local],[linked]),local);
 assert.equal(localWifiCandidate([{...local,registrationStatus:'pending'}],[linked]),linked);
 assert.equal(localWifiCandidate([],[{...linked,releasePending:true}]),null);
 assert.equal(localWifiCandidate([],[{...linked,lanReady:false}]),null);
});
