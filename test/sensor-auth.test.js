import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,createHash,createHmac,generateKeyPairSync,createPublicKey,sign,verify,randomBytes} from 'node:crypto';
import {sensorAuthorization,commandProof,claimWithTransfer} from '../src/sensor-auth.js';
const mac='123456789ABC',domain=Buffer.from('TS-SENSOR-GRANT-1');
const keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
function hardware(factoryCapable=true,localCapable=false){
 let privateKey,publicKey,challenge,active,key,last,stage,pending;let ownerPublic=Buffer.alloc(65),candidate=null,resetOnly=false;
 function reboot(){resetOnly=false;ownerPublic=Buffer.alloc(65);candidate=null;privateKey=createECDH('prime256v1');publicKey=privateKey.generateKeys();challenge=randomBytes(16);active=Buffer.alloc(16);key=null;last=0;stage=Buffer.alloc(0);pending=null;}
 reboot();
 const io={read:async()=>{const counter=Buffer.alloc(4);counter.writeUInt32LE(last);return Buffer.concat([Buffer.from([localCapable===3?3:localCapable?2:1]),challenge,publicKey,active,counter,...(localCapable?[ownerPublic]:[])]);},write:async input=>{
  const b=Buffer.from(input);if(b[1]===0)stage=Buffer.alloc(0);
  assert.equal(b[1],stage.length);stage=Buffer.concat([stage,b.subarray(2)]);
  if(b[0]===3&&stage.length===129){
   const pub=stage.subarray(0,65);
   const message=Buffer.concat([Buffer.from('TS-SENSOR-OWNER-1'),Buffer.from(mac,'hex'),pub]);
   assert(verify('sha256',message,{key:keys.publicKey,dsaEncoding:'ieee-p1363'},stage.subarray(65)));
   candidate=Buffer.from(pub);
  }else if((b[0]===1||b[0]===4||b[0]===5)&&stage.length===129){
   const cp=stage.subarray(0,65),local=b[0]===4,pub=candidate??ownerPublic;
   const message=Buffer.concat([b[0]===5?Buffer.from('TS-SENSOR-RESET-1'):domain,Buffer.from(mac,'hex'),challenge,publicKey,cp]);
   const ownerKey=local?createPublicKey({key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')},format:'jwk'}):keys.publicKey;
   assert(verify('sha256',message,{key:ownerKey,dsaEncoding:'ieee-p1363'},stage.subarray(65)));
   if(local){ownerPublic=Buffer.from(pub);candidate=null;}resetOnly=b[0]===5;
   key=createHash('sha256').update(Buffer.concat([Buffer.from('TS-SESSION-1'),privateKey.computeSecret(cp),challenge,publicKey,cp])).digest();
   active=challenge;challenge=randomBytes(16);last=0;
  }else if(b[0]===2&&stage.length===39){
   pending=Buffer.from(stage);
   if(pending[0]===0x30||(factoryCapable&&pending[0]===0x31)){assert(check(pending[0],Buffer.alloc(0)));key=null;active=Buffer.alloc(16);last=0;if(pending===null&&stage[0]===0x31)ownerPublic=Buffer.alloc(65);}
  }
 }};
 function check(target,payload){
  if(!pending||!key||(resetOnly&&target!==0x31))return false;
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

test('v2 registration issues an offline certificate, then authorizes a new ECDH session after power loss',async()=>{
 const hw=hardware(true,true),store=storage();let calls=0,online=true;
 const fetcher=async(url,opts)=>{
  calls++;if(!online)throw Error('unexpected Cloud request while offline');
  const p=JSON.parse(opts.body);
  assert(url.endsWith('/claim'));assert.equal(p.ownershipCode,'TEST-CODE');
  assert.match(p.ownerPublic,/^04[0-9a-f]{128}$/);
  const msg=Buffer.concat([domain,Buffer.from(mac,'hex'),Buffer.from(p.challenge,'hex'),Buffer.from(p.sensorPublic,'hex'),Buffer.from(p.clientPublic,'hex')]);
  const certMsg=Buffer.concat([Buffer.from('TS-SENSOR-OWNER-1'),Buffer.from(mac,'hex'),Buffer.from(p.ownerPublic,'hex')]);
  const signature=sign('sha256',msg,{key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex');
  const certificate=sign('sha256',certMsg,{key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex');
  return Response.json({signature,certificate});
 };
 const auth=sensorAuthorization({url:'https://test.invalid',storage:store,fetcher});await auth.connect(hw.io,mac,{claim:true,code:'TEST-CODE'});
 assert.equal(calls,1);assert(auth.owns(mac));const exported=await auth.exportLocalCredential(mac);assert.match(exported.privateKey,/^[a-f0-9]{64}$/);assert.match(exported.certificate,/^[a-f0-9]{128}$/);online=false;hw.reboot();
 const offline=sensorAuthorization({url:'https://test.invalid',storage:store,fetcher});
 const session=await offline.connect(hw.io,mac);
 const payload=Uint8Array.of(1,15,5,30);
 await session.authorize(0x15,payload);assert(hw.check(0x15,payload));assert.equal(calls,1);
 // A different installation cannot authenticate without a credential.
 const stranger=sensorAuthorization({url:'https://test.invalid',storage:storage(),fetcher});
 await assert.rejects(stranger.connect(hw.io,mac),/register the sensor/);
 assert.equal(calls,1);
 await offline.factoryReset(mac,hw.io);hw.reboot();await offline.confirmFactoryReset(mac,hw.io);
 assert.equal(calls,1);
});

test('recipient registration resets previous ownership and retries after a fresh boot',async()=>{
 const hw=hardware(true,3),store=storage();
 let pending=true,calls=0,resetBoot,credential;const token='aa'.repeat(32);
 const sig=(domain,p)=>sign('sha256',Buffer.concat([Buffer.from(domain),Buffer.from(mac,'hex'),Buffer.from(p.challenge,'hex'),Buffer.from(p.sensorPublic,'hex'),Buffer.from(p.clientPublic,'hex')]),{key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex');
 const fetcher=async(url,opts)=>{
  const p=JSON.parse(opts.body);calls++;
  assert(url.endsWith('/claim'));assert.equal(p.ownershipCode,'TEST-CODE');credential??=p.credential;assert.equal(p.credential,credential);
  if(pending){
   if(!p.transferToken){resetBoot=p.sensorPublic;return Response.json({removalPending:true,resetSignature:sig('TS-SENSOR-RESET-1',p),transferToken:token});}
   assert.equal(p.transferToken,token);assert.equal(p.resetBoot,resetBoot);assert.notEqual(p.sensorPublic,resetBoot);pending=false;
  }
  const certMessage=Buffer.concat([Buffer.from('TS-SENSOR-OWNER-1'),Buffer.from(mac,'hex'),Buffer.from(p.ownerPublic,'hex')]);
  return Response.json({signature:sig('TS-SENSOR-GRANT-1',p),certificate:sign('sha256',certMessage,{key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex'),transferCompleted:true});
 };
 const auth=sensorAuthorization({url:'https://test.invalid',storage:store,fetcher});
 const session=await claimWithTransfer(fn=>fn(hw.io),io=>auth.connect(io,mac,{claim:true,code:'TEST-CODE'}),{wait:async()=>{assert(!auth.owns(mac));hw.reboot();}});
 assert.equal(calls,2);assert.equal(pending,false);assert(auth.owns(mac));
 const payload=Uint8Array.of(1,15,5,30);await session.authorize(0x15,payload);assert(hw.check(0x15,payload));
});
test('old phone remote removal uses its registration credential, not sensor availability or account',async()=>{
 const hw=hardware(true,3),store=storage();let credential,requested=false;
 const fetcher=async(url,opts)=>{
  const p=JSON.parse(opts.body);if(url.endsWith('/request-release')){assert.equal(p.credential,credential);requested=true;return Response.json({ok:true,removalPending:true});}
  credential=p.credential;
  const msg=Buffer.concat([domain,Buffer.from(mac,'hex'),Buffer.from(p.challenge,'hex'),Buffer.from(p.sensorPublic,'hex'),Buffer.from(p.clientPublic,'hex')]);
  const cert=Buffer.concat([Buffer.from('TS-SENSOR-OWNER-1'),Buffer.from(mac,'hex'),Buffer.from(p.ownerPublic,'hex')]);
  const s=m=>sign('sha256',m,{key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex');
  return Response.json({signature:s(msg),certificate:s(cert)});
 };
 const auth=sensorAuthorization({url:'https://test.invalid',storage:store,fetcher});
 await auth.connect(hw.io,mac,{claim:true,code:'TEST-CODE'});assert(auth.owns(mac));
 assert.equal((await auth.requestRelease(mac)).removalPending,true);assert(requested);assert(!auth.owns(mac));
});
