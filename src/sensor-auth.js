// Accountless ownership remains supported; signed-in owners may link the original credential.
// Initial registration returns a reusable Cloud-signed certificate.
// The sensor validates it in RAM after each reboot; private keys stay with
// the owner devices. Every session proves possession with a fresh challenge.
const bytes=x=>x instanceof Uint8Array?x:new Uint8Array(x.buffer??x,x.byteOffset??0,x.byteLength??undefined);
const hex=x=>Array.from(bytes(x),b=>b.toString(16).padStart(2,'0')).join('');
const fromHex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
const join=(...parts)=>{const a=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){a.set(p,i);i+=p.length;}return a;};
const domain=new TextEncoder().encode('TS-CMD-1');
export const AUTH_SERVICE='c9c9b3ec-1cee-4f9e-b62c-9d8f6a1b6f30';
export const AUTH_STATUS='c9c9b3ec-1cee-4f9e-b62c-9d8f6a1b6f31';
export const AUTH_CONTROL='c9c9b3ec-1cee-4f9e-b62c-9d8f6a1b6f32';
const keyName=mac=>'troutsense.sensor-auth.v1:'+mac;
const normalized=mac=>String(mac??'').replaceAll(':','').toUpperCase();
const validMac=mac=>/^[0-9A-F]{12}$/.test(mac);
const validCredential=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const load=(storage,mac)=>{try{return JSON.parse(storage.getItem(keyName(mac))||'null');}catch{return null;}};
const save=(storage,mac,state)=>{storage.setItem(keyName(mac),JSON.stringify(state));};
function parseStatus(raw){
 const b=bytes(raw);if(!((b.length===102&&b[0]===1)||(b.length===167&&(b[0]===2||b[0]===3)))||b[17]!==4)throw Error('Invalid sensor authorization status.');
 return {version:b[0],challenge:hex(b.slice(1,17)),sensorPublic:hex(b.slice(17,82)),activeNonce:hex(b.slice(82,98)),counter:new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(98,true),localOwner:b[0]>=2?hex(b.slice(102)):null};
}
const zeroOwner='0'.repeat(130);
async function createOwner(){
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 return {public:hex(await crypto.subtle.exportKey('raw',pair.publicKey)),private:await crypto.subtle.exportKey('jwk',pair.privateKey)};
}
async function localGrant(owner,mac,status,clientPublic){
 const privateKey=await crypto.subtle.importKey('jwk',owner.private,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 return hex(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,join(new TextEncoder().encode('TS-SENSOR-GRANT-1'),fromHex(mac),fromHex(status.challenge),fromHex(status.sensorPublic),fromHex(clientPublic))));
}
async function send(io,kind,data){
 for(let i=0;i<data.length;i+=18)await io.write(join(Uint8Array.of(kind,i),data.slice(i,i+18)));
}
async function cloud(url,action,body,fetcher){
 const response=await fetcher(url.replace(/\/$/,'')+'/api/v1/sensor-ownership/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
 const data=await response.json();
 if(!response.ok)throw Error(data?.error?.message||'Sensor ownership request failed.');
 return data;
}
export async function commandProof(key,nonce,counter,target,payload){
 const b=bytes(payload),header=new Uint8Array(7),d=new DataView(header.buffer);
 header[0]=target;d.setUint16(1,b.length,true);d.setUint32(3,counter,true);
 const k=await crypto.subtle.importKey('raw',fromHex(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const tag=await crypto.subtle.sign('HMAC',k,join(domain,fromHex(nonce),header,b));
 return join(header,new Uint8Array(tag));
}
export function sensorAuthorization({url,storage=localStorage,fetcher=fetch,account=()=>null,accountRequest}){
 const linked=new Map(),syncTimes=new Map(),pending=new Map();
 const currentAccount=()=>account()??null;
 const request=(action,body)=>currentAccount()&&accountRequest?accountRequest(action,body):cloud(url,action,body,fetcher);
 const local=mac=>load(storage,normalized(mac));
 function owns(mac){mac=normalized(mac);const rec=local(mac);return !!(rec?.ownerKey?.certificate&&rec.ownerKey?.private||rec?.claimed&&validCredential(rec.credential)||currentAccount()&&linked.get(mac)===currentAccount());}
 async function syncAccount(macs){
  const owner=currentAccount();if(!owner||!accountRequest)return;
  await Promise.all([...new Set(macs.map(normalized))].filter(validMac).map(async mac=>{
   const key=owner+':'+mac;if(pending.has(key)||Date.now()-(syncTimes.get(key)??0)<60000)return;
   const rec=local(mac),body={sensorMac:mac,...(rec?.claimed&&validCredential(rec.credential)?{credential:rec.credential}:{})};
   const task=Promise.resolve().then(()=>accountRequest('link',body)).then(result=>{
    if(currentAccount()!==owner)return;
    if(result.owned===true)linked.set(mac,owner);else if(linked.get(mac)===owner)linked.delete(mac);
   }).finally(()=>{pending.delete(key);syncTimes.set(key,Date.now());});
   pending.set(key,task);await task;
  }));
 }
 async function connect(io,mac,{code,claim=false}={}){
  mac=normalized(mac);if(!validMac(mac))throw Error('Confirm the sensor MAC before changing settings.');
  const status=parseStatus(await io.read());let rec=load(storage,mac);const owner=currentAccount();
  if(claim&&!rec?.claimed){
   if(!code)throw Error('Enter the sensor Ownership Code.');
   if(!validCredential(rec?.credential))rec={credential:hex(crypto.getRandomValues(new Uint8Array(32))),claimed:false};
   save(storage,mac,rec);
  }
  const hasCredential=validCredential(rec?.credential)&&(rec.claimed||claim);
  const localReady=status.localOwner!==null&&!!rec?.ownerKey?.private&&/^[a-f0-9]{128}$/i.test(rec.ownerKey.certificate??'');
  // A second phone on a linked Cloud account may still use its ordinary
  // online grant. Only enroll a new offline key for a fresh ownership claim
  // or an empty RAM owner slot; never overwrite another controller's key.
  const enroll=status.localOwner!==null&&!localReady&&(hasCredential||!!owner)&&(claim||status.localOwner===zeroOwner||status.localOwner===rec?.ownerKey?.public);
  if(enroll&&!rec?.ownerKey){
   rec={...rec,ownerKey:await createOwner()};
   save(storage,mac,rec); // persist before contacting registration or writing BLE
  }
  if(!localReady&&!hasCredential&&!owner)throw Error('Sign in to the owning Cloud account or register the sensor with its Ownership Code in Tank Setup.');
  if(!claim&&!enroll&&rec?.key&&rec.nonce===status.activeNonce&&status.activeNonce!=='0'.repeat(32)&&(localReady||hasCredential||rec.accountId===owner&&linked.get(mac)===owner))return session(io,rec,status.counter);
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const sensorKey=await crypto.subtle.importKey('raw',fromHex(status.sensorPublic),{name:'ECDH',namedCurve:'P-256'},false,[]);
  const secret=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:sensorKey},pair.privateKey,256));
  const clientPublic=hex(await crypto.subtle.exportKey('raw',pair.publicKey));
  const key=hex(await crypto.subtle.digest('SHA-256',join(new TextEncoder().encode('TS-SESSION-1'),secret,fromHex(status.challenge),fromHex(status.sensorPublic),fromHex(clientPublic))));secret.fill(0);
  const action=claim&&!rec?.claimed?'claim':'authorize';
  const transfer=rec?.transferToken&&rec.resetBoot!==status.sensorPublic&&status.localOwner===zeroOwner&&status.activeNonce==='0'.repeat(32)?{transferToken:rec.transferToken,resetBoot:rec.resetBoot}:{};
  let data;
  try{data=localReady?{}:await request(action,{sensorMac:mac,...(hasCredential?{credential:rec.credential}:{}),challenge:status.challenge,sensorPublic:status.sensorPublic,clientPublic,...(enroll?{ownerPublic:rec.ownerKey.public}:{}),...(action==='claim'?{ownershipCode:code,...transfer}:{})});}
  catch(error){if(owner&&!hasCredential&&error.code==='INVALID_SENSOR_OWNERSHIP')throw Error('Sensor authorization is not linked to this Cloud account. Open the app that originally registered the sensor while signed in to this account, then retry.');throw error;}
  if(owner!==currentAccount())throw Error('Cloud account changed. Reconnect to the sensor.');
  if(data.removalPending){
   if(status.version<3)throw Error('This sensor needs the transfer-capable firmware before completing deferred removal.');
   if(!/^[a-f0-9]{128}$/i.test(data.resetSignature??'')||!validCredential(data.transferToken))throw Error('Invalid reset-only authorization response.');
   // Persist before writing so a dropped ATT response or power failure can
   // recover on a new boot. A transfer is never represented as registered yet.
   rec={...rec,transferToken:data.transferToken,resetBoot:status.sensorPublic};
   save(storage,mac,rec);
   await send(io,5,join(fromHex(clientPublic),fromHex(data.resetSignature)));
   const verified=parseStatus(await io.read());
   if(verified.activeNonce!==status.challenge)throw Error('Sensor rejected the reset authorization.');
   await session(io,{key,nonce:status.challenge},verified.counter).authorize(0x31,new Uint8Array());
   const ack=parseStatus(await io.read());
   if(ack.activeNonce!=='0'.repeat(32)||ack.localOwner!==zeroOwner)throw Error('Sensor did not acknowledge transfer reset.');
   throw Object.assign(Error('Previous ownership reset. Waiting for the sensor to reboot before registration.'),{code:'SENSOR_TRANSFER_REBOOT'});
  }
  if(!localReady&&!/^[0-9a-f]{128}$/i.test(data.signature??''))throw Error('Invalid Cloud authorization response.');
  if(enroll){if(!/^[0-9a-f]{128}$/i.test(data.certificate??''))throw Error('Cloud has not enabled offline sensor registration.');rec={...rec,ownerKey:{...rec.ownerKey,certificate:data.certificate}};}
  // Persist the successful Cloud claim before BLE transfer: a failed write can
  // be safely retried using the same high-entropy credential.
  rec={...rec,transferToken:undefined,resetBoot:undefined,...(hasCredential?{credential:rec.credential,claimed:true}:{accountId:owner}),key,nonce:status.challenge};save(storage,mac,rec);if(owner&&!hasCredential)linked.set(mac,owner);
  if(localReady||enroll){
   // The certificate is public; the private key signs the fresh challenge.
   // Read after the certificate to flush batched relay transports.
   if(status.localOwner!==rec.ownerKey.public){
    await send(io,3,join(fromHex(rec.ownerKey.public),fromHex(rec.ownerKey.certificate)));
    const current=parseStatus(await io.read());
    if(current.challenge!==status.challenge||current.sensorPublic!==status.sensorPublic)throw Error('Sensor restarted during authorization. Retry.');
   }
   await send(io,4,join(fromHex(clientPublic),fromHex(await localGrant(rec.ownerKey,mac,status,clientPublic))));
  }else await send(io,1,join(fromHex(clientPublic),fromHex(data.signature)));
  const verified=parseStatus(await io.read());
  if(verified.activeNonce!==rec.nonce||((enroll||localReady)&&verified.localOwner!==rec.ownerKey.public))throw Error('Sensor did not accept authorization.');
  if(enroll||localReady){rec={...rec,localEnrolled:true};save(storage,mac,rec);}
  return session(io,rec,verified.counter);
 }
 function session(io,rec,counter){
  return {async authorize(target,payload){
   if(counter>=0xffffffff)throw Error('Reconnect to restore sensor authorization.');
   const proof=await commandProof(rec.key,rec.nonce,++counter,target,payload);
   await send(io,2,proof);
  }};
 }
 async function check(mac,code){
  mac=normalized(mac);if(!validMac(mac)||!code)throw Error('Enter the sensor Ownership Code.');
  let rec=load(storage,mac);
  if(rec?.claimed)return;
  if(!validCredential(rec?.credential))rec={credential:hex(crypto.getRandomValues(new Uint8Array(32))),claimed:false};
  save(storage,mac,rec);
  await request('check',{sensorMac:mac,ownershipCode:code,credential:rec.credential});
 }
 async function clear(mac,io){
  mac=normalized(mac);if(!owns(mac)||local(mac)?.cleared)return;
  const auth=await connect(io,mac);await auth.authorize(0x30,new Uint8Array());
  const rec=local(mac);save(storage,mac,{...rec,key:undefined,nonce:undefined,cleared:true});
 }
 async function factoryReset(mac,io,{beforeReset=()=>{}}={}){
  mac=normalized(mac);if(!owns(mac))throw Error('Sign in to the owning account before resetting this sensor.');
  // A suspended browser may have sent the reset but lost its final status read.
  // A reboot alone is not proof of a factory reset; retry the write only
  // after the potentially pending reset has finished rebooting.
  const prior=local(mac);
  if(prior?.resetAttemptPublic){
   const observed=parseStatus(await io.read());
   if(observed.sensorPublic===prior.resetAttemptPublic&&observed.activeNonce==='0'.repeat(32))throw Error('Sensor reset was sent; waiting for a new boot. Keep the sensor powered or power-cycle it before retrying.');
  }
  const auth=await connect(io,mac);const before=parseStatus(await io.read());
  beforeReset();
  save(storage,mac,{...local(mac),resetAttemptPublic:before.sensorPublic});
  await auth.authorize(0x31,new Uint8Array());
  const acknowledged=parseStatus(await io.read());
  if(acknowledged.sensorPublic!==before.sensorPublic||acknowledged.activeNonce!=='0'.repeat(32))throw Error('Sensor did not acknowledge factory reset. Update sensor firmware to 0.1.20 or newer.');
  const rec=local(mac);save(storage,mac,{...rec,key:undefined,nonce:undefined,cleared:false,resetAttemptPublic:undefined,resetPublic:before.sensorPublic});
  return before.sensorPublic;
 }
 async function confirmFactoryReset(mac,io){
  mac=normalized(mac);const rec=local(mac);
  if(!rec?.resetPublic)throw Error('Request a factory reset first.');
  const after=parseStatus(await io.read());
  if(after.sensorPublic===rec.resetPublic||after.activeNonce!=='0'.repeat(32)||(after.localOwner!==null&&after.localOwner!==zeroOwner))throw Error('Sensor has not confirmed a factory reboot. Keep it powered and retry.');
  save(storage,mac,{...rec,resetPublic:undefined,resetAttemptPublic:undefined,cleared:true,factoryConfirmed:true});
 }
 async function release(mac,{removeTank=false}={}){
  mac=normalized(mac);const rec=load(storage,mac);
  if(!owns(mac))return;
  if(!rec?.cleared||(rec.localEnrolled&&!rec.factoryConfirmed))throw Error('Connect to the sensor to clear its authorization before removing it. Local ownership requires a verified factory reset.');
  const result=await request('release',{sensorMac:mac,...(validCredential(rec.credential)?{credential:rec.credential}:{}),...(removeTank?{removeTank:true}:{})});
  linked.delete(mac);storage.removeItem(keyName(mac));return result;
 }
 // Remote removal is an authenticated registration action; keep no usable
 // credential on this installation after the server accepts it.
 async function requestRelease(mac){
  mac=normalized(mac);const rec=local(mac);
  if(!validMac(mac)||(!validCredential(rec?.credential)&&!currentAccount()))throw Error('Use the phone that originally registered the sensor or sign in to its owning account.');
  const result=await request('request-release',{sensorMac:mac,...(validCredential(rec?.credential)?{credential:rec.credential}:{})});
  if(!result?.ok)throw Error('Registration service did not confirm removal.');
  linked.delete(mac);storage.removeItem(keyName(mac));return result;
 }
 async function releaseCloudOnly(mac){return requestRelease(mac);}
 async function importLocalBackup(backup){
  const m=String(backup??'').match(/^TSS1\.([A-F0-9]{12})\.([a-f0-9]{64})\.([a-f0-9]{64})\.(04[a-f0-9]{128})\.([a-f0-9]{128})$/);
  if(!m)throw Error('Invalid sensor ownership backup.');
  const [,mac,credential,d,pub,certificate]=m,prior=local(mac);
  if(prior?.claimed&&prior.credential!==credential)throw Error('This phone already holds a different credential for this sensor. Remove its prior registration first.');
  const b64=a=>btoa(String.fromCharCode(...a)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const publicBytes=fromHex(pub),jwk={kty:'EC',crv:'P-256',x:b64(publicBytes.slice(1,33)),y:b64(publicBytes.slice(33)),d:b64(fromHex(d)),ext:true,key_ops:['sign']};
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const verifier=await crypto.subtle.importKey('raw',publicBytes,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const message=new TextEncoder().encode('TroutSense ownership backup validation');
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verifier,await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,message),message))throw Error('Ownership backup private/public keys do not match.');
  save(storage,mac,{credential,claimed:true,localEnrolled:true,ownerKey:{public:pub,private:jwk,certificate}});return mac;
 }
 async function exportLocalCredential(mac){
  mac=normalized(mac);const rec=local(mac),owner=rec?.ownerKey;
  if(!validMac(mac)||!owner?.private?.d||!owner.certificate)throw Error('Register or restore this sensor’s offline credential first.');
  const d=Uint8Array.from(atob(owner.private.d.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-owner.private.d.length%4)%4)),c=>c.charCodeAt(0));
  if(d.length!==32||!/^[a-f0-9]{128}$/i.test(owner.certificate))throw Error('Invalid local sensor credential.');
  return {sensorMac:mac,privateKey:hex(d),certificate:owner.certificate};
 }
 return {owns,connect,check,clear,exportLocalCredential,importLocalBackup,factoryReset,confirmFactoryReset,release,requestRelease,releaseCloudOnly,syncAccount,factoryConfirmed:mac=>!!load(storage,normalized(mac))?.factoryConfirmed,factoryResetPending:mac=>!!load(storage,normalized(mac))?.resetPublic,cleared:mac=>!!load(storage,normalized(mac))?.cleared};
}

// Allow one verified factory reboot between recipient registration attempts.
export async function claimWithTransfer(withSession,connect,{report=()=>{},wait=()=>new Promise(r=>setTimeout(r,5000)),check=()=>{}}={}){
 try{return await withSession(connect);}
 catch(error){if(error?.code!=='SENSOR_TRANSFER_REBOOT')throw error;}
 report('Previous ownership reset. Waiting for sensor to restart…');await wait();check();
 return withSession(connect);
}
