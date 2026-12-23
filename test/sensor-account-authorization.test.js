import test from 'node:test';
import assert from 'node:assert/strict';
import {sensorAuthorization} from '../src/sensor-auth.js';
const mac='123456789ABC',credential='a1'.repeat(32);
const store=()=>{const values=new Map();return {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};};
test('original installation links its credential; fresh installation only checks account authorization',async()=>{
 let owner='account-a',linked=null;const calls=[];
 const accountRequest=async(action,body)=>{calls.push({action,body,owner});if(body.credential===credential&&!linked)linked=owner;return {owned:linked===owner};};
 const original=store();original.setItem('troutsense.sensor-auth.v1:'+mac,JSON.stringify({credential,claimed:true}));
 const apk=sensorAuthorization({url:'https://test.invalid',storage:original,account:()=>owner,accountRequest});
 const pwa=sensorAuthorization({url:'https://test.invalid',storage:store(),account:()=>owner,accountRequest});
 assert.equal(pwa.owns(mac),false);
 await apk.syncAccount([mac]);assert.equal(linked,'account-a');
 await pwa.syncAccount([mac]);assert.equal(pwa.owns(mac),true);assert.deepEqual(calls[1].body,{sensorMac:mac});
 owner='account-b';assert.equal(pwa.owns(mac),false);await pwa.syncAccount([mac]);assert.equal(pwa.owns(mac),false);
 owner=null;assert.equal(pwa.owns(mac),false);assert.equal(apk.owns(mac),true);
});
test('a signed-in account can request a fresh grant without a local credential',async()=>{
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const pub=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)),challenge=new Uint8Array(16).fill(8);
 const status=new Uint8Array(102);status[0]=1;status.set(challenge,1);status.set(pub,17);
 let grantBody,grantWrites=0;
 const auth=sensorAuthorization({url:'https://test.invalid',storage:store(),account:()=> 'account-a',accountRequest:async(action,body)=>{assert.equal(action,'authorize');grantBody=body;return {signature:'a1'.repeat(64)};}});
 const io={read:async()=>status,write:async b=>{assert.equal(b[0],1);if(++grantWrites===8)status.set(challenge,82);}};
 await auth.connect(io,mac);assert.equal(grantBody.sensorMac,mac);assert.equal('credential' in grantBody,false);assert.equal(auth.owns(mac),true);
});
