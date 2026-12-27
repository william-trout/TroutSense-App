// A relay claim uses HTTP job polling, not the phone's Bluetooth radio.
// Bound each browser request separately from the relay's connection window.
// Cleanup is a best-effort enqueue, never another full connection wait.
export async function withRelayRequestTimeout(fn,ms=8000) {
 const controller=new AbortController();
 let timer;
 try {
  return await Promise.race([
   Promise.resolve().then(()=>fn(controller.signal)),
   new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Object.assign(Error('Cloud request timed out. Check the phone’s internet connection.'),{code:'API_UNAVAILABLE',status:503}));},ms);})
  ]);
 } finally {clearTimeout(timer);}
}
const transient=e=>e?.status===503||e?.status===502||e?.status===504||e?.status===429||e?.code==='API_UNAVAILABLE';
export function relaySessionCommands({cloud,relayId,mac,session,owner,cancelled=()=>false,report=()=>{},
 now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),request=withRelayRequestTimeout}) {
 const check=()=>{if(cancelled())throw new DOMException('Sensor connection cancelled.','AbortError');if(owner!==cloud.active)throw Error('Cloud account changed.');};
 const post=(action,chunks,signal)=>cloud.sensorExchange(relayId,{sensorMac:mac,session,action,chunks},{signal});
 async function command(action,chunks=[]) {
  check();
  const {jobId}=await request(signal=>post(action,chunks,signal),8000);
  if(typeof jobId!=='string'||!jobId)throw Error('Cloud did not return a sensor job ID.');
  const limit=action==='open'?115000:25000,end=now()+limit;
  let failures=0,recovering=false;
  while(now()<end) {
   check();
   let result;
   try { result=await request(signal=>cloud.sensorExchangeState(relayId,{signal}),Math.min(8000,Math.max(1,end-now()))); }
   catch(e) {
    check();
    if(!transient(e)||++failures>=3)throw e;
    recovering=true;report('Cloud connection interrupted. Retrying…');
    await sleep(1500);continue;
   }
   check();
   if(recovering){report(action==='open'?'Waiting for the sensor’s Bluetooth connection window…':'Sensor connected. Verifying ownership…');recovering=false;}
   failures=0;
   const {job}=result??{};
   if(job?.id===jobId&&job.state==='done'){
    if(!job.result?.ok)throw Error(job.result?.message??'Relay sensor connection failed.');
    return job.result.data;
   }
   if(job?.id===jobId&&job.state==='expired')break;
   await sleep(1500);
  }
  throw Error(action==='open'?'Relay did not connect to the sensor before timeout. Check relay health, keep the sensor powered and near the relay, then retry.':'Relay ownership exchange did not complete before timeout. Retry.');
 }
 async function close() {
  if(owner!==cloud.active)return;
  try { await request(signal=>post('close',[],signal),4000); }catch{/* Device session and job expire independently. */}
 }
 return {command,close};
}
