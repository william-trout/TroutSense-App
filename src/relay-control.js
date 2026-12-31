// Relay-only operations. This transport never calls navigator.bluetooth.
import {withRelayRequestTimeout} from './relay-session.js';
import {bluetoothScope} from './bluetooth-session.js';
import {GATT,view,hex,decodeSnapshot,decodeReadNowTelemetry,decodeCurvePage,configBytes,u32} from './protocol.js';
import {powerTransport,legacyPower,powerForSensor,encodePower,decodePower,samePower} from './power-settings.js';
import {tankRangeConfig} from './detector.js';
import {packet,decode,unhex} from './smp.js';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const charId=uuid=>parseInt(uuid.slice(-2),16);
const cancelError=()=>new DOMException('Relay operation cancelled.','AbortError');
const uniqueSession=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
const deadlines={'control-open':210000,'control-capture':95000,'control-sample':285000,'control-settings':285000,'control-upload':1800000,'control-download':360000,'relay-health':65000,'relay-restart':65000};
const firmwareAction=a=>a==='control-upload'||a==='control-download';
const retryable=e=>[502,503,504,429].includes(e?.status)||e?.code==='API_UNAVAILABLE'||e instanceof TypeError;
// Reattach to an existing job using GET only: no new upload, close, or
// takeover is sent, including on a reload, network error, or monitor exit.
export async function watchRelayFirmwareTransfer({cloud,relayId,mac,signal,onStart=()=>{},onProgress=()=>{},onStatus=()=>{},request=withRelayRequestTimeout,wait=sleep,now=Date.now}){
 const owner=cloud.active,normalized=mac.replace(/:/g,'').toUpperCase();
 const check=()=>{if(signal?.aborted)throw cancelError();if(!cloud.signedIn||cloud.active!==owner)throw Error('Sign in to the relay account.');};
 const state=async()=>{check();const result=await request(s=>cloud.sensorExchangeState(relayId,{signal:s}));check();return result?.job;};
 let job=await state();
 if(!job||!firmwareAction(job.action)||job.sensorMac!==normalized||job.state!=='pending')return null;
 const {id,action}=job,deadline=Math.min(Number.isFinite(job.expiresAt)?job.expiresAt:Infinity,now()+deadlines[action]);
 onStart(job);let last='';
 for(;;){
  check();if(job?.id!==id||job.action!==action||job.sensorMac!==normalized)return {state:'changed'};
  const r=job.result??{};
  if(job.state==='done'){if(r.ok)onProgress(100,action==='control-upload'?'UPLOAD':'DOWNLOAD');return {state:'done',ok:!!r.ok,code:r.code,message:r.message};}
  if(job.state==='expired'||now()>=deadline)return {state:'expired'};
  const key=r.code+'|'+r.progress;if(key!==last){last=key;onStatus(r.message??(action==='control-upload'?'Relay firmware transfer in progress…':'Relay firmware download in progress…'));if(r.code==='UPLOAD'||r.code==='DOWNLOAD')onProgress(r.progress??0,r.code);}
  await wait(1000);check();
  for(;;){try{job=await state();break;}catch(e){check();if(!retryable(e))throw e;if(now()>=deadline)return {state:'expired'};onStatus('Cloud connection interrupted. The relay continues independently; reconnecting…');await wait(1500);}}
 }
}
export function relayCommands({cloud,relayId,mac,scope=bluetoothScope(),report=()=>{},cancelled=()=>false,confirmRecovery=()=>false}) {
 const owner=cloud.active,session=uniqueSession();
 let closing=false,started=false,closePromise=null,pendingPost=null,preservePending=false,terminal=false;
 const check=()=>{scope?.check();if(cancelled())throw cancelError();if(!cloud.signedIn||cloud.active!==owner)throw Error('Sign in to the relay account.');};
 const post=(action,payload,recoverJobId)=>{
  const body={sensorMac:mac,session,action,payload,...(recoverJobId?{recoverJobId}:{})};
  const request=withRelayRequestTimeout(signal=>cloud.sensorExchange(relayId,body,{signal}));
  pendingPost=request;return request.finally(()=>{if(pendingPost===request)pendingPost=null;});
 };
 // Share cleanup between Cancel and finally. Wait for an in-flight POST
 // before closing, so a delayed open cannot leave an orphaned lease.
 const close=({cancel=false,onlyPending=false}={})=>{
  if(onlyPending&&terminal)return Promise.resolve();
  // A lost browser or polling connection is not a request to cancel a
  // firmware job that is already running on the relay.
  if(preservePending&&!cancel)return Promise.resolve();
  if(closePromise)return closePromise;if(!started||cloud.active!==owner)return Promise.resolve();
  closing=true;closePromise=(async()=>{
   try{await pendingPost;}catch{}
   for(let i=0;i<2&&cloud.active===owner;i++){
    try{await withRelayRequestTimeout(signal=>cloud.sensorExchange(relayId,{sensorMac:mac,session,action:'close',chunks:[]},{signal}),4000);return;}
    catch(e){if(e.status===409||e.status===403||e.status===401)return;}
   }
  })();return closePromise;
 };
 const notify=(m,p)=>{if(!scope?.signal.aborted){scope?.report(m);report(m,p);}};
 async function command(action,payload={},onProgress,onResult){
  check();if(closing)throw cancelError();started=true;terminal=false;
  if(firmwareAction(action))preservePending=true;
  let reply;
  try{reply=await post(action,payload);}
  catch(e){
   if(e.code!=='RELAY_BUSY')throw e;
   // A competing session is not ours to close. A second Read Now for the
   // same tank can watch the original read-only job without requeuing it.
   started=false;check();
   if(action!=='control-open'){
    const {job}=await withRelayRequestTimeout(signal=>cloud.sensorExchangeState(relayId,{signal}));
    check();
    if(action==='control-sample'&&payload.publish===true&&job?.readNow===true&&job.action===action&&job.sensorMac===mac.replace(/:/g,'').toUpperCase()&&['pending','done'].includes(job.state)){
     reply={jobId:job.id};notify('Resuming the relay’s existing Read Now operation…');
    }else{
     const remaining=job?.state==='pending'&&Number.isFinite(job.expiresAt)?Math.max(1,Math.ceil((job.expiresAt-Date.now())/1000)):null;
     throw Error((job?.result?.message??'Another relay operation is active.')+(remaining?' Session expires in up to '+remaining+' seconds.':' Check My Relays → Health.')+' No phone Bluetooth fallback was attempted.');
    }
   }else{
   // The Cloud reports whether work is pending or the earlier command ended.
   // Only the owner can explicitly recover a completed session; never cancel
   // pending work or retry a firmware transfer automatically.
   started=false;check();
   const {job}=await withRelayRequestTimeout(signal=>cloud.sensorExchangeState(relayId,{signal}));
   check();
   if(job?.state==='done'){
    if(job.result?.ok!==false&&!await confirmRecovery(job))throw Error('A previous relay session has not been closed. Retry when no other device is using the sensor.');
    check();if(closing)throw cancelError();started=true;
    notify('Releasing previous relay session and connecting…');
    reply=await post(action,payload,job.id);
   }else if(!job||job.state==='expired'){
    started=true;reply=await post(action,payload);
   }else{
    const remaining=Number.isFinite(job.expiresAt)?Math.max(1,Math.ceil((job.expiresAt-Date.now())/1000)):null;
    const detail=job.result?.message|| (job.action==='control-upload'?'Firmware transfer in progress.':'Relay operation in progress.');
    throw Error(detail+' Wait for the previous operation to finish'+(remaining?' (session expires in up to '+remaining+' seconds)':'')+'.');
   }
   }
  }
  check();if(closing)throw cancelError();
  const {jobId}=reply;
  if(!jobId)throw Error('Cloud did not return a relay job ID.');
  scope?.trackRelayJob({relayId,mac:mac.replace(/:/g,'').toUpperCase(),jobId,session:started?session:null,action,standalone:['control-sample','control-settings','relay-health','relay-restart'].includes(action)});
  const end=Date.now()+(action==='control-sample'&&payload.fast===true?55000:deadlines[action]??35000);let last='',errors=0;
  while(Date.now()<end){
   check();let job;
   try{({job}=await withRelayRequestTimeout(signal=>cloud.sensorExchangeState(relayId,{signal})));errors=0;}
   catch(e){check();if(!retryable(e)||(++errors>=3&&!firmwareAction(action)))throw e;notify(firmwareAction(action)?'Cloud connection interrupted. Relay transfer continues; reconnecting…':'Cloud connection interrupted; retrying.');await sleep(1500);continue;}
   if(job?.id!==jobId){throw Error('Relay command was replaced. Reopen the operation.');}
   const result=job.result;
   if(job.state==='done'){
    terminal=true;
    if(firmwareAction(action))preservePending=false;
    if(!result?.ok)throw Object.assign(Error((result?.code?result.code+' · ':'')+(result?.message??'Relay operation failed.')),{code:result?.code});
    onResult?.(result);return result.data;
   }
   if(job.state==='expired'){terminal=true;break;}
   if(result?.code){if(['control-sample','control-settings'].includes(action)&&['CONNECTED','DISCOVER','AUTHORIZING','READY','READ','WRITE','MEASURE','CURVE'].includes(result.code)&&scope&&!scope.connected)scope.ready();const progress=result.progress??0,m=result.code+' · '+(result.message??'');if(last!==m+progress){notify(m,progress);onProgress?.(progress,result.code);last=m+progress;}}
   await sleep(['control-upload','control-download'].includes(action)?1000:500);
  }
  throw Error('Relay operation timed out. Check My Relays → Health. No phone Bluetooth fallback was attempted.');
 }
 return {command,close,check};
}
function readConfig(data){const d=view(data);if(d.byteLength!==28)throw Error('Unsupported detector config');return {activeConfig:hex(new DataView(d.buffer,d.byteOffset,24)),state:d.getUint8(24),revision:d.getUint16(26,true)};}
export function decodeRelayCapture(h){
 const b=unhex(h);if(b.length<330)throw Error('Incomplete relay radar response');
 const snapshot=decodeSnapshot(b.subarray(0,300)),batch={...snapshot,...readConfig(b.subarray(300,328)),ts:Date.now()};
 const flags=b[328];let i=329;
 if(flags&1){Object.assign(batch,decodeReadNowTelemetry(b.subarray(i,i+10),snapshot.seq));i+=10;}
 const pageCount=b[i++];if(pageCount>26||pageCount===undefined)throw Error('Invalid relay curve count');
 let points=[],seq,total,curveFlags;
 for(let page=0;page<pageCount;page++){
  if(i+2>b.length)throw Error('Truncated curve page');const n=b[i]+256*b[i+1];i+=2;
  if(i+n>b.length)throw Error('Truncated curve');const p=decodeCurvePage(b.subarray(i,i+n));i+=n;
  if(!page){seq=p.seq;total=p.total;curveFlags=p.flags;}if(seq!==p.seq||total!==p.total||p.first!==points.length)throw Error('Curve changed');points.push(...p.points);
 }
 if(i!==b.length||pageCount&&points.length!==total)throw Error('Incomplete relay curve');
 if(pageCount)batch.curve={seq,flags:curveFlags,points,matchesSnapshot:seq===snapshot.seq};
 if(flags&2)batch.curveError='Relay could not read the complete radar curve.';
 return batch;
}
// Relay uploads each extended curve as a separately acknowledged frame.
export function decodeRelayFrameCurve(value,seq,frame){
 const b=unhex(value);if(b.length<15||b.length>14500||!b[0]||b[0]>26)throw Error('Invalid relay frame curve');
 let off=1,points=[],total,flags;
 for(let page=0;page<b[0];page++){
  if(off+2>b.length)throw Error('Truncated relay frame curve');
  const n=b[off]+256*b[off+1];off+=2;if(off+n>b.length)throw Error('Truncated relay frame curve');
  const p=decodeCurvePage(b.subarray(off,off+n));off+=n;
  if(!page){total=p.total;flags=p.flags;}
  if(p.format!==2||p.frame!==frame||p.seq!==seq||p.total!==total||p.flags!==flags||p.first!==points.length)throw Error('Mismatched relay frame curve');
  points.push(...p.points);
 }
 if(off!==b.length||points.length!==total)throw Error('Incomplete relay frame curve');
 return {seq,frame,format:2,flags,points,matchesSnapshot:true};
}
async function applyDetectorIO(io,s,before,onStatus=()=>{}){
 const bytes=configBytes(s);if(before.state===1||before.state===2)throw Error('Sensor is already applying settings');
 if(before.activeConfig===s.toLowerCase()&&before.state===0)return before;
 for(let part=0;part<2;part++){const a=new Uint8Array(13);a[0]=part;a.set(bytes.slice(part*12,part*12+12),1);await io.write(GATT.config,view(a));}
 await io.requestMeasurement();
 const deadline=Date.now()+90000;
 while(Date.now()<deadline){const r=await io.readCfg();onStatus(r);if(r.revision!==before.revision&&r.state===3)throw Error('Sensor rejected configuration and restored settings');if(r.revision!==before.revision&&r.state===0){if(r.activeConfig!==s.toLowerCase())throw Error('Active configuration does not match requested settings');return r;}await sleep(600);}
 throw Error('Settings sent but calibration not confirmed. Read Current Settings before retrying.');
}
class RelaySmp{
 constructor(io){this.io=io;this.seq=0;this.closed=false;}
 async request(op,group,id,data={}){
  const p=packet(op,group,id,this.seq++&255,data),r=unhex(await this.io.command('control-smp',{packet:hex(p)}));
  if(r.length<8||r[0]!==op+1||r[1]||r[2]*256+r[3]!==r.length-8||r.slice(4,8).some((v,i)=>v!==p[i+4]))throw Error('Unexpected sensor firmware reply');
  const out=decode(r.slice(8));if(!out||out.rc||out.err?.rc)throw Error('Sensor firmware command failed');return out;
 }
 state(){return this.request(0,1,0);}
 test(hash){return this.request(2,1,0,{hash,confirm:false});}
 confirm(hash){return this.request(2,1,0,{hash,confirm:true});}
 reset(){return this.request(2,0,5);}
 async upload(image,sha,progress,signal){
  const abort=()=>{this.closed=true;void this.io.close({cancel:true});};
  if(signal?.aborted)throw cancelError();signal?.addEventListener('abort',abort,{once:true});
  try{const m=image.relayManifest;if(!m||m.sha256!==hex(sha))throw Error('Relay firmware requires an approved catalog image.');
   await this.io.command('control-upload',{version:m.version,size:m.size,sha256:m.sha256,imageHash:m.imageHash,url:image.url},(pct,code)=>{if(code==='UPLOAD')progress(Math.floor(pct*m.size/100),m.size,{estimated:true,percent:pct});});
   if(signal?.aborted)throw cancelError();progress(m.size,m.size);
  }finally{signal?.removeEventListener('abort',abort);}
 }
}
export function decodeSettingsTask(data){
 const b=unhex(data),d=view(b);
 if(b.length!==42||b[0]>7)throw Error('Invalid combined settings response');
 let settings=null,radar=null,geometry=null;
 if(b[0]&1){const cap=b[5];if(cap>5)throw Error('Invalid sensor capability');settings={...decodePower(b.subarray(1,5)),expanded:cap>=2,...(cap>=3?{advertising:true}:{}),...(cap>=4?{fixedAdvertising:true}:{}),...(cap===5?{fixedBurst:true}:{})};}
 if(b[0]&2)radar=readConfig(b.subarray(6,34));
 if(b[0]&4)geometry={floorMm:d.getUint32(34,true),diameterMm:d.getUint32(38,true)};
 return {settings,radar,geometry,authorized:true};
}
const savedPowerPayload=p=>p?{power:hex(encodePower(p)),advertising:!!p.advertising}:{};
export function createRelayTransport({cloud,selectRelay,resolveMac,confirmRecovery,supportsCombined=()=>false,supportsFastRead=()=>false,supportsAllCurves=()=>false}){
 function combined(id){const mac=resolveMac(id);return !!mac&&supportsCombined(selectRelay(mac));}
 async function standalone(id,action,payload,report=()=>{},cancelled=()=>false,onResult){
  const mac=resolveMac(id);if(!mac)throw Error('Select a registered sensor.');
  const scope=bluetoothScope(),commands=relayCommands({cloud,relayId:selectRelay(mac),mac,scope,report,cancelled});
  const off=scope?.onCancel(()=>commands.close({cancel:true,onlyPending:true}));
  try{
   scope?.waiting(210000);report('Waiting for relay-to-sensor connection…');
   const data=await commands.command(action,payload,undefined,onResult);
   if(scope&&!scope.connected)scope.ready();
   return data;
  }finally{
   if(scope?.connected)scope.finishing();off?.();
   // A terminal standalone job has already closed its BLE link. A failed
   // poll/timeout must release our still-pending job; an attached or competing
   // job is not ours to cancel.
   await commands.close({cancel:true,onlyPending:true});
  }
 }
 const settings=(id,mode,payload={},report)=>standalone(id,'control-settings',{mode,...payload},report).then(decodeSettingsTask);
 async function session(id,fn,report=()=>{},cancelled=()=>false){
  const mac=resolveMac(id);if(!mac)throw Error('Select a registered sensor.');
  const relayId=selectRelay(mac),scope=bluetoothScope(),commands=relayCommands({cloud,relayId,mac,scope,report,cancelled,confirmRecovery});
  const off=scope?.onCancel(()=>commands.close({cancel:true}));
  const read=async ch=>view(unhex(await commands.command('control-read',{characteristic:charId(ch)})));
  const write=(ch,d)=>commands.command('control-write',{characteristic:charId(ch),value:hex(d)});
  const io={...commands,read,write,readCfg:async()=>readConfig(await read(GATT.config)),requestMeasurement:async()=>{await write(GATT.measure,Uint8Array.of(1));return true;}};
  const applyDetector=async(s,onStatus)=>applyDetectorIO(io,s,await io.readCfg(),onStatus);
  const applyTankRange=async(mm,report=()=>{})=>{const before=await io.readCfg();return applyDetectorIO(io,tankRangeConfig(before.activeConfig,mm),before,()=>report('Applying radar range and waiting for calibration…'));};
  const power={...powerTransport(read,write,GATT.power,GATT.powerRange),applyDetector,applyTankRange};
  try{scope?.waiting(210000);report('Waiting for relay-to-sensor connection…');await commands.command('control-open');scope?.ready();return await fn(io,power);}
  finally{if(scope?.connected)scope.finishing();off?.();await commands.close();}
 }
 // A diagnostic batch is one self-contained relay job. GET returns the
 // accumulated results, including after the browser is suspended or reloaded.
 async function diagnosticCapture(id,{count=10,includeCurve=false,allCurves=false,readNowId=null,appVersion=null,resume=false,startIfMissing=true,onBatch=()=>{},cancelled=()=>false,onStatus=()=>{}}={}){
  const mac=resolveMac(id);if(!mac)throw Error('Select a registered sensor.');
  const relayId=selectRelay(mac),owner=cloud.active;
  const check=()=>{if(!cloud.signedIn||cloud.active!==owner)throw Error('Sign in to the relay account.');};
  const requestState=()=>withRelayRequestTimeout(signal=>cloud.sensorExchangeState(relayId,{signal}));
  const matching=job=>job?.action==='control-diagnostic'&&job.sensorMac===mac.replace(/:/g,'').toUpperCase()&&(!allCurves||job.readNowId===readNowId);
  check();let {job}=await requestState(),session,jobId;
  check();
  if(matching(job)&&(job.state==='pending'||resume)){session=job.session;jobId=job.id;}
  else{
   if(resume&&!startIfMissing)return {count:0,notFound:true};
   if(cancelled())return {count:0,stopped:true};
   session=uniqueSession();
   const payload={count,curve:includeCurve,...(allCurves?{allCurves:true,readNowId,appVersion}:{})};
   onStatus('Starting relay diagnostic capture…');
   // If the POST response is lost, retry the same session ID (idempotent).
   let error;for(let attempt=0;attempt<3&&!jobId;attempt++){
    check();try{({jobId}=await withRelayRequestTimeout(signal=>cloud.sensorExchange(relayId,{sensorMac:mac,session,action:'control-diagnostic',payload},{signal})));}catch(e){error=e;if(![502,503,504,429].includes(e.status)&&e.code!=='API_UNAVAILABLE')throw e;}
   }
   if(!jobId)throw error??Error('Cloud did not return a diagnostic job ID.');
   job=null;
  }
  let n=0,failures=0,stopSent=false;
  for(;;){
   check();
   if(cancelled()&&!stopSent){
    await withRelayRequestTimeout(signal=>cloud.sensorExchange(relayId,{sensorMac:mac,session,action:'cancel-diagnostic'},{signal}));
    stopSent=true;
   }
   if(!job){
    try{({job}=await requestState());failures=0;}
    catch(e){check();if(++failures>=5||(![502,503,504,429].includes(e.status)&&e.code!=='API_UNAVAILABLE'))throw Error('Cloud connection interrupted. Reopen Diagnostics to recover the relay capture. '+e.message);onStatus('Cloud connection interrupted. Relay capture continues independently…');await sleep(1500);continue;}
   }
   check();
   if(job?.id!==jobId||!matching(job))throw Error('Diagnostic job was replaced. Previously received readings are retained.');
   const samples=job.result?.samples??[];
   for(;n<samples.length;n++){const b=decodeRelayCapture(samples[n].data);b.ts=samples[n].observedAt;b.relayObservedAt=b.ts;if(allCurves){b.cloudCaptureId=samples[n].captureId;b.cloudCurveCount=samples[n].curveCount;b.cloudCompleteCurves=samples[n].completeCurves;}await onBatch(b,n+1);}
   if(job.state==='done'){
    if(job.result?.code==='CANCELLED')return {count:n,stopped:true};
    if(!job.result?.ok)throw Error((job.result?.code??'CAPTURE_FAILED')+' · '+(job.result?.message??'Capture failed')+'. Partial data retained.');
    return {count:n,stopped:false,timedOut:false};
   }
   if(job.state==='expired')return {count:n,stopped:false,timedOut:true};
   onStatus(n?'Captured '+n+' of '+count+' readings. Relay is capturing the next reading…':(job.result?.message??'Waiting for relay-to-sensor connection…'),{phase:n||['READY','MEASURE','CURVE'].includes(job.result?.code)?'action':'connection'});
   job=null;await sleep(1000);
  }
 }
 return {
  // Prepare the signed file on the relay while the sensor is disconnected.
  // The relay independently verifies the exact length and SHA before upload.
  async prepareFirmware(id,artifact,{signal,onStatus=()=>{},onProgress=()=>{}}={}){
   const mac=resolveMac(id);if(!mac)throw Error('Select a registered sensor.');
   const m=artifact.relayManifest;if(!m||!artifact.url)throw Error('Relay firmware requires an approved catalog image.');
   const commands=relayCommands({cloud,relayId:selectRelay(mac),mac,report:onStatus,cancelled:()=>!!signal?.aborted});
   const abort=()=>{void commands.close({cancel:true});};signal?.addEventListener('abort',abort,{once:true});
   try{if(signal?.aborted)throw cancelError();
    await commands.command('control-download',{version:m.version,size:m.size,sha256:m.sha256,imageHash:m.imageHash,url:artifact.url},(pct,code)=>{if(code==='DOWNLOAD')onProgress(pct);});
    if(signal?.aborted)throw cancelError();
   }finally{signal?.removeEventListener('abort',abort);await commands.close();}
  },
  watchFirmwareTransfer:(id,options={})=>{const mac=resolveMac(id);if(!mac)throw Error('Select a registered sensor.');return watchRelayFirmwareTransfer({cloud,relayId:selectRelay(mac),mac,...options});},
  diagnosticCapture,
  capture:async(id,{count=10,includeCurve=false,allCurves=false,includeTelemetry=false,publish=false,readNowId=null,appVersion=null,onBatch=()=>{},cancelled=()=>false,onStatus=()=>{}}={})=>{
   if(allCurves&&count===20&&publish)return diagnosticCapture(id,{count,includeCurve:true,allCurves,readNowId,appVersion,onBatch,cancelled,onStatus});
   let observedAt,frameCurves;const completed=r=>{observedAt=r.observedAt;frameCurves=r.frameCurves;};
   const batch=data=>{
    const b=decodeRelayCapture(data);if(Number.isFinite(observedAt)&&observedAt>0){b.ts=observedAt;b.relayObservedAt=observedAt;}
    if(allCurves){
     b.curves=[];
     for(const c of Array.isArray(frameCurves)?frameCurves:[]){
      if(c.seq!==b.seq||!Number.isInteger(c.frame)||c.frame<0||c.frame>=b.frames.length||b.curves.some(x=>x.frame===c.frame))continue;
      try{b.curves.push(decodeRelayFrameCurve(c.data,b.seq,c.frame));}catch{/* keep valid frames only */}
     }
     b.curves.sort((a,c)=>a.frame-c.frame);
     const last=b.curves.find(c=>c.frame===b.frames.length-1);if(last)b.curve=last;
     if(b.curves.length<b.frames.length)b.curveError='Some frame curves unavailable. Update sensor and relay firmware for all six curves.';
    }
    return b;
   };
   // Each existing standalone job transfers six curves, then closes its BLE
   // connection. Streaming one complete batch at a time avoids oversized Cloud
   // job rows and preserves every completed batch even if later jobs fail.
   if((count===1||allCurves&&publish)&&combined(id)){
    let n=0,lastSeq=null;
    for(;n<count&&!cancelled();){
     observedAt=undefined;frameCurves=undefined;
     const data=await standalone(id,'control-sample',{curve:includeCurve,telemetry:includeTelemetry,publish,...(allCurves&&includeCurve&&publish&&supportsAllCurves(selectRelay(resolveMac(id)),id)?{allCurves:true}:{}),...(!includeCurve&&publish&&supportsFastRead(selectRelay(resolveMac(id)),id)?{fast:true}:{})},(m,t)=>onStatus(count>1?'Batch '+(n+1)+' of '+count+': '+m:m,t),cancelled,completed);
     if(cancelled())break;const b=batch(data);
     if(b.seq===lastSeq)throw Error('Relay returned a duplicate radar sequence. Completed batches retained.');
     lastSeq=b.seq;await onBatch(b,++n);
    }
    return {count:n,stopped:cancelled(),timedOut:false};
   }
   return session(id,async(io)=>{let n=0;for(;n<count&&!cancelled();n++){observedAt=undefined;const data=await io.command('control-capture',{curve:includeCurve,telemetry:includeTelemetry,publish},undefined,completed);if(cancelled())break;await onBatch(batch(data),n+1);}return {count:n,stopped:cancelled(),timedOut:false};},onStatus,cancelled);},
  readPowerSettings:(id,report)=>combined(id)?settings(id,'read-power',{},report).then(r=>r.settings):session(id,(_,power)=>power.readPower(),report),
  writePowerSettings:(id,p,report)=>combined(id)?settings(id,'write-power',savedPowerPayload(p),report).then(r=>{if(!r.settings||!samePower(powerForSensor(p,r.settings),r.settings))throw Error('Missing or unverified power settings');return r.settings;}):session(id,(_,power)=>power.writePower(p),report),
  readDetector:id=>combined(id)?settings(id,'read-detector').then(r=>{if(!r.radar)throw Error('Missing detector settings');return r.radar;}):session(id,io=>io.readCfg()),
  applyDetector:(id,s,report)=>combined(id)?settings(id,'apply-detector',{detector:hex(configBytes(s))}).then(r=>{if(!r.radar||r.radar.activeConfig!==s.toLowerCase()||r.radar.state!==0)throw Error('Detector settings were not verified');report?.(r.radar);return r.radar;}):session(id,(_,power)=>power.applyDetector(s,report)),
  applyTankRange:(id,mm,report)=>combined(id)?settings(id,'apply-range',{emptyMm:mm},report).then(r=>{if(!r.radar||r.radar.state!==0)throw Error('Detector range not verified');return r.radar;}):session(id,(_,power)=>power.applyTankRange(mm,report),report),
  restoreSensor:(id,mac,p,mm,report=()=>{},config)=>combined(id)?settings(id,'restore',{...savedPowerPayload(p),...(config?{detector:hex(configBytes(config))}:{}),...(mm?{emptyMm:mm}:{})},report).then(r=>{if(p&&r.settings&&!samePower(powerForSensor(p,r.settings),r.settings))throw Error('Power settings not verified');if((mm||config)&&(!r.radar||r.radar.state!==0))throw Error('Radar calibration not verified');return {settings:r.settings,radar:r.radar,authorized:true};}):session(id,async(io,power)=>{
   const current=await power.readPower();let settings=null,radar=null;if(p&&current){if(!current.expanded&&!legacyPower(powerForSensor(p,current)))throw Error('Saved power settings require newer sensor firmware.');settings=await power.writePower(p,current);}
   if(config||mm){const before=await io.readCfg();radar=await power.applyDetector(mm?tankRangeConfig(config??before.activeConfig,mm):config,()=>report('Restoring radar range…'));}
   return {settings,radar,authorized:true};
  },report),
  geometry:(id,floor)=>combined(id)?settings(id,'geometry',floor!==undefined?{floorMm:floor}:{}).then(r=>{if(!r.geometry)throw Error('Missing tank geometry');return r.geometry;}):session(id,async io=>{if(floor!==undefined)await io.write(GATT.floor,u32(floor));return {floorMm:(await io.read(GATT.floor)).getUint32(0,true),diameterMm:(await io.read(GATT.diameter)).getUint32(0,true)};}),
  firmwareSession:(id,fn,{onStatus=()=>{}}={})=>session(id,async(io,power)=>{const smp=new RelaySmp(io);try{return await fn(smp,async()=>decodeSnapshot(await io.read(GATT.snapshot)),io.requestMeasurement,power);}finally{smp.closed=true;}},onStatus)
 };
}
