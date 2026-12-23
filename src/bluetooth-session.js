// One foreground BLE operation at a time. Cancellation releases the caller now;
// the transport lease remains held until the old OS request and cleanup settle.
let active=null;
let present=()=>()=>{};
let onIdle=()=>{};
export const bluetoothBusy=()=>!!active;
export const bluetoothScope=()=>active;
export function configureBluetoothSessions(show,idle){present=show;onIdle=idle;}
export function abortError(){return Object.assign(Error('Bluetooth operation cancelled.'),{name:'AbortError'});}
export async function bluetoothAction(title,device,task,{expectedSeconds=null}={}){
 if(active)throw Error('Bluetooth is finishing a previous operation. Try again shortly.');
 const controller=new AbortController(),signal=controller.signal;
 const scope={signal,title,device,expectedSeconds,startedAt:Date.now(),connected:false,check(){if(signal.aborted)throw abortError();},
  report(message,timing){if(!signal.aborted)scope.update?.(scope.connected&&!message.startsWith('Connected')?'Connected. '+message:message,timing);},
  waiting(ms){scope.connected=false;scope.report('Waiting for '+device+' to connect…',{phase:'connection',deadline:Date.now()+ms});},
  ready(){scope.check();scope.connected=true;scope.report('Connected. Performing '+title.toLowerCase()+'…',{phase:'action',startedAt:Date.now()});},
  guard(fn){return async(...args)=>{scope.check();const result=await fn(...args);scope.check();return result;};},
  onCancel(fn){const callback=()=>{try{Promise.resolve(fn()).catch(()=>{});}catch{}};signal.addEventListener('abort',callback,{once:true});if(signal.aborted)callback();return ()=>signal.removeEventListener('abort',callback);}
 };
 active=scope;
 let dismiss=()=>{},rejectCancel;
 const cancelled=new Promise((_,reject)=>{rejectCancel=reject;});
 const cancel=()=>{if(signal.aborted)return;controller.abort();dismiss();rejectCancel(abortError());};
 try{dismiss=present(scope,cancel);scope.waiting(device==='relay'?20000:180000);}
 catch(e){active=null;throw e;}
 const operation=Promise.resolve().then(()=>{scope.check();return task(scope);});
 // Never release the lease on the raced cancellation path; no stale request can
 // disconnect a subsequent session or publish results to its caller.
 const drained=operation.finally(()=>{if(active===scope){active=null;dismiss();onIdle?.();}});
 return Promise.race([drained,cancelled]);
}
