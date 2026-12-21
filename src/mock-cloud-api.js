import {validEmail,EMAIL_RULE,validUsername,validNewPassword,validLoginPassword,USERNAME_RULE,PASSWORD_RULE} from './account-policy.js';
import {evaluate,alertText,resetAlertState,sameBurst,validTank} from './model.js';
import {tankColorKey} from './tank-colors.js';
import {DEMO_SENSORS} from './demo-hardware.js';
import {RELAY_MANIFEST,relayUpdateBusy} from './virtual-relay.js';
export const DEMO_CLAIM_CODE='DEMO-0010';
export const DEFAULT_CLOUD_URL='https://emulated-api.invalid';
export const SAMPLE_ACCOUNT='demo-account';
export const SAMPLE_PASSWORD='demo-only';
export const SAMPLE_EMAIL='demo-account@example.invalid';
// Issued code pool: no code is bound to a MAC until provisioning succeeds.
const ownershipCodes=new Set([DEMO_CLAIM_CODE,'DEMO-0011','DEMO-0012']);
export const API_PREFIX='/api/v1';
const clone=x=>JSON.parse(JSON.stringify(x));
function provisionAlerts(account,patch){
 if(patch===undefined)return account.alerts;
 const invalid=()=>reject(400,'INVALID_NOTIFICATION_SETTINGS','Check the notification email address.','notificationEmail');
 if(!patch||typeof patch!=='object'||Array.isArray(patch))invalid();
 const {enablePush=account.alerts.enablePush,enableEmail=account.alerts.enableEmail,email=account.alerts.email||account.email||''}=patch;
 if(typeof enablePush!=='boolean'||typeof enableEmail!=='boolean'||typeof email!=='string'||((email.trim()||enableEmail)&&!validEmail(email.trim())))invalid();
 return {enablePush,enableEmail,email:email.trim()};
}
const blankAlerts=()=>({enableEmail:false,email:'',enablePush:true});
const token=()=>crypto.randomUUID()+crypto.randomUUID();
const reject=(status,code,message,field)=>{throw Object.assign(Error(message),{status,code,field});};
const passwordDigest=async p=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(p)))).join(',');
function validReading(r,now){return r&&Number.isInteger(r.packetId)&&r.packetId>=0&&r.packetId<=255&&typeof r.fingerprint==='string'&&/^[0-9a-f]{2,64}$/i.test(r.fingerprint)&&(r.distanceMm===null||Number.isInteger(r.distanceMm)&&r.distanceMm>=0&&r.distanceMm<=65535)&&Number.isFinite(r.observedAt)&&r.observedAt<=now+5000&&r.observedAt>=now-86400000;}
const safeReading=r=>({packetId:r.packetId,fingerprint:r.fingerprint,observedAt:r.observedAt,distanceMm:r.distanceMm,...Object.fromEntries(['batteryPct','voltageV','temperatureC','rssi'].map(k=>[k,Number.isFinite(r[k])?r[k]:null]))});

const healthStates=new Set(['idle','downloading','verifying','restarting','checking','confirmed','failed','rolledBack']);
function safeHealth(h,now){
 const time=x=>x===null||(Number.isFinite(x)&&x>=0&&x<=now+5000);
 const rssi=x=>x===null||(Number.isFinite(x)&&x>=-127&&x<=0);
 const u=h?.update;
 if(!h||!Number.isFinite(h.observedAt)||!time(h.observedAt)||!Number.isInteger(h.uptimeSeconds)||h.uptimeSeconds<0||!/^\d+\.\d+\.\d+$/.test(h.firmwareVersion??'')||typeof h.network!=='string'||h.network.length>80||typeof h.wifiConnected!=='boolean'||!rssi(h.wifiRssi)||!time(h.lastUpload)||!Number.isInteger(h.queuedReadings)||h.queuedReadings<0||h.queuedReadings>50||!u||!healthStates.has(u.state)||!Number.isFinite(u.progress)||u.progress<0||u.progress>100||typeof u.message!=='string'||u.message.length>200||(u.target!==null&&u.target!==RELAY_MANIFEST.version)||(u.jobId!==null&&(typeof u.jobId!=='string'||u.jobId.length>80))||!h.sensors||typeof h.sensors!=='object'||Array.isArray(h.sensors))reject(400,'INVALID_HEALTH','Invalid relay health report.');
 const sensors={};for(const [mac,s] of Object.entries(h.sensors)){
  if(!DEMO_SENSORS.some(x=>x.mac===mac)||!s||!Number.isFinite(s.observedAt)||!time(s.observedAt)||!rssi(s.rssi))reject(400,'INVALID_HEALTH','Invalid sensor reception report.');
  sensors[mac]={observedAt:s.observedAt,rssi:s.rssi};
 }
 return {observedAt:h.observedAt,firmwareVersion:h.firmwareVersion,uptimeSeconds:h.uptimeSeconds,network:h.network,wifiConnected:h.wifiConnected,wifiRssi:h.wifiRssi,lastUpload:h.lastUpload,lastCloudContact:now,queuedReadings:h.queuedReadings,sensors,update:{state:u.state,progress:u.progress,target:u.target,jobId:u.jobId,message:u.message}};
}
// In-memory HTTP contract emulator only. No requests leave the browser.
// No handler exposes account stores, passwords, or device keys in read responses.
export class MockCloudApi {
 #accounts=new Map();#sessions=new Map();#relays=new Map();#keys=new Map();#usedCodes=new Map();
 online=true;activity=[];
 request({url,method,path,bearer='',body=null,now=Date.now()}){
  const finish=(status,data)=>{this.activity.unshift({method,path,status});this.activity=this.activity.slice(0,30);return clone({status,body:data});};
  const failure=e=>finish(e.status??500,{error:{code:e.code??'INTERNAL',message:e.status?e.message:'Mock API internal error',...(e.field?{field:e.field}:{})}});
  try{
   if(!this.online)reject(503,'UNAVAILABLE','Cloud API is unavailable. Try again later.');
   const result=this.#route(url,method,path,bearer,clone(body),now);
   return result instanceof Promise?result.then(x=>finish(...x),failure):finish(...result);
  }catch(e){return failure(e);}
 }
 #owner(url,id){return this.#relays.get(JSON.stringify([url,id]));}
 #account(url,bearer){const a=this.#sessions.get(bearer);if(!a||a.url!==url)reject(401,'SESSION_REQUIRED','Sign in to a cloud account first.');return a;}
 #device(url,bearer,id){const d=this.#keys.get(bearer);if(!d||d.url!==url||d.id!==id)reject(401,'DEVICE_CREDENTIAL_REQUIRED','Valid relay credential required.');return d;}
 #public(a){return {id:a.id,url:a.url,name:a.name,email:a.email,emailVerified:true,emailSimulated:true,alerts:a.alerts,relayIds:[...this.#relays.values()].filter(d=>d.owner===a).map(d=>d.id)};}
 #session(a){const sessionToken=token();this.#sessions.set(sessionToken,a);return {sessionToken,account:this.#public(a)};}
 #checkClaim(url,id,code){
  if(typeof id!=='string'||!/^[0-9A-F]{12}$/.test(id))reject(400,'INVALID_RELAY_ID','Invalid relay MAC address.');
  if(this.#owner(url,id))reject(409,'RELAY_CLAIMED','This relay has already been registered. Sign in as the owner.');
  const normalized=String(code??'').trim().toUpperCase();
  if(!ownershipCodes.has(normalized))reject(403,'INVALID_OWNERSHIP_CODE','Invalid ownership code.','code');
  const key=JSON.stringify([url,normalized]);
  if(this.#usedCodes.has(key))reject(409,'OWNERSHIP_CODE_USED','Ownership code has already been used.','code');
  return key;
 }
 #claim(a,id,code){
  const d=this.#owner(a.url,id);
  if(d?.owner===a)return {relayId:id,alreadyOwned:true};
  if(d)reject(409,'RELAY_CLAIMED','This relay is already registered to another demo account.');
  const codeKey=this.#checkClaim(a.url,id,code);
  const deviceToken=token(),device={id,url:a.url,owner:a,tanks:new Map(),lastSeen:null,health:null,job:null};
  this.#relays.set(JSON.stringify([a.url,id]),device);this.#keys.set(deviceToken,device);this.#usedCodes.set(codeKey,id);
  return {relayId:id,deviceToken};
 }
 async #authenticate(url,body,create,provision=false){
  const name=body.username,password=body.password;
  if(!validUsername(name))reject(400,'INVALID_ACCOUNT',USERNAME_RULE,'account');
  const key=JSON.stringify([url,name.toLowerCase()]);
  const old=this.#accounts.get(key);
  // The bundled demo login is always available in a fresh emulator. Lazily
  // initialize only the exact published fixture, never an arbitrary account.
  const sampleLogin=!create&&!provision&&!old&&url===DEFAULT_CLOUD_URL&&name.toLowerCase()===SAMPLE_ACCOUNT&&password===SAMPLE_PASSWORD;
  if(sampleLogin){create=true;body.email=SAMPLE_EMAIL;}
  // Provisioning chooses create or authenticate inside the same atomic claim.
  if(provision)create=!old;
  if(create&&!validNewPassword(password))reject(400,'INVALID_ACCOUNT',PASSWORD_RULE,'password');
  if(create&&!validEmail(body.email))reject(400,'INVALID_EMAIL',EMAIL_RULE,'email');
  if(!create&&!validLoginPassword(password))reject(401,'INVALID_LOGIN','Invalid demo account or password.','password');
  // Fast digest and short-lived memory are MOCK only, not a production password KDF.
  const digest=await passwordDigest(password);
  if(create&&old)reject(409,'ACCOUNT_EXISTS','Demo account already exists. Sign in instead.');
  if(!create&&(!old||old.digest!==digest))reject(401,'INVALID_LOGIN','Invalid demo account or password.','password');
  if(provision)this.#checkClaim(url,body.relayId,body.ownershipCode);
  const a=old??{id:crypto.randomUUID(),url,name,email:body.email.toLowerCase(),digest,configuration:null,configurationRevision:0,alerts:blankAlerts(),readings:new Map(),states:new Map(),rules:new Map(),events:[]};
  const alerts=provision?provisionAlerts(a,body.alerts):a.alerts;
  const claim=provision?this.#claim(a,body.relayId,body.ownershipCode):null;
  if(claim&&!claim.alreadyOwned)a.alerts=alerts;
  if(!old)this.#accounts.set(key,a);
  return [create&&!sampleLogin?201:200,{...this.#session(a),...(claim?{claim}:{})}];
 }
 #route(url,method,path,bearer,b,now){
  const p=path.slice(API_PREFIX.length);
  if(!path.startsWith(API_PREFIX+'/'))reject(404,'NOT_FOUND','Unknown API endpoint.');
  if(method==='POST'&&p==='/accounts')return this.#authenticate(url,b??{},true);
  if(method==='POST'&&p==='/sessions')return this.#authenticate(url,b??{},false);
  if(method==='POST'&&p==='/provision')return this.#authenticate(url,b??{},false,true);
  const match=/^\/relays\/([0-9A-F]{12})\/(configuration|readings|health|firmware)$/.exec(p);
  if(match&&method==='POST'&&match[2]==='readings'){
   const d=this.#device(url,bearer,match[1]),a=d.owner,t=d.tanks.get(b?.tankId),r=b?.reading;
   if(!t||t.sensorMac!==b.sensorMac)reject(403,'UNASSIGNED_SENSOR','Sensor is not assigned to this relay.');
   if(!validReading(r,now))reject(400,'INVALID_READING','Invalid reading.');
   d.lastSeen=now;
   const old=a.readings.get(t.id);
   if(old&&(r.observedAt<=old.observedAt||sameBurst(old,r)))return [200,{accepted:false}];
   const safe=safeReading(r);a.readings.set(t.id,safe);
   const previous=a.states.get(t.id),x=evaluate(t,safe,previous,now,true);
   // A disabled delivery channel must not consume the cooldown.
   if(x.event&&!a.alerts.enableEmail&&!a.alerts.enablePush){x.state.lastSent=previous?.lastSent??null;x.state.pendingInitial=x.event==='initial';}
   a.states.set(t.id,x.state);
   if(x.event&&(a.alerts.enableEmail||a.alerts.enablePush)){
    a.events.unshift({id:crypto.randomUUID(),tankId:t.id,kind:x.event,time:now,text:alertText(t,x.percent),email:a.alerts.enableEmail,push:a.alerts.enablePush});a.events=a.events.slice(0,30);
   }
   return [200,{accepted:true}];
  }
  if(match&&method==='POST'&&match[2]==='health'){
   const d=this.#device(url,bearer,match[1]),h=b?.health;
   d.health=safeHealth(h,now);d.lastSeen=now;
   if(d.job&&h.update.jobId===d.job.id){d.job={...d.job,state:h.update.state,progress:h.update.progress,message:h.update.message};}
   if(d.job?.state==='queued'&&h.firmwareVersion===d.job.version&&h.update.state==='confirmed')d.job={...d.job,state:'confirmed',progress:100,message:'Firmware installed and confirmed.'};
   const command=d.job?.state==='queued'?{id:d.job.id,version:d.job.version}:null;
   return [200,{ok:true,command}];
  }
  const a=this.#account(url,bearer);
  if(method==='POST'&&p==='/accounts/current/delete')return (async()=>{
   if(b?.confirm!==true)reject(400,'CONFIRM_DELETE','Confirm permanent deletion.');
   if(!validLoginPassword(b?.password)||await passwordDigest(b.password)!==a.digest)reject(401,'INVALID_LOGIN','Invalid demo account or password.');
   for(const [key,value] of this.#sessions)if(value===a)this.#sessions.delete(key);
   for(const [key,value] of this.#keys)if(value.owner===a)this.#keys.delete(key);
   for(const [key,value] of this.#relays)if(value.owner===a)this.#relays.delete(key);
   this.#accounts.delete(JSON.stringify([url,a.name.toLowerCase()]));return [200,{ok:true}];
  })();
  if(method==='GET'&&p==='/sessions/current')return [200,{account:this.#public(a)}];
  if(method==='DELETE'&&p==='/sessions/current'){this.#sessions.delete(bearer);return [200,{ok:true}];}
  if(method==='POST'&&p==='/relay-claims'){
   const alerts=provisionAlerts(a,b?.alerts),claim=this.#claim(a,b?.relayId,b?.ownershipCode);
   if(!claim.alreadyOwned)a.alerts=alerts;
   return [200,{claim,account:this.#public(a)}];
  }
  if(method==='GET'&&p==='/configuration')return [200,{tanks:a.configuration,revision:a.configurationRevision}];
  if(method==='PUT'&&p==='/configuration'){
   const tanks=b?.tanks;
   if(!Array.isArray(tanks)||tanks.length>50||!tanks.every(t=>validTank(t)&&DEMO_SENSORS.some(s=>s.mac===t.sensorMac))||new Set(tanks.map(t=>t.id)).size!==tanks.length||new Set(tanks.map(t=>t.sensorMac)).size!==tanks.length)reject(400,'INVALID_CONFIGURATION','Invalid tank or sensor configuration.');
   if(b.revision!==a.configurationRevision)reject(409,'CONFIGURATION_CHANGED','Cloud tank settings have changed. Sign in again to review them.');
   // Explicitly allowlist configuration only: no readings, device IDs, or alert history.
   a.configuration=tanks.map(t=>({id:t.id,name:t.name,color:tankColorKey(t),fullMm:t.fullMm,emptyMm:t.emptyMm,sensorMac:t.sensorMac,...(t.radarMinutes!=null?{radarMinutes:t.radarMinutes}:{}),alert:{enabled:t.alert.enabled,direction:t.alert.direction,threshold:t.alert.threshold,confirm:t.alert.confirm,repeatMinutes:t.alert.repeatMinutes,hysteresis:t.alert.hysteresis}}));
   return [200,{tanks:a.configuration,revision:++a.configurationRevision}];
  }
  if(method==='GET'&&p==='/firmware/relay')return [200,{manifest:RELAY_MANIFEST}];
  if(match&&method==='POST'&&match[2]==='firmware'){
   const d=this.#owner(url,match[1]);if(d?.owner!==a)reject(403,'NOT_OWNER','This relay belongs to another account.');
   if(b?.version!==RELAY_MANIFEST.version||d.health?.firmwareVersion===b.version)reject(400,'NO_UPDATE','No newer supported firmware is available.');
   if(relayUpdateBusy(d.job?.state)||relayUpdateBusy(d.health?.update?.state))reject(409,'UPDATE_BUSY','A relay firmware update is already running.');
   d.job={id:crypto.randomUUID(),version:b.version,state:'queued',progress:0,message:'Waiting for relay to connect.'};
   return [202,{job:d.job}];
  }
  if(match&&method==='PUT'&&match[2]==='configuration'){
   const d=this.#owner(url,match[1]);if(d?.owner!==a)reject(403,'NOT_OWNER','This relay belongs to another account.');
   const tanks=b?.tanks;
   if(!Array.isArray(tanks)||tanks.length>50||!tanks.every(t=>validTank(t)&&DEMO_SENSORS.some(s=>s.mac===t.sensorMac))||new Set(tanks.map(t=>t.id)).size!==tanks.length||new Set(tanks.map(t=>t.sensorMac)).size!==tanks.length)reject(400,'INVALID_CONFIGURATION','Invalid tank or sensor configuration.');
   d.tanks=new Map(tanks.map(t=>[t.id,t]));
   for(const t of tanks){const rule=JSON.stringify([t.sensorMac,t.fullMm,t.emptyMm,t.alert]);if(a.rules.get(t.id)!==rule){a.rules.set(t.id,rule);a.states.set(t.id,resetAlertState(a.states.get(t.id)));}}
   for(const id of a.readings.keys())if(![...this.#relays.values()].some(x=>x.owner===a&&x.tanks.has(id)))a.readings.delete(id);
   return [200,{ok:true}];
  }
  if(method==='GET'&&p==='/readings/latest')return [200,{readings:Object.fromEntries(a.readings),alertStates:Object.fromEntries([...a.states].filter(([id])=>a.readings.has(id)))}];
  if(method==='GET'&&p==='/relays')return [200,{relays:[...this.#relays.values()].filter(d=>d.owner===a).map(d=>({relayId:d.id,lastSeen:d.lastSeen,tankIds:[...d.tanks.keys()],health:d.health,job:d.job}))}];
  if(method==='PUT'&&p==='/notifications'){
   const email=String(b?.email??'').trim();
   if((b?.enableEmail||email)&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))reject(400,'INVALID_EMAIL','Enter a valid alert email.');
   a.alerts={enableEmail:!!b?.enableEmail,email,enablePush:!!b?.enablePush};return [200,{alerts:a.alerts}];
  }
  if(method==='GET'&&p==='/notifications/events')return [200,{events:a.events}];
  reject(404,'NOT_FOUND','Unknown API endpoint.');
 }
}
