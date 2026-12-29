import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf('async function inspectFirmware('),app.indexOf('async function uploadFirmware('));
function fixture({install=true,relay=false}={}){
 let connected=false,sessions=0,uploads=0,restarts=0,downloads=0,decisions=0;
 const status=[],a={version:'0.1.24',hash:new Uint8Array(32),confirmed:true},m={version:'0.1.25',url:'./image.bin',sha256:'a'.repeat(64),imageHash:'b'.repeat(64)};
 const els=new Map(),get=id=>{if(!els.has(id))els.set(id,{textContent:'',hidden:false,setAttribute(){}});return els.get(id);};
 const disconnected=()=>assert.equal(connected,false,'must not keep sensor connected during network/approval work');
 const context=vm.createContext({
  fwId:'test',fwCandidate:null,fwCanConfirm:false,fwCanReset:false,fwDecision:null,fwOperationCancelled:false,fwPreparingDownload:false,fwUploadAbort:null,firmwareActionTitle:'',
  fwProgress(){},fwStatus:m=>status.push(m),fwControls(){},showFirmwareProgress(){},startFirmwareProgress(){},rememberFirmwareTransfer(){},fwTransferProgress(){},
  fwOperation:{phase(){},endMeasurement(){}},$ :get,ble:{native:false},location:{href:'https://example.test/app/'},
  URL,AbortController,setTimeout,clearTimeout,Uint8Array,MODEL:'test',
  sensorFirmwareSession:async fn=>{assert(!connected);sessions++;connected=true;try{return await fn({state:async()=>({active:a,images:[a]})},null,null,{});}finally{connected=false;}},
  imageState:x=>x,describeFirmware:x=>({active:x.active,inactive:null}),hex:b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join(''),
  fetchSensorCatalog:async()=>{disconnected();return {url:'https://example.test/catalog.json',catalog:m};},
  validateManifest:x=>x,newer:(wanted,installed)=>wanted>installed,
  fetch:async()=>{disconnected();downloads++;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(16)};},
  verifyImage:async()=>{disconnected();return {verified:true};},relayMode:()=>relay,sameFirmwareTransfer:()=>false,
  firmwareDecision:async()=>{disconnected();decisions++;return install;},realBle:{sensorOwned:()=>true},knownMac:()=> 'MAC',sensorNames:{},
  selectSensorRelay:()=> 'relay',relayHealthSnapshot:()=>({health:{firmwareVersion:'0.1.34'}}),
  relayBle:{prepareFirmware:async()=>{disconnected();downloads++;}},
  uploadFirmware:async(s,power,c)=>{assert(connected);assert.equal(c.m.version,m.version);uploads++;return '';},
  verifyRestart:async()=>{disconnected();restarts++;}
 });
 vm.runInContext(source,context);
 return {run:()=>context.inspectFirmware(false),counts:()=>({sessions,uploads,restarts,downloads,decisions}),status};
}
test('phone firmware check, download and approval release BLE; approval creates a fresh session',async()=>{
 const f=fixture();await f.run();assert.deepEqual(f.counts(),{sessions:2,uploads:1,restarts:1,downloads:1,decisions:1});
});
test('cancelling firmware approval leaves the sensor disconnected and sends no write',async()=>{
 const f=fixture({install:false});await f.run();assert.deepEqual(f.counts(),{sessions:1,uploads:0,restarts:0,downloads:1,decisions:1});
});
test('relay firmware preparation also happens while the sensor link is closed',async()=>{
 const f=fixture({relay:true});await f.run();assert.deepEqual(f.counts(),{sessions:2,uploads:1,restarts:1,downloads:2,decisions:1});
});
