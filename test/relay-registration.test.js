import test from 'node:test';
import assert from 'node:assert/strict';
import {relayRegistration} from '../src/relay-registration.js';
test('accountless relay registration retries with stable nonce, stores owner credential and removes without device contact',async()=>{
 const rows=new Map(),storage={getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)};
 const relayId='10AABBCCDDEE',credential='ab'.repeat(32);let nonce=null,accepted=false,remove=false;
 const fetcher=async(url,opts)=>{
  const p=JSON.parse(opts.body);
  assert.equal(p.relayId,relayId);assert.equal(opts.headers.Authorization,undefined);
  if(url.endsWith('/claim')){
   nonce??=p.registrationNonce;assert.equal(p.registrationNonce,nonce);assert.equal(p.ownershipCode,'XXXX-XXXX');
   if(!accepted){accepted=true;throw Error('Lost reply');}
   return Response.json({relayId,status:'activating',credential});
  }
  assert.equal(p.credential,credential);
  if(url.endsWith('/status'))return Response.json({relayId,status:'registered'});
  remove=true;return Response.json({ok:true,status:'removal-pending'});
 };
 const api=relayRegistration({url:'https://test.invalid',storage,fetcher});
 await assert.rejects(api.claim(relayId+'-1234567890abcdef','XXXX-XXXX'),/Lost reply/);
 assert(!api.registered(relayId));await api.claim(relayId+'-1234567890abcdef','XXXX-XXXX');
 assert(api.registered(relayId));assert.equal((await api.status(relayId)).status,'registered');
 assert.equal((await api.remove(relayId)).status,'removal-pending');assert(remove);assert(!api.registered(relayId));
});
