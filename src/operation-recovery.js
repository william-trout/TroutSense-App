// Persist presentation and an opaque exact-job locator, never the command payload,
// Wi-Fi password, ownership code, or a Bluetooth handle. Cold reloads observe
// an already-issued relay job; they never replay a GATT write or factory reset.
export const BT_OPERATION_KEY='troutsense.bluetooth-operation.v1';
export function recoverableOperation(record,now=Date.now()){
 return !!record&&typeof record.title==='string'&&record.title.length<=150&&
  Number.isFinite(record.startedAt)&&now>=record.startedAt&&now-record.startedAt<=45*60000&&
  !!record.snapshot&&Number.isFinite(record.snapshot.expected)&&record.snapshot.expected>0&&
  Number.isFinite(record.snapshot.value)&&Array.isArray(record.snapshot.boundaries);
}
export function safeFailureMessage(message){
 if(typeof message!=='string')return null;
 if(/password|credential|ownership code|token|secret|api key/i.test(message))return 'Authentication or configuration failed. Verify account and device settings before retrying.';
 return message.replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/gi,'[redacted]').replace(/https?:\/\/\S+/gi,'[address]').slice(0,300);
}
export function recordOperation(scope,owner,model=scope.progress){
 const job=scope.relayJob;
 const relayJob=job&&typeof job.jobId==='string'?{relayId:job.relayId,mac:job.mac,jobId:job.jobId,
  session:typeof job.session==='string'?job.session:null,action:job.action,standalone:job.standalone===true}:null;
 return {title:scope.title,operation:scope.operation,device:scope.device,throughRelay:scope.throughRelay,
  startedAt:scope.startedAt,owner:owner??null,cancelLocked:scope.cancelLocked===true,failed:scope.failed===true,error:scope.failed?safeFailureMessage(scope.failureMessage):null,
  snapshot:model.snapshot(),relayJob};
}
const normalizeMac=mac=>String(mac??'').replaceAll(':','').toUpperCase();
export function matchesRecoveredJob(locator,job){
 return !!locator&&!!job&&job.id===locator.jobId&&job.action===locator.action&&
  normalizeMac(job.sensorMac)===normalizeMac(locator.mac)&&(!locator.session||job.session===locator.session);
}
export function canCancelRecoveredJob(record,job){
 return !record.cancelLocked&&!!record.relayJob?.session&&matchesRecoveredJob(record.relayJob,job)&&job.state==='pending';
}
export function recoveredProgress(record,job,now=Date.now()){
 const saved=record.snapshot,p={...saved,elapsed:Math.max(saved.elapsed??0,Math.floor((now-record.startedAt)/1000)),measured:false};
 if(record.failed)return {...p,phaseLabel:'Failed',terminal:true};
 if(!matchesRecoveredJob(record.relayJob,job))return {...p,phaseLabel:'Interrupted',terminal:true};
 if(job.state==='done'){
  const wholeOperation=record.relayJob.standalone&&job.result?.ok;
  return {...p,phaseLabel:wholeOperation?'Complete':job.result?.ok?'Relay step complete':'Failed',terminal:true,value:wholeOperation?100:Math.min(p.value,99)};
 }
 if(job.state==='expired')return {...p,phaseLabel:'Expired',terminal:true,value:Math.min(p.value,99)};
 const code=job.result?.code;
 const action=['CONNECTED','DISCOVER','AUTHORIZING','READY','READ','WRITE','MEASURE','CURVE','UPLOAD','DOWNLOAD','VERIFY'].includes(code);
 const phase=action?Math.max(saved.phase??0,1):saved.phase??0;
 const base=phase===2?p.boundaries[1]:phase===1?p.boundaries[0]:0;
 return {...p,phase,value:Math.min(99,Math.max(base,p.value)),phaseLabel:phase===2?'Finishing':action?'Performing action':'Connecting',terminal:false};
}
