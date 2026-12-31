import test from 'node:test';
import assert from 'node:assert/strict';
import {createRelayTransport,decodeRelayCapture,relayCommands,watchRelayFirmwareTransfer} from '../src/relay-control.js';
import {hex} from '../src/protocol.js';

test('relay capture includes the actual sequence and matching telemetry',()=>{
 const b=new Uint8Array(340),v=new DataView(b.buffer);
 v.setUint32(0,42,true);b[4]=2;v.setUint16(6,105,true);v.setUint32(296,42,true);
 b[328]=1;v.setUint32(329,42,true);b[333]=3;b[334]=76;v.setUint16(335,2900,true);v.setInt16(337,2345,true);
 const reading=decodeRelayCapture(hex(b));
 assert.equal(reading.filteredMm,105);assert.equal(reading.seq,42);assert.equal(reading.batteryPct,76);assert.equal(reading.telemetryFresh,true);
 assert.throws(()=>decodeRelayCapture(hex(b.subarray(0,339))),/Invalid relay curve count/);
});
function mockCloud(range=2){
 const actions=[];let job,power='010f051e';
 const cloud={active:'owner',signedIn:true,async sensorExchange(id,b){actions.push(b);job={id:String(actions.length),state:'done',result:{ok:true}};if(b.action==='control-write'&&b.payload.characteristic===21)power=b.payload.value;if(b.action==='control-read')job.result.data=b.payload.characteristic===21?power:range.toString(16).padStart(2,'0');return {jobId:job.id};},async sensorExchangeState(){return {job};}};
 return {cloud,actions};
}
test('power read uses relay commands and closes without a Bluetooth chooser',async()=>{
 const {cloud,actions}=mockCloud(),transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x});
 const p=await transport.readPowerSettings('AA:BB:CC:DD:EE:FF');
 assert.equal(p.radarMinutes,15);assert.equal(p.expanded,true);
 assert.deepEqual(actions.map(x=>x.action),['control-open','control-read','control-read','close']);
 assert.equal(new Set(actions.map(x=>x.session)).size,1);
});
test('power write verifies the requested values through the relay, then closes',async()=>{
 const {cloud,actions}=mockCloud(),transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x});
 const desired={radarMinutes:2,windowSeconds:3,quietSeconds:20};
 assert.deepEqual(await transport.writePowerSettings('AA:BB:CC:DD:EE:FF',desired),{...desired,expanded:true});
 assert.deepEqual(actions.map(x=>x.action),['control-open','control-read','control-write','control-read','close']);
 assert.deepEqual(actions[1].payload,{characteristic:22});assert.deepEqual(actions[2].payload,{characteristic:21,value:'01020314'});
 assert.equal(actions[3].payload.characteristic,21);
 assert.equal(new Set(actions.map(x=>x.session)).size,1);
});
test('restore saved power settings reads and verifies through one relay session',async()=>{
 const {cloud,actions}=mockCloud(),transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x});
 const mac='AA:BB:CC:DD:EE:FF',desired={radarMinutes:5,windowSeconds:10,quietSeconds:60};
 const result=await transport.restoreSensor(mac,mac,desired);
 assert.deepEqual(result.settings,{...desired,expanded:true});
 assert.deepEqual(actions.map(x=>x.action),['control-open','control-read','control-read','control-write','control-read','close']);
 assert.equal(new Set(actions.map(x=>x.session)).size,1);
});
test('failed relay command is reported, without any direct radio fallback',async()=>{
 const {cloud,actions}=mockCloud();cloud.sensorExchangeState=async()=>({job:{id:'1',state:'done',result:{ok:false,code:'BLE_TIMEOUT',message:'Sensor connection window timed out'}}});
 const commands=relayCommands({cloud,relayId:'AABBCCDDEEFF',mac:'AA:BB:CC:DD:EE:FF'});
 await assert.rejects(commands.command('control-open'),/BLE_TIMEOUT/);
 await commands.close();assert.deepEqual(actions.map(x=>x.action),['control-open','close']);
});

test('reopened diagnostics recover all stored relay readings without starting or closing a session',async()=>{
 const {cloud,actions}=mockCloud(),mac='AA:BB:CC:DD:EE:FF',b=new Uint8Array(330),v=new DataView(b.buffer);
 b[4]=2;v.setUint32(0,1,true);v.setUint32(296,1,true);
 const first={data:hex(b),observedAt:5000};v.setUint32(0,2,true);v.setUint32(296,2,true);
 const second={data:hex(b),observedAt:7500};
 cloud.sensorExchangeState=async()=>({job:{id:'batch',state:'done',action:'control-diagnostic',sensorMac:'AABBCCDDEEFF',session:'a'.repeat(32),result:{ok:true,samples:[first,second]}}});
 const transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x}),samples=[];
 const result=await transport.diagnosticCapture(mac,{resume:true,onBatch:b=>samples.push(b)});
 assert.equal(result.count,2);assert.deepEqual(samples.map(x=>[x.seq,x.ts]),[[1,5000],[2,7500]]);assert.deepEqual(actions,[]);
});

test('stop a recovered capture without replacing the job or discarding partial readings',async()=>{
 const {cloud,actions}=mockCloud(),mac='AA:BB:CC:DD:EE:FF',b=new Uint8Array(330),v=new DataView(b.buffer);
 b[4]=2;v.setUint32(0,1,true);v.setUint32(296,1,true);
 let stopped=false;
 const job={id:'batch',state:'pending',action:'control-diagnostic',sensorMac:'AABBCCDDEEFF',session:'a'.repeat(32),result:{samples:[{data:hex(b),observedAt:5000}]}};
 cloud.sensorExchangeState=async()=>({job:{...job,state:stopped?'done':'pending',result:{...job.result,...(stopped?{ok:false,code:'CANCELLED'}:{})}}});
 cloud.sensorExchange=async(_,body)=>{actions.push(body);stopped=true;return {ok:true};};
 const transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x}),samples=[];
 const result=await transport.diagnosticCapture(mac,{resume:true,cancelled:()=>true,onBatch:b=>samples.push(b)});
 assert.equal(result.stopped,true);assert.equal(samples.length,1);assert.deepEqual(actions.map(x=>x.action),['cancel-diagnostic']);
});

test('new sensor connects through relay and restores old settings without restoring obsolete windows',async()=>{
 const {cloud,actions}=mockCloud(3),transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x});
 const mac='AA:BB:CC:DD:EE:FF',saved={radarMinutes:5,windowSeconds:10,quietSeconds:60};
 const result=await transport.restoreSensor(mac,mac,saved);
 assert.deepEqual(result.settings,{radarMinutes:5,windowSeconds:2,quietSeconds:30,advertising:true,expanded:true});
 assert.deepEqual(actions.find(x=>x.action==='control-write').payload,{characteristic:21,value:'0105021e'});
 assert.equal(new Set(actions.map(x=>x.session)).size,1);
 const applied=await transport.writePowerSettings(mac,{...result.settings,windowSeconds:3});
 assert.equal(applied.windowSeconds,3);
 assert.equal(applied.advertising,true);
});


function busyRelay(job,{acceptRecovery=true}={}){
 const actions=[];let current=job,confirmations=0;
 const cloud={active:'owner',signedIn:true,async sensorExchange(_,b){
  actions.push(b);
  if(b.action==='control-open'&&!b.recoverJobId)throw Object.assign(Error('busy'),{status:409,code:'RELAY_BUSY'});
  current={id:'new-job',state:'done',result:{ok:true}};return {jobId:current.id};
 },async sensorExchangeState(){return {job:current};}};
 const commands=relayCommands({cloud,relayId:'relay',mac:'AA:BB:CC:DD:EE:FF',confirmRecovery:()=>{confirmations++;return acceptRecovery;}});
 return {commands,actions,confirmations:()=>confirmations};
}
test('recover a previous completed relay session only after explicit approval',async()=>{
 const job={id:'old-job',state:'done',result:{ok:true}};
 const denied=busyRelay(job,{acceptRecovery:false});
 await assert.rejects(denied.commands.command('control-open'),/not been closed/);
 await denied.commands.close();assert.equal(denied.actions.length,1);
 const approved=busyRelay(job);
 await approved.commands.command('control-open');
 assert.equal(approved.confirmations(),1);assert.equal(approved.actions[1].recoverJobId,job.id);
 await approved.commands.close();
 assert.deepEqual(approved.actions.map(a=>a.action),['control-open','control-open','close']);
});
test('a genuinely pending upload is never released by a new session',async()=>{
 const h=busyRelay({id:'upload',state:'pending',action:'control-upload',expiresAt:Date.now()+60000});
 await assert.rejects(h.commands.command('control-open'),/Firmware transfer in progress.*seconds/);
 await h.commands.close();assert.equal(h.confirmations(),0);assert.equal(h.actions.length,1);
});
test('a completed failure is recovered without prompting',async()=>{
 const h=busyRelay({id:'failed',state:'done',result:{ok:false,code:'DOWNLOAD_FAILED'}});
 await h.commands.command('control-open');assert.equal(h.confirmations(),0);
 assert.equal(h.actions[1].recoverJobId,'failed');await h.commands.close();
});
test('cleanup waits for a delayed open and shares the close request',async()=>{
 let resolveOpen,actions=[];
 const cloud={active:'owner',signedIn:true,sensorExchange(_,b){actions.push(b.action);if(b.action==='control-open')return new Promise(r=>resolveOpen=r);return Promise.resolve({jobId:'closed'});}};
 const commands=relayCommands({cloud,relayId:'relay',mac:'AA:BB:CC:DD:EE:FF'});
 const p=commands.command('control-open');await Promise.resolve();
 const a=commands.close(),b=commands.close();assert.equal(a,b);assert.deepEqual(actions,['control-open']);
 resolveOpen({jobId:'opened'});await assert.rejects(p,{name:'AbortError'});await a;
 assert.deepEqual(actions,['control-open','close']);
});

test('new relay prepares an approved sensor image without opening a BLE control session',async()=>{
 const {cloud,actions}=mockCloud(),transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x});
 const relayManifest={version:'0.1.21',size:332063,sha256:'a'.repeat(64),imageHash:'b'.repeat(64)};
 const url='https://william-trout.github.io/TroutSense-App/firmware/xm126_bthome_tank.signed.bin';
 await transport.prepareFirmware('AA:BB:CC:DD:EE:FF',{relayManifest,url});
 assert.deepEqual(actions.map(a=>a.action),['control-download','close']);
 assert.deepEqual(actions[0].payload,{...relayManifest,url});
});
test('reopened sensor upload reattaches to the same relay job, reports its measured progress and sends no POST',async()=>{
 const mac='AA:BB:CC:DD:EE:FF',base={id:'upload',action:'control-upload',sensorMac:'AABBCCDDEEFF',state:'pending',expiresAt:100000};
 const jobs=[{...base,result:{code:'UPLOAD',progress:12}},{...base,result:{code:'UPLOAD',progress:64}},{...base,state:'done',result:{ok:true,code:'COMPLETE'}}];
 let reads=0,posts=0;const cloud={signedIn:true,active:'owner',async sensorExchangeState(){return {job:jobs[reads++]};},async sensorExchange(){posts++;}};
 const percentages=[];const result=await watchRelayFirmwareTransfer({cloud,relayId:'relay',mac,now:()=>0,wait:async()=>{},onProgress:p=>percentages.push(p)});
 assert.deepEqual(percentages,[12,64,100]);assert.equal(result.state,'done');assert.equal(result.ok,true);assert.equal(posts,0);
});
test('closing the recovered progress monitor leaves the running relay upload alone',async()=>{
 const abort=new AbortController(),job={id:'upload',action:'control-upload',sensorMac:'AABBCCDDEEFF',state:'pending',expiresAt:100000,result:{code:'UPLOAD',progress:22}};let posts=0;
 const cloud={signedIn:true,active:'owner',async sensorExchangeState(){return {job};},async sensorExchange(){posts++;}};
 await assert.rejects(watchRelayFirmwareTransfer({cloud,relayId:'relay',mac:'AA:BB:CC:DD:EE:FF',signal:abort.signal,now:()=>0,wait:async()=>abort.abort()}),{name:'AbortError'});assert.equal(posts,0);
 assert.equal(await watchRelayFirmwareTransfer({cloud,relayId:'relay',mac:'11:22:33:44:55:66',now:()=>0}),null);
});
test('a lost polling connection does not close an outstanding relay firmware job unless cancelled explicitly',async()=>{
 const actions=[],cloud={signedIn:true,active:'owner',async sensorExchange(_,b){actions.push(b.action);return {jobId:'upload'};},async sensorExchangeState(){throw Object.assign(Error('Sign in again'),{status:401});}};
 const commands=relayCommands({cloud,relayId:'relay',mac:'AA:BB:CC:DD:EE:FF'});
 await assert.rejects(commands.command('control-upload',{}),/Sign in again/);await commands.close();assert.deepEqual(actions,['control-upload']);await commands.close({cancel:true});assert.deepEqual(actions,['control-upload','close']);
});

test('fixed-advertising sensor restores selected cadence using compatible wire bytes through the relay',async()=>{
 const {cloud,actions}=mockCloud(4),transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x});
 const mac='AA:BB:CC:DD:EE:FF';
 const result=await transport.restoreSensor(mac,mac,{radarMinutes:30,windowSeconds:10,quietSeconds:60});
 assert.equal(result.settings.radarMinutes,30);
 assert.equal(result.settings.fixedAdvertising,true);
 assert.deepEqual(actions.find(a=>a.action==='control-write').payload,{characteristic:21,value:'011e021e'});
 assert.equal(actions.filter(a=>a.action==='control-open').length,1);
});

test('relay 1.32 bundles power read/restore and read now into self-contained jobs',async()=>{
 const actions=[];let job;
 const record=new Uint8Array(42);record[0]=1;record.set([1,5,2,30,4],1);
 const sample=new Uint8Array(330),v=new DataView(sample.buffer);sample[4]=2;v.setUint32(0,5,true);v.setUint32(296,5,true);
 const cloud={active:'owner',signedIn:true,async sensorExchange(id,b){actions.push(b);job={id:String(actions.length),state:'done',result:{ok:true,data:hex(b.action==='control-sample'?sample:record)}};return {jobId:job.id};},async sensorExchangeState(){return {job};}};
 const transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x,supportsCombined:()=>true});
 const mac='AA:BB:CC:DD:EE:FF',p={radarMinutes:5,windowSeconds:10,quietSeconds:60};
 assert.equal((await transport.readPowerSettings(mac)).fixedAdvertising,true);
 assert.equal((await transport.restoreSensor(mac,mac,p)).settings.radarMinutes,5);
 let batch;await transport.capture(mac,{count:1,publish:true,onBatch:b=>{batch=b;}});assert.equal(batch.seq,5);
 assert.deepEqual(actions.map(a=>a.action),['control-settings','control-settings','control-sample']);
 assert.deepEqual(actions[1].payload,{mode:'restore',power:'01050a3c',advertising:false});
 assert.equal(actions[2].payload.publish,true);
});


test('standalone failed polling closes its own pending read, not another session',async()=>{
 const calls=[];let own;
 const cloud={active:'owner',signedIn:true,async sensorExchange(id,b){calls.push(b);if(b.action==='control-sample')own=b.session;return {jobId:'sample'};},async sensorExchangeState(){throw Object.assign(Error('Sign in again'),{status:401});}};
 const transport=createRelayTransport({cloud,selectRelay:()=> 'relay',resolveMac:x=>x,supportsCombined:()=>true});
 await assert.rejects(transport.capture('AA:BB:CC:DD:EE:FF',{count:1,publish:true}),/Sign in again/);
 assert.deepEqual(calls.map(x=>x.action),['control-sample','close']);
 assert.equal(calls[1].session,own);
});
test('same-tank Read Now reattaches to a pending read without cancelling it or issuing a second read',async()=>{
 const calls=[],raw=new Uint8Array(330),v=new DataView(raw.buffer);raw[4]=2;v.setUint32(0,42,true);v.setUint32(296,42,true);
 let reads=0;const job={id:'sample',state:'pending',action:'control-sample',readNow:true,sensorMac:'AABBCCDDEEFF'};
 const cloud={active:'owner',signedIn:true,async sensorExchange(id,b){calls.push(b.action);throw Object.assign(Error('Busy'),{code:'RELAY_BUSY',status:409});},async sensorExchangeState(){return {job:++reads===1?job:{...job,state:'done',result:{ok:true,data:hex(raw)}}};}};
 const transport=createRelayTransport({cloud,selectRelay:()=> 'relay',resolveMac:x=>x,supportsCombined:()=>true});
 let batch;await transport.capture('AA:BB:CC:DD:EE:FF',{count:1,publish:true,onBatch:x=>batch=x});assert.equal(batch.seq,42);assert.deepEqual(calls,['control-sample']);
});
test('a different tank or firmware operation cannot be cancelled by Read Now',async()=>{
 const calls=[];
 const cloud={active:'owner',signedIn:true,async sensorExchange(id,b){calls.push(b.action);throw Object.assign(Error('Busy'),{code:'RELAY_BUSY',status:409});},async sensorExchangeState(){return {job:{id:'upload',state:'pending',action:'control-upload',sensorMac:'AABBCCDDEEFF',result:{message:'Uploading firmware'},expiresAt:Date.now()+60000}};}};
 const transport=createRelayTransport({cloud,selectRelay:()=> 'relay',resolveMac:x=>x,supportsCombined:()=>true});
 await assert.rejects(transport.capture('AA:BB:CC:DD:EE:FF',{count:1,publish:true}),/Uploading firmware/);assert.deepEqual(calls,['control-sample']);
});
test('fast Read Now is enabled only through a compatible relay and fixed-advertising sensor',async()=>{
 const calls=[],raw=new Uint8Array(330),v=new DataView(raw.buffer);raw[4]=2;v.setUint32(0,42,true);v.setUint32(296,42,true);
 const cloud={active:'owner',signedIn:true,async sensorExchange(id,b){calls.push(b);return {jobId:'sample'};},async sensorExchangeState(){return {job:{id:'sample',state:'done',result:{ok:true,data:hex(raw)}}};}};
 const transport=createRelayTransport({cloud,selectRelay:()=> 'relay',resolveMac:x=>x,supportsCombined:()=>true,supportsFastRead:()=>true});
 await transport.capture('AA:BB:CC:DD:EE:FF',{count:1,publish:true});assert.equal(calls[0].payload.fast,true);
});

test('Read Now with diagnostics uses one published relay sample and preserves its matching curve',async()=>{
 const actions=[],raw=new Uint8Array(360),v=new DataView(raw.buffer);
 raw[4]=2;raw[5]=1;v.setUint32(0,42,true);v.setUint32(296,42,true);v.setUint16(6,105,true);
 raw[8]=1;raw[9]=0;v.setUint16(12,1050,true);v.setInt16(14,-1200,true);
 raw[328]=1;v.setUint32(329,42,true);raw[333]=3;raw[334]=76;v.setUint16(335,2900,true);v.setInt16(337,2345,true);
 raw[339]=1;v.setUint16(340,18,true);v.setUint32(342,42,true);v.setUint16(346,1,true);v.setUint16(350,1,true);raw[353]=1;
 v.setInt16(354,105,true);v.setUint16(356,500,true);raw[359]=1;
 const cloud={active:'owner',signedIn:true,async sensorExchange(id,b){actions.push(b);return {jobId:'sample'};},async sensorExchangeState(){return {job:{id:'sample',state:'done',result:{ok:true,data:hex(raw),observedAt:12345}}};}};
 const transport=createRelayTransport({cloud,selectRelay:()=> 'relay',resolveMac:x=>x,supportsCombined:()=>true,supportsFastRead:()=>true});
 let result;await transport.capture('AA:BB:CC:DD:EE:FF',{count:1,publish:true,includeCurve:true,includeTelemetry:true,onBatch:b=>{result=b;}});
 assert.deepEqual(actions.map(a=>a.action),['control-sample']);
 assert.deepEqual(actions[0].payload,{curve:true,telemetry:true,publish:true});
 assert.equal(result.seq,42);assert.equal(result.curve.seq,42);assert.equal(result.curve.matchesSnapshot,true);
 assert.equal(result.curve.points[0].magnitude,500);assert.equal(result.frames[0].peaks[0].mm,105);
 assert.equal(result.relayObservedAt,12345);
});
test('extended relay Read Now retains six distinct sequence-bound frame curves',async()=>{
 const raw=new Uint8Array(330),v=new DataView(raw.buffer);raw[4]=2;raw[5]=6;v.setUint32(0,42,true);v.setUint32(296,42,true);v.setUint16(6,105,true);
 for(let i=0;i<6;i++)raw[9+44*i]=255;
 const frameCurves=Array.from({length:6},(_,frame)=>{const b=new Uint8Array(21),d=new DataView(b.buffer);b[0]=1;d.setUint16(1,18,true);d.setUint32(3,42,true);d.setUint16(7,1,true);d.setUint16(11,1,true);b[13]=frame<<4;b[14]=2;d.setInt16(15,105,true);d.setUint16(17,500+frame,true);b[20]=1;return {seq:42,frame,data:hex(b)};});
 const calls=[],cloud={active:'owner',signedIn:true,async sensorExchange(id,b){calls.push(b);return {jobId:'sample'};},async sensorExchangeState(){return {job:{id:'sample',state:'done',result:{ok:true,data:hex(raw),frameCurves,observedAt:12345}}};}};
 const transport=createRelayTransport({cloud,selectRelay:()=> 'relay',resolveMac:x=>x,supportsCombined:()=>true,supportsAllCurves:()=>true});
 let result;await transport.capture('AA:BB:CC:DD:EE:FF',{count:1,publish:true,includeCurve:true,allCurves:true,onBatch:b=>result=b});
 assert.equal(calls[0].payload.allCurves,true);assert.deepEqual(result.curves.map(c=>c.points[0].magnitude),[500,501,502,503,504,505]);assert.equal(result.curve.frame,5);
 frameCurves[2].seq=43;await transport.capture('AA:BB:CC:DD:EE:FF',{count:1,publish:true,includeCurve:true,allCurves:true,onBatch:b=>result=b});
 assert.deepEqual(result.curves.map(c=>c.frame),[0,1,3,4,5]);assert.match(result.curveError,/unavailable/);
});
