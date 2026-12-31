import {createOperationProgress,operationEstimate} from './operation-progress.js';
// One foreground BLE operation at a time. Cancellation releases the caller now;
// the transport lease remains held until the old OS request and cleanup settle.
let active=null;
let present=()=>()=>{};
let onIdle=()=>{};
export const bluetoothBusy=()=>!!active;
export const bluetoothScope=()=>active;
export function configureBluetoothSessions(show,idle){present=show;onIdle=idle;}
export function abortError(){return Object.assign(Error('Bluetooth operation cancelled.'),{name:'AbortError'});}
export async function bluetoothAction(title,device,task,{expectedSeconds=null,operation='',throughRelay=false,count=1,curve=false,allCurves=false,firmwareMode='check'}={}){
 if(active)throw Error('Bluetooth is finishing a previous operation. Try again shortly.');
 const controller=new AbortController(),signal=controller.signal;
 let cancelLocked=false;
 const startedAt=Date.now(),estimate=operationEstimate({operation,device,throughRelay,connectionSeconds:expectedSeconds,count,curve,allCurves,firmwareMode}),progress=createOperationProgress(estimate,{startedAt});
 const scope={signal,title,device,operation,throughRelay,progress,estimate,expectedSeconds,startedAt,connected:false,cancelLocked:false,relayJob:null,failed:false,
  trackRelayJob(job){scope.relayJob=job;scope.persistRecovery?.();},check(){if(signal.aborted)throw abortError();},
  report(message,timing){if(!signal.aborted&&typeof message==='string'){if(timing?.phase==='action'||timing?.phase==='measurement')progress.phase(1);scope.update?.(message,timing);}},
  waiting(ms){scope.connected=false;scope.report('Waiting for '+device+' to connect…',{phase:'connection',deadline:Date.now()+ms});},
  ready(){scope.check();scope.connected=true;progress.phase(1);scope.report('Connected. Performing '+title.toLowerCase()+'…',{phase:'action',startedAt:Date.now()});},
  finishing(){if(signal.aborted||!scope.connected)return;progress.phase(2);scope.report('Finishing up…',{phase:'post'});},
  lockCancel(){scope.check();cancelLocked=true;scope.cancelLocked=true;scope.setCancelEnabled?.(false);scope.persistRecovery?.();},
  guard(fn){return async(...args)=>{scope.check();const result=await fn(...args);scope.check();return result;};},
  onCancel(fn){const callback=()=>{try{Promise.resolve(fn()).catch(()=>{});}catch{}};signal.addEventListener('abort',callback,{once:true});if(signal.aborted)callback();return ()=>signal.removeEventListener('abort',callback);}
 };
 active=scope;
 let dismiss=()=>{},rejectCancel;
 const cancelled=new Promise((_,reject)=>{rejectCancel=reject;});
 const cancel=()=>{if(signal.aborted||cancelLocked)return;controller.abort();dismiss();rejectCancel(abortError());};
 try{dismiss=present(scope,cancel);scope.waiting(device==='relay'?20000:180000);}
 catch(e){active=null;throw e;}
 const taskPromise=Promise.resolve().then(()=>{scope.check();return task(scope);}).then(result=>{scope.check();progress.complete();scope.update?.('Complete',{phase:'complete'});return result;}).catch(error=>{if(!signal.aborted){scope.failed=true;scope.failureMessage=error?.message??String(error);progress.stop('Failed');scope.update?.(error?.message??String(error),{phase:'failed'});}throw error;});
 // Never release the lease on the raced cancellation path; no stale request can
 // disconnect a subsequent session or publish results to its caller.
 const drained=taskPromise.finally(()=>{if(active===scope){active=null;dismiss();onIdle?.();}});
 return Promise.race([drained,cancelled]);
}

