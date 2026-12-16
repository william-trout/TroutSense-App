import { Capacitor } from '@capacitor/core';
import { BleClient } from '@capacitor-community/bluetooth-le';
import { LocalNotifications } from '@capacitor/local-notifications';
import { BTHOME,GATT,decodeBTHome,servicePayload,hex,view,decodeSnapshot,decodeCurvePage,configBytes,u32 } from './protocol.js';
export const native=Capacitor.isNativePlatform();
let scanning=false,initialized=false;
// Browser path mirrors the existing XM126 flasher, independently of the native plugin.
let webScan=null,webStarting=false,webEpoch=0,webCallback=null,webListener=null;
const watches=new Map(),webSeen=new Map(),authorized=new Map();
const browser=()=>globalThis.navigator?.bluetooth;
export function capabilities(){const bt=browser();return {native,secure:globalThis.isSecureContext===true,bluetooth:!!bt,direct:typeof bt?.requestLEScan==='function',watch:typeof globalThis.BluetoothDevice?.prototype?.watchAdvertisements==='function',pair:typeof bt?.requestDevice==='function'};}
function ingestAdvertisement(e){
 const id=e.device?.id;if(!id||!webCallback)return;
 const name=e.name||e.device.name||webSeen.get(id)||'';
 if(/^XM126/i.test(name))webSeen.set(id,name);
 if(!webSeen.has(id)&&!watches.has(id))return;
 let bytes=null;e.serviceData?.forEach((v,key)=>{if([BTHOME,'fcd2'].includes(String(key).toLowerCase()))bytes=v;});
 let reading=null;if(bytes){try{reading={...decodeBTHome(bytes),fingerprint:hex(bytes),observedAt:Date.now(),rssi:e.rssi??null};}catch{return;}}
 webCallback({id,name:name||'XM126',reading});
}
function stopDirect(){if(webScan){try{webScan.stop();}catch{}webScan=null;}if(webListener){browser()?.removeEventListener('advertisementreceived',webListener);webListener=null;}}
function stopWatch(id){const w=watches.get(id);if(w){w.device.removeEventListener('advertisementreceived',w.listener);w.controller.abort();watches.delete(id);}}
export async function pairWatch(cb,expectedId=''){
 if(native)throw Error('Use Start Bluetooth scan in the native app.');
 const bt=browser(),c=capabilities();if(!c.pair||!c.watch)throw Error('Pair / Watch is unavailable. Enable Experimental Web Platform features and restart your browser, or use the native app.');
 if(webStarting)throw Error('Bluetooth permission request already open.');
 const epoch=webEpoch;webStarting=true;webCallback=cb;
 try{
  const device=(expectedId&&authorized.get(expectedId))||await bt.requestDevice({filters:[{namePrefix:'XM126'}],optionalServices:[BTHOME,GATT.diagnostics,GATT.geometry]});
  if(expectedId&&device.id!==expectedId)throw Error('Selected sensor does not match the intended tank. No connection or setting change made.');
  authorized.set(device.id,device);
  if(epoch!==webEpoch)return null;
  if(typeof device.watchAdvertisements!=='function')throw Error('Advertisement watching is not supported on this browser.');
  if(watches.has(device.id))return {id:device.id,name:device.name||'XM126',count:watches.size};
  stopDirect();webSeen.set(device.id,device.name||'XM126');
  const controller=new AbortController(),listener=e=>ingestAdvertisement(e);
  watches.set(device.id,{device,controller,listener});
  device.addEventListener('advertisementreceived',listener);
  try{await device.watchAdvertisements({signal:controller.signal});}catch(e){stopWatch(device.id);throw e;}
  if(epoch!==webEpoch){stopWatch(device.id);return null;}
  cb({id:device.id,name:device.name||'XM126',reading:null});
  return {id:device.id,name:device.name||'XM126',count:watches.size};
 }finally{if(epoch===webEpoch)webStarting=false;}
}
async function browserScan(cb){
 const bt=browser(),c=capabilities();if(!c.direct)throw Error('Direct advertisement scanning is unavailable. Try Pair / Watch or enable Experimental Web Platform features.');
 if(webStarting)throw Error('Bluetooth permission request already open.');
 if(webScan?.active){webCallback=cb;return;}
 stopDirect();webCallback=cb;const epoch=webEpoch;webStarting=true;
 try{
  const scan=await bt.requestLEScan({acceptAllAdvertisements:true,keepRepeatedDevices:true});
  if(epoch!==webEpoch){scan.stop();return;}
  for(const id of [...watches.keys()])stopWatch(id);
  webScan=scan;webListener=e=>{if(webScan?.active)ingestAdvertisement(e);};bt.addEventListener('advertisementreceived',webListener);
 }finally{if(epoch===webEpoch)webStarting=false;}
}

export async function initialize(){if(!initialized){await BleClient.initialize();initialized=true;}if(native&&!(await BleClient.isEnabled())){if(Capacitor.getPlatform()==='android')await BleClient.requestEnable();else throw Error('Enable Bluetooth in iOS Settings');}}
export async function scan(cb){if(!native)return browserScan(cb);await initialize();if(scanning)return;await BleClient.requestLEScan({allowDuplicates:true},r=>{const name=r.localName??r.device.name??'';const bytes=servicePayload(r);if(!bytes&&!/^XM126(?: Tank)?$/i.test(name))return;let reading=null;if(bytes){try{reading={...decodeBTHome(bytes),fingerprint:hex(bytes),observedAt:Date.now(),rssi:r.rssi??null};}catch{return;}}if(reading||/^XM126(?: Tank)?$/i.test(name))cb({id:r.device.deviceId,name,reading});});scanning=true;}
export async function stop(){if(!native){++webEpoch;webStarting=false;stopDirect();for(const id of [...watches.keys()])stopWatch(id);webCallback=null;return;}if(scanning){await BleClient.stopLEScan();scanning=false;}}
export async function settings(){if(!native)throw Error('Use browser/site settings');await BleClient.openAppSettings();}
export async function notificationsPermission(){if(!native){if(!('Notification'in window))return false;return await Notification.requestPermission()==='granted';}return (await LocalNotifications.requestPermissions()).display==='granted';}
export async function notify(body){if(native){if((await LocalNotifications.checkPermissions()).display!=='granted')return false;await LocalNotifications.schedule({notifications:[{id:Math.floor(Math.random()*2147483646)+1,title:'Tank alert',body}]});return true;}if('Notification'in window&&Notification.permission==='granted'&&'serviceWorker'in navigator){const reg=await navigator.serviceWorker.getRegistration();if(reg){await reg.showNotification('Tank alert',{body});return true;}}return false;}
async function session(id,fn){await initialize();await stop();try{await BleClient.connect(id,()=>{}, {timeout:35000});return await fn();}finally{try{await BleClient.disconnect(id);}catch{}}}
export async function geometry(id,floor){return session(id,async()=>{if(floor!==undefined){if(!Number.isInteger(floor)||floor<50||floor>15000)throw Error('Floor outside firmware range');await BleClient.write(id,GATT.geometry,GATT.floor,u32(floor));}return {floorMm:view(await BleClient.read(id,GATT.geometry,GATT.floor)).getUint32(0,true),diameterMm:view(await BleClient.read(id,GATT.geometry,GATT.diameter)).getUint32(0,true)};});}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function diagSession(id,fn){
 if(native)return session(id,()=>fn({read:ch=>BleClient.read(id,GATT.diagnostics,ch),write:(ch,d)=>BleClient.write(id,GATT.diagnostics,ch,d)}));
 const bt=navigator.bluetooth;if(!bt?.requestDevice)throw Error('This browser cannot connect to Bluetooth devices. Use native app.');
 // Browser requires a device chooser from the click gesture, even after scan permission.
 const device=authorized.get(id)||await bt.requestDevice({filters:[{namePrefix:'XM126'}],optionalServices:[BTHOME,GATT.diagnostics,GATT.geometry]});
 if(device.id!==id)throw Error('Selected device does not match this tank. No connection or settings changed. Choose its assigned sensor or use native app.');
 authorized.set(id,device);
 await stop();try{const server=await device.gatt.connect(),service=await server.getPrimaryService(GATT.diagnostics);const chars=new Map();for(const uuid of [GATT.snapshot,GATT.config,GATT.curve])chars.set(uuid,await service.getCharacteristic(uuid));
 return await fn({read:ch=>chars.get(ch).readValue(),write:(ch,d)=>{const c=chars.get(ch);return c.writeValueWithResponse?c.writeValueWithResponse(d):c.writeValue(d);}});
 }finally{if(device.gatt?.connected)device.gatt.disconnect();}
}
async function readCfg(io){const d=view(await io.read(GATT.config));if(d.byteLength!==28)throw Error('Unsupported detector config');return {activeConfig:hex(new DataView(d.buffer,d.byteOffset,24)),state:d.getUint8(24),revision:d.getUint16(26,true)};}
async function readCurve(io,snapshot){let points=[],seq,total,flags;for(let page=0;page<26;page++){const d=new DataView(new ArrayBuffer(2));d.setUint16(0,page,true);await io.write(GATT.curve,d);const p=decodeCurvePage(await io.read(GATT.curve));if(page===0){seq=p.seq;total=p.total;flags=p.flags;}if(p.seq!==seq||p.total!==total||p.first!==points.length)throw Error('Curve changed');points.push(...p.points);if(points.length===total)break;}if(points.length!==total)throw Error('Incomplete curve');return {seq,flags,points,matchesSnapshot:seq===snapshot.seq};}
export async function capture(id,{count=10,includeCurve=false,onBatch=()=>{},cancelled=()=>false}={}){
 return diagSession(id,async io=>{const deadline=Date.now()+180000;let last=null,n=0;while(n<count&&!cancelled()&&Date.now()<deadline){
 let snapshot;try{snapshot=decodeSnapshot(await io.read(GATT.snapshot));}catch(e){if(!/not ready or inconsistent/i.test(e.message))throw e;await sleep(500);continue;}
 if(snapshot.seq!==last){last=snapshot.seq;const batch={...snapshot,...await readCfg(io),ts:Date.now()};if(includeCurve){try{batch.curve=await readCurve(io,snapshot);}catch(e){batch.curveError=e.message;}}
 onBatch(batch,++n);}
 if(n<count&&!cancelled())await sleep(700);
 }return {count:n,stopped:cancelled(),timedOut:n<count&&!cancelled()};});
}
export async function readDetector(id){return diagSession(id,readCfg);}
export async function applyDetector(id,s,onStatus=()=>{}){const bytes=configBytes(s);return diagSession(id,async io=>{const before=await readCfg(io);if(before.state===1||before.state===2)throw Error('Sensor is already applying settings');for(let part=0;part<2;part++){const a=new Uint8Array(13);a[0]=part;a.set(bytes.slice(part*12,part*12+12),1);await io.write(GATT.config,view(a));}
 const deadline=Date.now()+90000;while(Date.now()<deadline){const r=await readCfg(io);onStatus(r);if(r.revision!==before.revision&&r.state===3)throw Error('Sensor rejected configuration and restored settings');if(r.revision!==before.revision&&r.state===0){if(r.activeConfig!==s.toLowerCase())throw Error('Active configuration does not match requested settings');return r;}await sleep(500);}throw Error('Settings sent but calibration not confirmed. Read Current Settings before retrying.');});}
