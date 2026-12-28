import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,createHash,createHmac,generateKeyPairSync,sign,verify,randomBytes} from 'node:crypto';
import {sensorAuthorization,commandProof} from '../src/sensor-auth.js';
const mac='123456789ABC',domain=Buffer.from('TS-SENSOR-GRANT-1');
const keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
function hardware(factoryCapable=true){
 let privateKey,publicKey,challenge,active,key,last,stage,pending;
 function reboot(){privateKey=createECDH('prime256v1');publicKey=privateKey.generateKeys();challenge=randomBytes(16);active=Buffer.alloc(16);key=null;last=0;stage=Buffer.alloc(0);pending=null;}
 reboot();
 const io={read:async()=>{const counter=Buffer.alloc(4);counter.writeUInt32LE(last);return Buffer.concat([Buffer.from([1]),challenge,publicKey,active,counter]);},write:async input=>{
  const b=Buffer.from(input);if(b[1]===0)stage=Buffer.alloc(0);
  assert.equal(b[1],stage.length);stage=Buffer.concat([stage,b.subarray(2)]);
  if(b[0]===1&&stage.length===129){
   const cp=stage.subarray(0,65),message=Buffer.concat([domain,Buffer.from(mac,'hex'),challenge,publicKey,cp]);
   assert(verify('sha256',message,{key:keys.publicKey,dsaEncoding:'ieee-p1363'},stage.subarray(65)));
   key=createHash('sha256').update(Buffer.concat([Buffer.from('TS-SESSION-1'),privateKey.computeSecret(cp),challenge,publicKey,cp])).digest();
   active=challenge;challenge=randomBytes(16);last=0;
  }else if(b[0]===2&&stage.length===39){
   pending=Buffer.from(stage);
   if(pending[0]===0x30||(factoryCapable&&pending[0]===0x31)){assert(check(pending[0],Buffer.alloc(0)));key=null;active=Buffer.alloc(16);last=0;}
  }
 }};
 function check(target,payload){
  if(!pending||!key)return false;
  const p=pending;pending=null;
  const h=p.subarray(0,7),counter=h.readUInt32LE(3);
  if(h[0]!==target||h.readUInt16LE(1)!==payload.length||counter<=last)return false;
  const tag=createHmac('sha256',key).update(Buffer.concat([Buffer.from('TS-CMD-1'),active,h,Buffer.from(payload)])).digest();
  if(!tag.equals(p.subarray(7)))return false;last=counter;return true;
 }
 return {io,reboot,check,get stage(){return stage;}};
}
test('accountless claim, exact command bytes, offline reconnect, reboot restoration, release',async()=>{
 const hw=hardware(),store=storage();let activeCredential,calls=0,online=true;
 const fetcher=async(url,opts)=>{
  if(!online)throw Error('Offline');calls++;const p=JSON.parse(opts.body);assert.equal(p.sensorMac,mac);
  if(url.endsWith('/claim')){assert.equal(p.ownershipCode,'TEST-CODE');activeCredential=p.credential;}
  if(url.endsWith('/release')){assert.equal(p.credential,activeCredential);activeCredential=null;return Response.json({ok:true});}
  assert.equal(p.credential,activeCredential);
  const msg=Buffer.concat([domain,Buffer.from(mac,'hex'),Buffer.from(p.challenge,'hex'),Buffer.from(p.sensorPublic,'hex'),Buffer.from(p.clientPublic,'hex')]);
  return Response.json({signature:sign('sha256',msg,{key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex')});
 };
 const auth=sensorAuthorization({url:'https://test.invalid',storage:store,fetcher});
 assert(!auth.owns(mac));
 const s=await auth.connect(hw.io,mac,{claim:true,code:'TEST-CODE'});assert(auth.owns(mac));assert.equal(calls,1);
 const payload=Uint8Array.of(1,15,5,30);
 await s.authorize(0x15,payload);assert(hw.check(0x15,payload));assert(!hw.check(0x15,payload));
 await s.authorize(0x15,payload);assert(!hw.check(0x15,Uint8Array.of(1,1,5,30)));
 online=false;const offline=sensorAuthorization({url:'https://test.invalid',storage:store,fetcher});
 const s2=await offline.connect(hw.io,mac);await s2.authorize(0x15,payload);assert(hw.check(0x15,payload));assert.equal(calls,1);
 hw.reboot();assert(!hw.check(0x15,payload));await assert.rejects(offline.connect(hw.io,mac),/Offline/);
 online=true;const s3=await offline.connect(hw.io,mac);await s3.authorize(0x15,payload);assert(hw.check(0x15,payload));assert.equal(calls,2);
 await offline.clear(mac,hw.io);await offline.release(mac);assert(!offline.owns(mac));assert.equal(activeCredential,null);
});
test('proof is bound to operation, payload, nonce and counter',async()=>{
 const key='11'.repeat(32),nonce='22'.repeat(16),b=Uint8Array.of(10);
 const a=await commandProof(key,nonce,1,0x15,b);
 for(const p of [[key,nonce,2,0x15,b],[key,'33'.repeat(16),1,0x15,b],[key,nonce,1,0x12,b],[key,nonce,1,0x15,Uint8Array.of(11)]])assert.notDeepEqual(await commandProof(...p),a);
});

test('factory release requires acknowledgement and a new sensor public key after reboot',async()=>{
 const hw=hardware(),store=storage();let released=false;
 const fetcher=async(url,opts)=>{
  const p=JSON.parse(opts.body);if(url.endsWith('/release')){released=true;return Response.json({ok:true});}
  const msg=Buffer.concat([domain,Buffer.from(mac,'hex'),Buffer.from(p.challenge,'hex'),Buffer.from(p.sensorPublic,'hex'),Buffer.from(p.clientPublic,'hex')]);
  return Response.json({signature:sign('sha256',msg,{key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex')});
 };
 const auth=sensorAuthorization({url:'https://test.invalid',storage:store,fetcher});
 await auth.connect(hw.io,mac,{claim:true,code:'TEST-CODE'});
 await assert.rejects(auth.factoryReset(mac,hw.io,{beforeReset:()=>{throw Error('Cancelled before reset');}}),/Cancelled before reset/);
 assert.equal(auth.factoryResetPending(mac),false);
 let locked=false;await auth.factoryReset(mac,hw.io,{beforeReset:()=>{locked=true;}});assert.equal(locked,true);assert.equal(auth.factoryResetPending(mac),true);
 await assert.rejects(auth.release(mac),/clear its authorization/);
 await assert.rejects(auth.confirmFactoryReset(mac,hw.io),/not confirmed/);assert.equal(released,false);
 hw.reboot();await auth.confirmFactoryReset(mac,hw.io);assert.equal(auth.factoryResetPending(mac),false);await auth.release(mac);assert.equal(released,true);
 const legacy=hardware(false),legacyAuth=sensorAuthorization({url:'https://test.invalid',storage:storage(),fetcher});
 await legacyAuth.connect(legacy.io,mac,{claim:true,code:'TEST-CODE'});
 await assert.rejects(legacyAuth.factoryReset(mac,legacy.io),/did not acknowledge/);
});
