import {decodeSeriesStatus} from './protocol.js';
import {AUTH_SERVICE,AUTH_STATUS,AUTH_CONTROL,sensorAuthorization,claimWithTransfer} from './sensor-auth.js';
import {tankRangeConfig} from './detector.js';
import {powerTransport,legacyPower,powerForSensor} from './power-settings.js';
import {decodeAdvertisedVersion} from './device-versions.js';
import {connectSensorWindow,SENSOR_CONNECT_WINDOW_MS} from './firmware-update.js';
import {relayId} from './relay.js';
import {RELAY_GATT,readNetworkScan,connectRelayWifi,verifyRelayWifi,installRelayCredential,readRelayDiagnostics,readPublicRelayDiagnostics,restartPhysicalRelay} from './relay-wifi.js';
import {sensorAdvertisement} from './sensor-advertisement.js';
import {sensorMac} from './sensor-identity.js';
import {Smp,SMP_SERVICE,SMP_CHAR,OTA_SERVICE,OTA_MODEL,MODEL,bytes} from './smp.js';
import { Capacitor } from '@capacitor/core';
import {bluetoothScope} from './bluetooth-session.js';
import { BleClient as RawBleClient, BluetoothLe } from '@capacitor-community/bluetooth-le';
import { LocalNotifications } from '@capacitor/local-notifications';
import { BTHOME,GATT,servicePayload,hex,view,decodeSnapshot,decodeReadNowTelemetry,decodeCurvePage,configBytes,u32 } from './protocol.js';
const BleClient=new Proxy(RawBleClient,{get(target,key){
 const fn=target[key];if(typeof fn!=='function')return fn;
 const bound=fn.bind(target);
 return ['read','write','writeWithoutResponse','startNotifications','connect'].includes(key)?(...args)=>{
  const scope=bluetoothScope();return scope?scope.guard(bound)(...args):bound(...args);
 }:bound;
}});
const scopedIO=(scope,io)=>scope?Object.fromEntries(Object.entries(io).map(([key,fn])=>[key,typeof fn==='function'?scope.guard(fn):fn])):io;
function sessionStatus(scope,report=()=>{}){return (message,timing)=>{scope?.check();if(typeof message==='string')scope?.report(message,timing);report(message,timing);};}
// The high-level BleClient serializes calls; use the underlying plugin for an
// immediate native disconnect instead of queuing behind a pending connect/read.
const cancelNative=id=>BluetoothLe.disconnect({deviceId:id,timeout:5000});
function connectCleanup(scope,disconnect){let cancellation;const off=scope?.onCancel(()=>{cancellation=Promise.resolve().then(disconnect).catch(()=>{});return cancellation;});return async()=>{off?.();await cancellation;};}
export const native=Capacitor.isNativePlatform();
let scanning=false,initialized=false;
let sensorAuth=null,resolveSensorMac=()=>null;
export function configureSensorAuthorization(url,resolve,options={}){sensorAuth=sensorAuthorization({url,...options});resolveSensorMac=resolve;}
export const sensorOwned=mac=>sensorAuth?.owns(mac)??false;
export const syncSensorOwnership=macs=>sensorAuth?.syncAccount(macs);
const migrationCodes=new Map();
export const hasSensorMigration=mac=>migrationCodes.has(mac);
export async function prepareSensorMigration(mac,code){
 await sensorAuth.check(mac,code);
 migrationCodes.set(mac,code);
}

const missingAuth=e=>e?.name==='NotFoundError'||/service.*(not found|does not exist|unavailable|not available|missing|not supported)|characteristic.*(not found|does not exist|unavailable|not available|missing|not supported)/i.test(e?.message??'');
const targetFor=ch=>({[GATT.config]:0x12,[GATT.measure]:0x14,[GATT.power]:0x15,[GATT.floor]:2,[GATT.diameter]:1})[ch];
const asView=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
function nativeAuthIO(id){return {read:()=>BleClient.read(id,AUTH_SERVICE,AUTH_STATUS),write:b=>BleClient.write(id,AUTH_SERVICE,AUTH_CONTROL,asView(b))};}
function webAuthIO(server){let service;const scope=bluetoothScope();const ch=async uuid=>{service??=await server.getPrimaryService(AUTH_SERVICE);return service.getCharacteristic(uuid);};return scopedIO(scope,{read:async()=> (await ch(AUTH_STATUS)).readValue(),write:async b=>{const c=await ch(AUTH_CONTROL);scope?.check();return c.writeValueWithResponse?c.writeValueWithResponse(b):c.writeValue(b);}});}
function protectedIO(id,io,authIO){
 let auth,legacy=false;
 async function authorize(target,data){
  if(!target)return;
  if(!auth&&!legacy){
   try{await authIO.read();}catch(e){if(missingAuth(e)){legacy=true;return;}throw e;}
   if(!sensorAuth)throw Error('Sensor authorization is unavailable.');
   const mac=resolveSensorMac(id),code=migrationCodes.get(mac);auth=await sensorAuth.connect(authIO,mac,{claim:!!code,code});if(code)migrationCodes.delete(mac);
  }
  if(auth)await auth.authorize(target,data);
 }
 return {...io,authorize,authIO,write:async(ch,d)=>{await authorize(targetFor(ch),d);return io.write(ch,d);}};
}

// Browser path mirrors the existing XM126 flasher, independently of the native plugin.
let webScan=null,webStarting=false,webEpoch=0,webCallback=null,webListener=null,webRawCallback=null;
const webSeen=new Map(),relaySeen=new Map(),authorized=new Map();
const browser=()=>globalThis.navigator?.bluetooth;
export function capabilities(){const bt=browser();return {native,secure:globalThis.isSecureContext===true,bluetooth:!!bt,direct:typeof bt?.requestLEScan==='function',watch:typeof globalThis.BluetoothDevice?.prototype?.watchAdvertisements==='function',pair:typeof bt?.requestDevice==='function'};}
function ingestAdvertisement(e){
 const id=e.device?.id;if(!id||!webCallback)return;webRawCallback?.(id);
 const rid=relayId(e.name)||relayId(e.device.name)||relaySeen.get(id);
 if(rid){relaySeen.set(id,rid);webCallback({id:rid,transportId:id,kind:'relay',name:'TankRelay-'+rid,rssi:e.rssi??null});return;}
 let bytes=null;e.serviceData?.forEach((v,key)=>{if([BTHOME,'fcd2'].includes(String(key).toLowerCase()))bytes=v;});
 const sensor=sensorAdvertisement({names:[e.name,e.device.name,webSeen.get(id)],bytes,rssi:e.rssi??null});
 if(!sensor)return;
 if(sensor.name!=='XM126')webSeen.set(id,sensor.name);
 webCallback({id,...sensor,firmwareVersion:decodeAdvertisedVersion(e.serviceData)});
}
function stopDirect(){if(webScan){try{webScan.stop();}catch{}webScan=null;}if(webListener){browser()?.removeEventListener('advertisementreceived',webListener);webListener=null;}}
export async function pairDiagnostics(){const bt=browser();if(native||!bt?.requestDevice)throw Error('Browser diagnostic pairing is unavailable.');const device=await bt.requestDevice({filters:[{namePrefix:'XM126'}],optionalServices:[BTHOME,GATT.diagnostics,GATT.geometry,AUTH_SERVICE]});authorized.set(device.id,device);webSeen.set(device.id,device.name||'XM126');return {id:device.id,name:device.name||'XM126'};}
async function browserScan(cb,onRaw){
 const bt=browser(),c=capabilities();if(!c.direct)throw Error('Direct advertisement scanning is unavailable. Enable Experimental Web Platform features or use the native app.');
 if(webStarting)throw Error('Bluetooth permission request already open.');
 if(webScan?.active){webCallback=cb;webRawCallback=onRaw;return;}
 stopDirect();webCallback=cb;webRawCallback=onRaw;const epoch=webEpoch;webStarting=true;
 webListener=e=>{if(epoch===webEpoch&&(webStarting||webScan?.active))ingestAdvertisement(e);};bt.addEventListener('advertisementreceived',webListener);
 try{
  const scan=await bt.requestLEScan({acceptAllAdvertisements:true,keepRepeatedDevices:true});
  if(epoch!==webEpoch){scan.stop();return;}
  webScan=scan;
 }catch(e){if(epoch===webEpoch){stopDirect();webCallback=null;webRawCallback=null;}throw e;}finally{if(epoch===webEpoch)webStarting=false;}
}

export async function initialize(){if(!initialized){await BleClient.initialize(Capacitor.getPlatform()==='android'?{androidNeverForLocation:true}:undefined);initialized=true;}if(native&&!(await BleClient.isEnabled())){if(Capacitor.getPlatform()==='android')await BleClient.requestEnable();else throw Error('Enable Bluetooth in iOS Settings');}}
export async function scan(cb,onRaw=()=>{}){if(!native)return browserScan(cb,onRaw);await initialize();if(scanning)return;await BleClient.requestLEScan({allowDuplicates:true},r=>{onRaw(r.device.deviceId);const rid=relayId(r.localName)||relayId(r.device.name);if(rid){cb({id:rid,transportId:r.device.deviceId,kind:'relay',name:'TankRelay-'+rid,rssi:r.rssi??null});return;}const sensor=sensorAdvertisement({names:[r.localName,r.device.name],bytes:servicePayload(r),rssi:r.rssi??null});if(sensor)cb({id:r.device.deviceId,...sensor,firmwareVersion:decodeAdvertisedVersion(r.serviceData)});});scanning=true;}
export function isScanning(){return native?scanning:!!webScan?.active;}
export async function stop(){if(!native){++webEpoch;webStarting=false;stopDirect();webCallback=null;webRawCallback=null;return;}if(scanning){await BleClient.stopLEScan();scanning=false;}}
export async function settings(){if(!native)throw Error('Use browser/site settings');await BleClient.openAppSettings();}
export async function notificationsPermission(){if(!native){if(!('Notification'in window))return false;return await Notification.requestPermission()==='granted';}return (await LocalNotifications.requestPermissions()).display==='granted';}
// Mobile Web Notifications require an active service worker, including when Demo
// is opened directly. Bound the readiness wait so an install failure cannot hang UI.
async function notificationRegistration(){
 if(!('serviceWorker'in navigator))return null;
 const reg=await navigator.serviceWorker.getRegistration();
 if(reg?.active)return reg;
 let timer;
 try{return await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),5000);})]);}
 finally{clearTimeout(timer);}
}
export async function notificationsReady(){
 if(native)return (await LocalNotifications.checkPermissions()).display==='granted';
 return 'Notification'in window&&Notification.permission==='granted'&&!!(await notificationRegistration())?.active;
}
export async function notify(body,title='Tank Alert'){
 if(native){if((await LocalNotifications.checkPermissions()).display!=='granted')return false;await LocalNotifications.schedule({notifications:[{id:Math.floor(Math.random()*2147483646)+1,title,body}]});return true;}
 if(!('Notification'in window)||Notification.permission!=='granted')return false;
 const reg=await notificationRegistration();if(!reg?.active)return false;
 await reg.showNotification(title,{body,icon:new URL('./icon-192.png',reg.scope).href,tag:'mytanks-'+crypto.randomUUID()});return true;
}
async function session(id,fn){const scope=bluetoothScope();await initialize();scope?.check();await stop();scope?.check();const unsub=connectCleanup(scope,()=>cancelNative(id));try{scope?.waiting(35000);await BleClient.connect(id,()=>{}, {timeout:35000});scope?.ready();return await fn();}finally{scope?.finishing();await unsub();try{await BleClient.disconnect(id);}catch{}}}
export async function geometry(id,floor){return session(id,async()=>{if(floor!==undefined){if(!Number.isInteger(floor)||floor<50||floor>15000)throw Error('Floor outside firmware range');const io=protectedIO(id,{write:(ch,d)=>BleClient.write(id,GATT.geometry,ch,d)},nativeAuthIO(id));await io.write(GATT.floor,u32(floor));}return {floorMm:view(await BleClient.read(id,GATT.geometry,GATT.floor)).getUint32(0,true),diameterMm:view(await BleClient.read(id,GATT.geometry,GATT.diameter)).getUint32(0,true)};});}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Capability discovery is performed once per BLE session. Older firmware
// continues to work without issuing unsupported writes.
function measurementRequest(read,write,cancelled=()=>false){
 let supported;
 return async()=>{
  if(supported===undefined){
   try{const v=view(await read(GATT.measure));supported=v.byteLength===1&&v.getUint8(0)===1;}
   catch(e){if(e.name==='NotFoundError'||/characteristic.*(not found|does not exist|unavailable|not available|missing|not supported)|not found.*characteristic/i.test(e.message??''))supported=false;else throw e;}
  }
  if(cancelled()||!supported)return false;
  await write(GATT.measure,new DataView(Uint8Array.of(1).buffer));
  return true;
 };
}
// Initiate directly against the known device identity; the OS controller waits
// for the next connectable advertisement instead of reacting to an expired burst.
async function diagSession(id,fn,onStatus=()=>{},cancelled=()=>false){
 const scope=bluetoothScope(),originalCancelled=cancelled;cancelled=()=>scope?.signal.aborted||originalCancelled();onStatus=sessionStatus(scope,onStatus);
 const check=()=>{if(cancelled())throw Object.assign(Error('Bluetooth operation cancelled.'),{name:'AbortError'});};check();
 if(native){await initialize();check();await stop();check();const off=connectCleanup(scope,()=>cancelNative(id));try{
 await connectSensorWindow(ms=>BleClient.connect(id,()=>{},{timeout:ms}),async()=>{try{await BleClient.disconnect(id);}catch{}},{status:onStatus,cancelled});check();scope?.ready();
 const io=protectedIO(id,{read:ch=>BleClient.read(id,GATT.diagnostics,ch),write:(ch,d)=>BleClient.write(id,GATT.diagnostics,ch,d)},nativeAuthIO(id));
 return await fn({...io,requestMeasurement:measurementRequest(io.read,io.write,cancelled)});
 }finally{scope?.finishing();await off();try{await BleClient.disconnect(id);}catch{}}}
 const bt=navigator.bluetooth;if(!bt?.requestDevice)throw Error('This browser cannot connect to Bluetooth devices. Use native app.');
 // Use the device explicitly selected in Diagnostics. No second chooser.
 const device=authorized.get(id);if(!device)throw Error('Pair the sensor in Diagnostics first.');
 if(device.id!==id)throw Error('Selected device does not match this tank. No connection or settings changed. Choose its assigned sensor or use native app.');
 authorized.set(id,device);
 await stop();check();const off=connectCleanup(scope,()=>device.gatt.disconnect());try{const server=await connectSensorWindow(ms=>browserConnect(device,ms,scope),async()=>{try{device.gatt.disconnect();}catch{}},{status:onStatus,cancelled});check();scope?.ready();const service=await server.getPrimaryService(GATT.diagnostics),chars=new Map();check();
 const characteristic=async ch=>{if(!chars.has(ch))chars.set(ch,await service.getCharacteristic(ch));return chars.get(ch);};
 const io=protectedIO(id,scopedIO(scope,{read:async ch=>{const c=await characteristic(ch);check();return c.readValue();},write:async(ch,d)=>{const c=await characteristic(ch);check();return c.writeValueWithResponse?c.writeValueWithResponse(d):c.writeValue(d);}}),webAuthIO(server));
 return await fn({...io,requestMeasurement:measurementRequest(io.read,io.write,cancelled)});
 }finally{scope?.finishing();await off();if(device.gatt?.connected)device.gatt.disconnect();}
}
export async function claimSensor(id,mac,code,onStatus){return claimWithTransfer(fn=>diagSession(id,io=>fn(io.authIO),onStatus),io=>sensorAuth.connect(io,mac,{code,claim:true}),{report:onStatus,check:()=>bluetoothScope()?.check()});}
export async function releaseSensor(id,mac,onStatus){
 if(!sensorAuth?.owns(mac))return;
 if(!sensorAuth.factoryConfirmed(mac)){
  await diagSession(id,io=>sensorAuth.factoryReset(mac,io.authIO),onStatus);
  onStatus?.('Waiting for sensor factory reboot…');await new Promise(r=>setTimeout(r,5000));bluetoothScope()?.check();
  await diagSession(id,io=>sensorAuth.confirmFactoryReset(mac,io.authIO),onStatus);
 }
 bluetoothScope()?.check();await sensorAuth.release(mac);
}
export async function restoreSensor(id,mac,power,emptyMm,onStatus=()=>{},detectorConfig){
 return diagSession(id,async io=>{
  const authorized=!!sensorAuth?.owns(mac);
  if(authorized)await sensorAuth.connect(io.authIO,mac);
  const transport=powerTransport(io.read,io.write,GATT.power,GATT.powerRange),current=await transport.readPower();
  let settings=null;
  if(power&&current){
   if(!current.expanded&&!legacyPower(powerForSensor(power,current)))throw Error('Saved power settings require newer sensor firmware.');
   settings=await transport.writePower(power,current);
  }
  let radar=null;
  if(detectorConfig||emptyMm){
   const before=await readCfg(io),config=emptyMm?tankRangeConfig(detectorConfig??before.activeConfig,emptyMm):detectorConfig;
   onStatus('Restoring radar range…');
   radar=await applyDetectorIO(io,config,before,()=>onStatus('Restoring radar range and waiting for calibration…'));
  }
  return {settings,radar,authorized};
 },onStatus);
}
async function readCfg(io){const d=view(await io.read(GATT.config));if(d.byteLength!==28)throw Error('Unsupported detector config');return {activeConfig:hex(new DataView(d.buffer,d.byteOffset,24)),state:d.getUint8(24),revision:d.getUint16(26,true)};}
async function readCurve(io,snapshot,cancelled=()=>false,frame=null){
 let points=[],seq,total,flags;
 for(let page=0;page<26;page++){
  if(cancelled())throw Error('Capture cancelled.');
  const d=new DataView(new ArrayBuffer(frame===null?2:3));
  if(frame!==null)d.setUint8(0,frame);d.setUint16(frame===null?0:1,page,true);
  await io.write(GATT.curve,d);
  if(cancelled())throw Error('Capture cancelled.');
  const p=decodeCurvePage(await io.read(GATT.curve));
  if(frame!==null&&(p.format!==2||p.frame!==frame))throw Error('Sensor firmware does not provide per-frame curves.');
  if(page===0){seq=p.seq;total=p.total;flags=p.flags;}
  if(p.seq!==seq||p.total!==total||p.flags!==flags||p.first!==points.length||p.seq!==snapshot.seq)throw Error('Radar curve sequence changed.');
  points.push(...p.points);if(points.length===total)break;
 }
 if(points.length!==total)throw Error('Incomplete curve');
 return {seq,flags,points,matchesSnapshot:true,...(frame===null?{}:{frame,format:2})};
}
async function captureSeries(io,{count,onBatch,cancelled,onStatus}){
 let n=0,started=false;
 try{
  try{decodeSeriesStatus(await io.read(GATT.series));}catch{throw Error('Update sensor firmware to 0.1.29 or later for twenty-batch Read Now.');}
  await io.write(GATT.measure,new DataView(Uint8Array.of(2,20).buffer));started=true;
  while(n<count&&!cancelled()){
   const deadline=Date.now()+90000;let st,snapshot;
   while(Date.now()<deadline&&!cancelled()){
    st=decodeSeriesStatus(await io.read(GATT.series));
    if(st.state===3)throw Error('Sensor stopped the diagnostic series.');
    if(st.state===1&&st.completed===n+1&&st.seq){const x=decodeSnapshot(await io.read(GATT.snapshot));if(x.seq===st.seq){snapshot=x;break;}}
    await sleep(150);
   }
   if(cancelled())break;if(!snapshot)throw Error('Timed out waiting for batch '+(n+1)+'.');
   const ts=Date.now()-st.ageMs,batch={...snapshot,...await readCfg(io),ts};
   try{Object.assign(batch,decodeReadNowTelemetry(await io.read(GATT.telemetry),snapshot.seq));}catch(e){if(cancelled()||e.name==='AbortError')throw e;}
   batch.curves=[];
   for(let frame=0;frame<snapshot.frames.length&&!cancelled();frame++){
    onStatus('Batch '+(n+1)+' of '+count+' · radar curve '+(frame+1)+' of '+snapshot.frames.length,{phase:'action'});
    try{batch.curves.push(await readCurve(io,snapshot,cancelled,frame));}catch(e){batch.curveError=e.message;break;}
   }
   if(cancelled())break;
   const ack=new DataView(new ArrayBuffer(5));ack.setUint8(0,3);ack.setUint32(1,snapshot.seq,true);
   await io.write(GATT.measure,ack); // releases the old bank; next batch may already be acquired
   await onBatch(batch,++n);
  }
  return {count:n,stopped:cancelled(),timedOut:n<count&&!cancelled()};
 }finally{if(started&&n<count&&!cancelled())try{await io.write(GATT.measure,new DataView(Uint8Array.of(4).buffer));}catch{}}
}
export async function capture(id,{count=10,includeCurve=false,allCurves=false,includeTelemetry=false,onBatch=()=>{},cancelled=()=>false,onStatus=()=>{}}={}){
 return diagSession(id,async io=>{
 if(allCurves&&count===20)return captureSeries(io,{count,onBatch,cancelled,onStatus});
 const deadline=Date.now()+(allCurves&&count>1?Math.max(180000,count*90000):180000);let last=null,n=0,requestedAt=0,supported,tries=0;
  onStatus('Connected. Requesting fresh radar measurement…',{phase:'measurement',deadline});
 while(n<count&&!cancelled()&&Date.now()<deadline){
 let snapshot;try{snapshot=decodeSnapshot(await io.read(GATT.snapshot));}catch(e){if(!/not ready or inconsistent/i.test(e.message))throw e;}
 if(cancelled())break;
 // Use the initial sequence only as a baseline when on-demand is available.
 if(supported===undefined){
  supported=await io.requestMeasurement();if(cancelled())break;requestedAt=Date.now();tries=1;
  if(supported){last=snapshot?.seq??null;onStatus('Requesting fresh radar measurements…',{phase:'measurement',deadline:Math.min(deadline,requestedAt+60000)});await sleep(700);continue;}
  throw Error('This sensor firmware does not support on-demand readings. Update sensor firmware, then retry.');
 }
 if(snapshot&&snapshot.seq!==last){last=snapshot.seq;const observedAt=Date.now(),batch={...snapshot,...await readCfg(io),ts:observedAt};if(cancelled())break;if(includeTelemetry){try{Object.assign(batch,decodeReadNowTelemetry(await io.read(GATT.telemetry),snapshot.seq));}catch(e){if(cancelled()||e.name==='AbortError')throw e;}}if(includeCurve){
  if(allCurves){
   batch.curves=[];
   for(let frame=0;frame<snapshot.frames.length&&!cancelled();frame++){
    onStatus('Reading radar curve '+(frame+1)+' of '+snapshot.frames.length+'…',{phase:'action'});
    try{batch.curves.push(await readCurve(io,snapshot,cancelled,frame));}catch(e){batch.curveError=e.message;break;}
   }
   if(batch.curves.length===snapshot.frames.length&&batch.curves.length)batch.curve=batch.curves.at(-1);
  }
  if(!batch.curve&&!cancelled()){try{batch.curve=await readCurve(io,snapshot,cancelled);}catch(e){batch.curveError=e.message;}}
 }
 if(cancelled())break;await onBatch(batch,++n);tries=0;requestedAt=0;}
 if(supported&&n<count&&!cancelled()&&(!requestedAt||Date.now()-requestedAt>=15000)&&tries<4){
  await io.requestMeasurement();requestedAt=Date.now();tries++;
 }
 if(supported&&tries>=4&&Date.now()-requestedAt>=15000)break;
  if(n<count&&!cancelled())await sleep(700);
 }return {count:n,stopped:cancelled(),timedOut:n<count&&!cancelled()};},onStatus,cancelled);
}
export async function readDetector(id){return diagSession(id,readCfg);}
async function applyDetectorIO(io,s,before,onStatus=()=>{}){
 const bytes=configBytes(s);if(before.state===1||before.state===2)throw Error('Sensor is already applying settings');
 if(before.activeConfig===s.toLowerCase()&&before.state===0)return before;
 for(let part=0;part<2;part++){const a=new Uint8Array(13);a[0]=part;a.set(bytes.slice(part*12,part*12+12),1);await io.write(GATT.config,view(a));}
 await io.requestMeasurement(); // Apply pending calibration immediately on capable firmware.
 const deadline=Date.now()+90000;while(Date.now()<deadline){const r=await readCfg(io);onStatus(r);if(r.revision!==before.revision&&r.state===3)throw Error('Sensor rejected configuration and restored settings');if(r.revision!==before.revision&&r.state===0){if(r.activeConfig!==s.toLowerCase())throw Error('Active configuration does not match requested settings');return r;}await sleep(500);}throw Error('Settings sent but calibration not confirmed. Read Current Settings before retrying.');
}
export async function applyDetector(id,s,onStatus=()=>{}){return diagSession(id,async io=>applyDetectorIO(io,s,await readCfg(io),onStatus));}
async function applyTankRangeIO(io,emptyMm,onStatus){
 const before=await readCfg(io),s=tankRangeConfig(before.activeConfig,emptyMm);
 onStatus('Checking radar range…');
 return applyDetectorIO(io,s,before,()=>onStatus('Applying radar range and waiting for calibration…'));
}
export async function applyTankRange(id,emptyMm,onStatus=()=>{}){return diagSession(id,io=>applyTankRangeIO(io,emptyMm,onStatus),onStatus);}
function firmwareDiagnostics(read,write,char){return {...powerTransport(read,write,char,GATT.powerRange),applyDetector:async(config,onStatus)=>applyDetectorIO({read,write,requestMeasurement:measurementRequest(read,write)},config,await readCfg({read}),onStatus),applyTankRange:(emptyMm,onStatus)=>applyTankRangeIO({read,write,requestMeasurement:measurementRequest(read,write)},emptyMm,onStatus)};}

export async function readPowerSettings(id,onStatus){return diagSession(id,io=>powerTransport(io.read,io.write,GATT.power,GATT.powerRange).readPower(),onStatus);}
export async function writePowerSettings(id,p,onStatus){return diagSession(id,io=>powerTransport(io.read,io.write,GATT.power,GATT.powerRange).writePower(p),onStatus);}

// Only restore devices that were explicitly granted firmware-service access,
// not devices previously granted diagnostic-only permissions.
const firmwarePermissionKey='troutsense.firmware-device-permissions';
const firmwarePermissions=new Set();
try{for(const id of JSON.parse(localStorage.getItem(firmwarePermissionKey)??'[]'))if(typeof id==='string')firmwarePermissions.add(id);}catch{}
export async function rememberedFirmwareDevices(){
 const bt=browser();if(native||!bt)return [];
 let devices;
 try{devices=typeof bt.getDevices==='function'?await bt.getDevices():[...authorized.values()];}
 catch{return [];}
 return devices.filter(d=>firmwarePermissions.has(d.id)&&sensorMac(d.name)).map(device=>{
  authorized.set(device.id,device);return {id:device.id,name:device.name};
 });
}
export async function pairFirmware(){
 const bt=browser();if(native||!bt?.requestDevice)throw Error('Bluetooth chooser unavailable');
 const device=await bt.requestDevice({filters:[{namePrefix:'XM126'}],optionalServices:[SMP_SERVICE,OTA_SERVICE,GATT.diagnostics,AUTH_SERVICE]});
 authorized.set(device.id,device);firmwarePermissions.add(device.id);
 try{localStorage.setItem(firmwarePermissionKey,JSON.stringify([...firmwarePermissions]));}catch{}
 return {id:device.id,name:device.name||'XM126'};
}
// Bound individual connection/discovery/cleanup calls, not the whole upload.
function browserConnect(device,ms,scope){
 let expired=false;
 const pending=device.gatt.connect().then(server=>{if(expired||scope?.signal.aborted){device.gatt.disconnect();throw Error('Bluetooth connection ended.');}return server;});
 return firmwareStep(pending,'Connecting to '+(scope?.device??'device'),ms).catch(e=>{expired=true;throw e;});
}
function firmwareStep(p,label,ms=35000){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timed out.')),ms);})]).finally(()=>clearTimeout(timer));}
export async function firmwareSession(id,fn,{connectTimeout=SENSOR_CONNECT_WINDOW_MS,onStatus=()=>{}}={}){
 const scope=bluetoothScope();onStatus=sessionStatus(scope,onStatus);const cancelled=()=>scope?.signal.aborted??false;
 await firmwareStep(stop(),'Stopping Bluetooth monitoring');scope?.check();
 if(native){await firmwareStep(initialize(),'Initializing Bluetooth');let smp,subscribed=false;scope?.check();const off=connectCleanup(scope,()=>{smp?.close();return cancelNative(id);});try{await connectSensorWindow(ms=>firmwareStep(BleClient.connect(id,()=>smp?.close(),{timeout:ms}),'Connecting to sensor',ms+2000),async()=>{try{await firmwareStep(BleClient.disconnect(id),'Disconnecting sensor',5000);}catch{}},{timeout:connectTimeout,status:onStatus,cancelled});scope?.ready();const model=new TextDecoder().decode(bytes(await firmwareStep(BleClient.read(id,OTA_SERVICE,OTA_MODEL),'Reading sensor identity')));if(model!==MODEL)throw Error('This sensor needs the factory-layout firmware baseline (0.1.6 or later) installed by USB before Bluetooth firmware updates.');const authIO=protectedIO(id,{read:ch=>BleClient.read(id,GATT.diagnostics,ch),write:(ch,d)=>BleClient.write(id,GATT.diagnostics,ch,d)},nativeAuthIO(id));smp=new Smp(b=>BleClient.writeWithoutResponse(id,SMP_SERVICE,SMP_CHAR,asView(b)),p=>authIO.authorize(0x20,p));await firmwareStep(BleClient.startNotifications(id,SMP_SERVICE,SMP_CHAR,v=>smp.receive(v)),'Starting firmware notifications');subscribed=true;return await fn(smp,async()=>decodeSnapshot(await firmwareStep(BleClient.read(id,GATT.diagnostics,GATT.snapshot),'Reading radar snapshot',8000)),measurementRequest(ch=>firmwareStep(BleClient.read(id,GATT.diagnostics,ch),'Checking measurement capability',8000),(ch,d)=>firmwareStep(authIO.write(ch,d),'Requesting radar measurement',8000)),firmwareDiagnostics(ch=>firmwareStep(BleClient.read(id,GATT.diagnostics,ch),'Reading sensor settings',8000),(ch,d)=>firmwareStep(authIO.write(ch,d),'Restoring power settings',8000),GATT.power));}finally{scope?.finishing();await off();smp?.close();if(subscribed)try{await firmwareStep(BleClient.stopNotifications(id,SMP_SERVICE,SMP_CHAR),'Stopping firmware notifications',5000);}catch{}try{await firmwareStep(BleClient.disconnect(id),'Disconnecting sensor',5000);}catch{}}}
 const device=authorized.get(id);if(!device||device.id!==id)throw Error('Select the same sensor again.');let smp,ch,listen;const gone=()=>smp?.close();device.addEventListener('gattserverdisconnected',gone);const off=connectCleanup(scope,()=>{smp?.close();device.gatt?.disconnect();});
 try{const server=await connectSensorWindow(ms=>browserConnect(device,ms,scope),async()=>{try{device.gatt?.disconnect();}catch{}},{timeout:connectTimeout,status:onStatus,cancelled});scope?.ready();const identity=await firmwareStep(server.getPrimaryService(OTA_SERVICE),'Finding sensor identity'),model=await firmwareStep(identity.getCharacteristic(OTA_MODEL),'Finding model characteristic');if(new TextDecoder().decode(bytes(await firmwareStep(model.readValue(),'Reading sensor identity')))!==MODEL)throw Error('This sensor needs the factory-layout firmware baseline (0.1.6 or later) installed by USB before Bluetooth firmware updates.');const service=await firmwareStep(server.getPrimaryService(SMP_SERVICE),'Finding firmware service');ch=await firmwareStep(service.getCharacteristic(SMP_CHAR),'Finding firmware characteristic');const authIO=protectedIO(id,{write:async(uuid,d)=>{const c=await characteristic(uuid);scope?.check();return c.writeValueWithResponse?c.writeValueWithResponse(d):c.writeValue(d);}},webAuthIO(server));smp=new Smp(b=>{scope?.check();return ch.writeValueWithoutResponse(b);},p=>authIO.authorize(0x20,p));listen=e=>smp.receive(e.target.value);ch.addEventListener('characteristicvaluechanged',listen);await firmwareStep(ch.startNotifications(),'Starting firmware notifications');let diag;const chars=new Map();const characteristic=async uuid=>{if(!diag)diag=await firmwareStep(server.getPrimaryService(GATT.diagnostics),'Finding radar diagnostics',8000);if(!chars.has(uuid))chars.set(uuid,await firmwareStep(diag.getCharacteristic(uuid),'Finding radar characteristic',8000));return chars.get(uuid);};const read=async uuid=>{scope?.check();const c=await characteristic(uuid);scope?.check();const r=await firmwareStep(c.readValue(),'Reading radar data',8000);scope?.check();return r;};
 return await fn(smp,async()=>decodeSnapshot(await read(GATT.snapshot)),measurementRequest(read,(uuid,d)=>firmwareStep(authIO.write(uuid,d),'Requesting radar measurement',8000)),firmwareDiagnostics(read,(uuid,d)=>firmwareStep(authIO.write(uuid,d),'Restoring power settings',8000),GATT.power));}finally{scope?.finishing();await off();smp?.close();if(ch&&listen)ch.removeEventListener('characteristicvaluechanged',listen);device.removeEventListener('gattserverdisconnected',gone);try{device.gatt?.disconnect();}catch{}}
}


const relayAuthorized=new Map();
async function relaySession(id,transportId,fn,reconnecting=false){
 const scope=bluetoothScope();scope?.check();
 const decode=d=>new TextDecoder().decode(new Uint8Array(d.buffer,d.byteOffset,d.byteLength));
 if(native){
  if(!transportId)throw Error('Discover this relay nearby before changing Wi-Fi.');
  await initialize();scope?.check();await stop();scope?.check();const off=connectCleanup(scope,()=>cancelNative(transportId));
  try{
   scope?.waiting(reconnecting?7000:20000);await BleClient.connect(transportId,()=>{},{timeout:reconnecting?7000:20000});scope?.ready();
   const io={write:b=>BleClient.write(transportId,RELAY_GATT.service,RELAY_GATT.control,new DataView(b.buffer,b.byteOffset,b.byteLength)),status:async()=>decode(await BleClient.read(transportId,RELAY_GATT.service,RELAY_GATT.status,{timeout:reconnecting?8000:60000})),data:async()=>decode(await BleClient.read(transportId,RELAY_GATT.service,RELAY_GATT.data))};
   // The app performs SRP ownership-code authentication before sending credentials.
   return await fn(scopedIO(scope,io));
  }finally{scope?.finishing();await off();try{await BleClient.disconnect(transportId);}catch{}}
 }
 const bt=browser();if(!bt?.requestDevice)throw Error('Use the native Tank Monitor app to configure this relay.');
 let device=relayAuthorized.get(id);
 if(!device){device=await bt.requestDevice({filters:[{name:'TankRelay-'+id}],optionalServices:[RELAY_GATT.service]});if(relayId(device.name)!==id)throw Error('Selected relay does not match.');relayAuthorized.set(id,device);}
 scope?.check();await stop();scope?.check();const off=connectCleanup(scope,()=>device.gatt.disconnect());
 try{
  scope?.waiting(reconnecting?7000:20000);const server=await browserConnect(device,reconnecting?7000:20000,scope);scope?.ready();const service=await server.getPrimaryService(RELAY_GATT.service);
  const control=await service.getCharacteristic(RELAY_GATT.control),status=await service.getCharacteristic(RELAY_GATT.status),data=await service.getCharacteristic(RELAY_GATT.data);
  const io={write:b=>control.writeValueWithResponse?control.writeValueWithResponse(b):control.writeValue(b),status:async()=>decode(await status.readValue()),data:async()=>decode(await data.readValue())};
  return await fn(scopedIO(scope,io));
 }finally{scope?.finishing();await off();if(device.gatt?.connected)device.gatt.disconnect();}
}
export const relayWifiScan=(id,transportId,onStatus)=>relaySession(id,transportId,io=>readNetworkScan(io,onStatus));
export const relayWifiConnect=(id,transportId,code,ssid,password,onStatus)=>{const scope=bluetoothScope();return connectRelayWifi((fn,reconnecting)=>relaySession(id,transportId,fn,reconnecting),id,code,ssid,password,(message)=>{scope?.check();if(message.startsWith('Credentials sent')){if(scope){scope.connected=false;scope.report(message,{phase:'connection',deadline:Date.now()+175000});}}else if(message.startsWith('Waiting for the relay')){if(scope){scope.connected=false;scope.report(message,{phase:'connection',deadline:Date.now()+2500});}}else scope?.report(message);onStatus?.(message);},{cancelled:()=>scope?.signal.aborted});};

export const relayWifiVerify=(id,transportId,code)=>relaySession(id,transportId,io=>verifyRelayWifi(io,id,code));

export const relayCloudInstall=(id,transportId,code,url,token)=>relaySession(id,transportId,io=>installRelayCredential(io,id,code,url,typeof token==='function'?async()=>{bluetoothScope()?.check();const result=await token();bluetoothScope()?.check();return result;}:token));
export const relayDiagnostics=(id,transportId,code)=>relaySession(id,transportId,io=>readRelayDiagnostics(io,id,code));
export const relayRestart=(id,transportId,code)=>relaySession(id,transportId,io=>restartPhysicalRelay(io,id,code));

export const relayPublicDiagnostics=(id,transportId)=>relaySession(id,transportId,io=>readPublicRelayDiagnostics(io));

