// Accountless ownership remains supported; signed-in owners may link the original credential.
// The Cloud signs a fresh challenge, the phone and sensor derive a volatile
// ECDH key, and every protected write uses a one-use SHA-256 HMAC.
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
 const b=bytes(raw);if(b.length!==102||b[0]!==1||b[17]!==4)throw Error('Invalid sensor authorization status.');
 return {challenge:hex(b.slice(1,17)),sensorPublic:hex(b.slice(17,82)),activeNonce:hex(b.slice(82,98)),counter:new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(98,true)};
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
 function owns(mac){mac=normalized(mac);const rec=local(mac);return !!(rec?.claimed&&validCredential(rec.credential)||currentAccount()&&linked.get(mac)===currentAccount());}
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
  if(!hasCredential&&!owner)throw Error('Sign in to the owning Cloud account or register the sensor with its Ownership Code in Tank Setup.');
  if(!claim&&rec?.key&&rec.nonce===status.activeNonce&&status.activeNonce!=='0'.repeat(32)&&(hasCredential||rec.accountId===owner&&linked.get(mac)===owner))return session(io,rec,status.counter);
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const sensorKey=await crypto.subtle.importKey('raw',fromHex(status.sensorPublic),{name:'ECDH',namedCurve:'P-256'},false,[]);
  const secret=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:sensorKey},pair.privateKey,256));
  const clientPublic=hex(await crypto.subtle.exportKey('raw',pair.publicKey));
  const key=hex(await crypto.subtle.digest('SHA-256',join(new TextEncoder().encode('TS-SESSION-1'),secret,fromHex(status.challenge),fromHex(status.sensorPublic),fromHex(clientPublic))));secret.fill(0);
  const action=claim&&!rec?.claimed?'claim':'authorize';
  let data;
  try{data=await request(action,{sensorMac:mac,...(hasCredential?{credential:rec.credential}:{}),challenge:status.challenge,sensorPublic:status.sensorPublic,clientPublic,...(action==='claim'?{ownershipCode:code}:{})});}
  catch(error){if(owner&&!hasCredential&&error.code==='INVALID_SENSOR_OWNERSHIP')throw Error('Sensor authorization is not linked to this Cloud account. Open the app that originally registered the sensor while signed in to this account, then retry.');throw error;}
  if(owner!==currentAccount())throw Error('Cloud account changed. Reconnect to the sensor.');
  if(!/^[0-9a-f]{128}$/i.test(data.signature??''))throw Error('Invalid Cloud authorization response.');
  // Persist the successful Cloud claim before BLE transfer: a failed write can
  // be safely retried using the same high-entropy credential.
  rec={...(hasCredential?{credential:rec.credential,claimed:true}:{accountId:owner}),key,nonce:status.challenge};save(storage,mac,rec);if(owner&&!hasCredential)linked.set(mac,owner);
  await send(io,1,join(fromHex(clientPublic),fromHex(data.signature)));
  const verified=parseStatus(await io.read());
  if(verified.activeNonce!==rec.nonce)throw Error('Sensor did not accept authorization.');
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
  if(after.sensorPublic===rec.resetPublic||after.activeNonce!=='0'.repeat(32))throw Error('Sensor has not confirmed a factory reboot. Keep it powered and retry.');
  save(storage,mac,{...rec,resetPublic:undefined,resetAttemptPublic:undefined,cleared:true,factoryConfirmed:true});
 }
 async function release(mac,{removeTank=false}={}){
  mac=normalized(mac);const rec=load(storage,mac);
  if(!owns(mac))return;
  if(!rec?.cleared)throw Error('Connect to the sensor to clear its authorization before removing it.');
  const result=await request('release',{sensorMac:mac,...(validCredential(rec.credential)?{credential:rec.credential}:{}),...(removeTank?{removeTank:true}:{})});
  linked.delete(mac);storage.removeItem(keyName(mac));return result;
 }
 // Explicit cloud-only recovery requires the current owner; it does not
 // represent or pretend to verify a physical reset.
 async function releaseCloudOnly(mac){
  mac=normalized(mac);if(!currentAccount()||!accountRequest)throw Error('Sign in to the Cloud account to remove this sensor.');
  const result=await accountRequest('release',{sensorMac:mac,removeTank:true});
  linked.delete(mac);storage.removeItem(keyName(mac));return result;
 }
 return {owns,connect,check,clear,factoryReset,confirmFactoryReset,release,releaseCloudOnly,syncAccount,factoryConfirmed:mac=>!!load(storage,normalized(mac))?.factoryConfirmed,factoryResetPending:mac=>!!load(storage,normalized(mac))?.resetPublic,cleared:mac=>!!load(storage,normalized(mac))?.cleared};
}
