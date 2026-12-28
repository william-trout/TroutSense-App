import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {firmwareDecision} from '../src/firmware-update.js';

test('firmware decision is explicit and releases on cancellation, timeout or disconnected sensor',async()=>{
 let choose;
 const yes=firmwareDecision({onReady:fn=>{choose=fn}});
 choose(true);assert.equal(await yes,true);
 const no=firmwareDecision({onReady:fn=>{choose=fn}});
 choose(false);assert.equal(await no,false);
 const controller=new AbortController();
 const aborted=firmwareDecision({signal:controller.signal});controller.abort();
 await assert.rejects(aborted,{name:'AbortError'});
 await assert.rejects(firmwareDecision({timeout:10}),/timed out/);
 let connected=true;
 const gone=firmwareDecision({connected:()=>connected,poll:1});
 connected=false;await assert.rejects(gone,/disconnected/);
});

const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const inspect=source.slice(source.indexOf('async function inspectFirmware('),source.indexOf('async function uploadFirmware('));
function harness(decision,available=true){
 const events=[],nodes=new Map(),active={version:'0.1.18',hash:new Uint8Array(32),confirmed:true};
 const session={closed:false,state:async()=>{events.push('read-state');return {active,images:[active]}}};
 const scope={signal:new AbortController().signal,check(){},setPresentationVisible(v){events.push(v?'resume-progress':'show-decision')}};
 const ctx=vm.createContext({relayMode:()=>false,
  fwId:'sensor',fwCandidate:null,fwCanConfirm:false,fwCanReset:false,fwDecision:null,
  startFirmwareProgress(){},rememberFirmwareTransfer(){},fwOperation:{phase(){}},fwOperationCancelled:false,fwProgress(){},fwStatus(){},fwControls(){},showFirmwareProgress(){},showNoUpdates(){events.push('no-update')},
  sensorFirmwareSession:async fn=>{events.push('connect');try{return await fn(session,null,null,{})}finally{events.push('disconnect')}},
  imageState:x=>x,describeFirmware:({active})=>({active,staged:null,matchesActive:false}),hex:()=> 'old',
  MODEL:'model',fetchSensorCatalog:async()=>({url:'https://test.invalid/',catalog:{available,schema:1,model:'model',version:'0.1.19',url:'firmware.bin'}}),
  validateManifest:x=>x,newer:()=>true,verifyImage:async()=>new Uint8Array(3),
  URL,AbortSignal,location:{href:'https://test.invalid/'},ble:{native:false},fetch:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(3)}),
  bluetoothScope:()=>scope,firmwareDecision:async({onReady})=>{onReady(()=>{});events.push('decision');return decision},
  $:id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,setAttribute(){}});return nodes.get(id)},
  realBle:{sensorOwned:()=>true},knownMac:()=> 'mac',sensorNames:{},
  uploadFirmware:async(s,io,c)=>{assert.equal(s,session);assert.equal(c.m.version,'0.1.19');events.push('upload-same-connection');return ''},
  verifyRestart:async()=>events.push('reconnect-after-restart')
 });
 vm.runInContext(inspect,ctx);
 return {events,run:()=>ctx.inspectFirmware(false)};
}
test('check and installation reuse one session, with post-restart verification only after disconnect',async()=>{
 const h=harness(true);await h.run();
 assert.deepEqual(h.events,['connect','read-state','show-decision','decision','resume-progress','upload-same-connection','disconnect','reconnect-after-restart']);
});
test('cancel or no available update disconnects without upload or reconnect',async()=>{
 const cancelled=harness(false);await cancelled.run();
 assert.deepEqual(cancelled.events,['connect','read-state','show-decision','decision','disconnect']);
 const no=harness(true,false);await no.run();
 assert.deepEqual(no.events,['connect','read-state','no-update','disconnect']);
});

