import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const code=source.slice(source.indexOf('async function uploadFirmware('),source.indexOf("$('fwCheck').onclick"));
function harness({inactiveMatches=true,uploadMatches=true}={}){
 const old=new Uint8Array(32).fill(1),target=new Uint8Array(32).fill(2),other=new Uint8Array(32).fill(3),hex=b=>Buffer.from(b).toString('hex');
 const active={slot:0,hash:old,confirmed:true,bootable:true};let inactive={slot:1,hash:inactiveMatches?target:other,bootable:true},pending=false;
 const events=[],saved={};const ctx=vm.createContext({fwId:'sensor',knownMac:()=> 'mac',sensorNames:{},savedPower:()=>null,rememberPower(){},imageState:x=>x,hex,Uint8Array,unhex:()=>target,
 fwStatus(){},fwProgress(){},fwTransferProgress(){},fwByteProgress(){},fwControls(){},showFirmwareProgress(){},fwUploadAbort:null,AbortController,pendingFw:()=>saved,pendingKey:()=> 'mac',save(){events.push('save-verified-record');},
 describeFirmware(){ctx.fwCanReset=pending;},fwCanReset:false,fwFinishing(){events.push('post');},requestFirmwareRestart:async()=>{events.push('restart');return ''; }});
 const smp={state:async()=>({active,images:[active,{...inactive,pending}]}),upload:async()=>{events.push('upload');inactive={slot:1,hash:uploadMatches?target:other,bootable:true};},test:async hash=>{assert.deepEqual(hash,target);events.push('test');pending=true;}};
 vm.runInContext(code,ctx);
 return {events,saved,run:()=>ctx.uploadFirmware(smp,{readPower:async()=>null},{old:hex(old),m:{version:'0.1.21',imageHash:hex(target),sha256:hex(target)},image:target})};
}
test('an exact approved bootable inactive image skips transfer but still tests and verifies activation before reset',async()=>{
 const h=harness();await h.run();assert.deepEqual(h.events,['save-verified-record','test','post','restart']);assert.equal(h.saved.mac.version,'0.1.21');
});
test('different inactive image must be uploaded and verified before test and reset',async()=>{
 const h=harness({inactiveMatches:false});await h.run();assert.deepEqual(h.events,['upload','save-verified-record','test','post','restart']);
});
test('wrong inactive slot hash after upload never requests activation',async()=>{
 const h=harness({inactiveMatches:false,uploadMatches:false});await assert.rejects(h.run(),/hash or bootability/);assert.deepEqual(h.events,['upload']);
});
