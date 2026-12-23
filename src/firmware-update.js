import {hex,imageState} from './smp.js';
export const firmwareWait=ms=>new Promise(r=>setTimeout(r,ms));
export const SENSOR_CONNECT_WINDOW_MS=180000;
export const SENSOR_RADAR_VERIFY_MS=630000;
// Cover up to two 80-second power cycles with bounded retries. On Android, wait for the connectable advertisement before starting GATT.
// Never retry the operation body (particularly firmware upload) automatically.
export async function connectSensorWindow(connect,cleanup,{timeout=SENSOR_CONNECT_WINDOW_MS,now=Date.now,wait=firmwareWait,status=()=>{},awaitWindow=null,cancelled=()=>false}={}){
 const deadline=now()+timeout;let lastError='';
 const check=()=>{if(cancelled())throw Object.assign(Error('Bluetooth operation cancelled.'),{name:'AbortError'});};
 const connectOnce=async ms=>{check();const result=await connect(ms);check();return result;};
 do{
  check();
  const remaining=deadline-now();
  status('Waiting for sensor Bluetooth configuration window (up to '+Math.ceil(remaining/1000)+' s)…',{phase:'connection',deadline});
  try{
   if(awaitWindow){
    if(remaining<=12000)break;
    try{await awaitWindow(Math.min(90000,remaining-12000));}
    catch(e){
     check();
     // Scanner throttling/registration errors permit a bounded direct fallback.
     // A real scan timeout is not a signal to connect blindly.
     if(!/scan failed|scan could not start|scanner unavailable|scan unavailable/i.test(e.message??'')||/permission/i.test(e.message??''))throw e;
     status('Bluetooth window scan unavailable. Trying direct connection…',{phase:'connection',deadline});
     return await connectOnce(Math.min(30000,Math.max(1000,deadline-now())));
    }
    check();
    status('Sensor connection window detected. Connecting now…',{phase:'connection',deadline});
    return await connectOnce(Math.min(15000,Math.max(1000,deadline-now())));
   }
   return await connectOnce(Math.min(30000,remaining));
  }
  catch(e){
   lastError=e.message??String(e);await cleanup();
   check();
   if(/permission|not authorized|bluetooth is disabled|bluetooth is off/i.test(lastError))throw e;
   if(now()>=deadline)break;
   await wait(Math.min(250,deadline-now()));
  }
 }while(now()<deadline);
 throw Error('Sensor connection timed out waiting for a configuration window'+(lastError?' ('+lastError+')':'')+'. Keep it powered and nearby.');
}

// A reset can drop GATT before the SMP response reaches the phone. Only a new
// connection and verified active hash prove activation; never infer it from the reply.
export async function requestFirmwareRestart(s,{status=()=>{},wait=firmwareWait}={}){
 status('Requesting sensor restart over Bluetooth…');
 try{await s.reset();await wait(1500);return '';}
 catch(e){return e.message??String(e);}
}

// The sensor opens connectable advertising windows after a 60-second quiet period and
// MCUboot may spend additional time swapping the slots. Allow either delay.
export async function reconnectFirmware(session,inspect,{status=()=>{},wait=firmwareWait,attempts=4}={}){
 status('Restarting sensor; waiting for Bluetooth…');await wait(8000);
 let last=null,lastError='';
 for(let i=1;i<=attempts;i++){
  status('Reconnecting after restart ('+i+'/'+attempts+')…');
  try{last=await session(inspect);lastError='';if(last.done)return {...last,error:''};}
  catch(e){if(e.name==='AbortError')throw e;lastError=e.message??String(e);}
  if(i<attempts)await wait(6000);
 }
 return {...last,error:lastError,done:false};
}

// Valid fresh batches, not cached advertisements or repeated reads of one batch,
// are required before marking a test image permanent.
export async function verifyRadar(read,{status=()=>{},wait=firmwareWait,now=()=>Date.now(),duration=SENSOR_RADAR_VERIFY_MS,requestMeasurement}={}){
 const start=now(),deadline=start+duration,seen=new Set();let last=null,reportedAt=start,supported,baseline=null,requestedAt=0,tries=0;
 status('New firmware active. Checking two fresh radar readings (0/2)…');
 while(now()<deadline){
  let snapshot;
  try{snapshot=await read();}
  catch(e){if(!/not ready or inconsistent/i.test(e.message??''))throw e;}
  if(supported===undefined){
   supported=requestMeasurement?await requestMeasurement():false;
   if(supported){baseline=snapshot?.seq??null;requestedAt=now();tries=1;status('Requesting fresh radar readings (0/2)…');await wait(1000);continue;}
   status('Older firmware: checking two scheduled radar readings (0/2). This may take up to 10 minutes…');
  }
  if(snapshot?.frames?.length&&Number.isInteger(snapshot.seq)&&snapshot.seq>0&&Number.isFinite(snapshot.filteredMm)&&snapshot.filteredMm>=0&&snapshot.seq!==baseline&&!seen.has(snapshot.seq)){
   seen.add(snapshot.seq);last=snapshot.filteredMm;reportedAt=now();
   status('Checking fresh radar readings ('+seen.size+'/2): '+(last/25.4).toFixed(2)+' in. '+(seen.size<2?(supported?'Requesting next measurement…':'Waiting for the next scheduled measurement.'):''));
   if(seen.size>=2)return {ok:true,lastMm:last};
   if(supported){baseline=snapshot.seq;await requestMeasurement();requestedAt=now();tries=1;}
  }else if(supported&&now()-requestedAt>=15000&&tries<4){
   await requestMeasurement();requestedAt=now();tries++;
  }
  if(supported&&tries>=4&&now()-requestedAt>=15000){status('On-demand radar verification timed out. No firmware confirmation sent.');return {ok:false,lastMm:last};}
  if(now()-reportedAt>=15000){reportedAt=now();const elapsed=Math.floor((reportedAt-start)/1000);status('Final verification: '+seen.size+'/2 radar readings. '+(supported?'Waiting for requested measurement.':'Waiting for scheduled measurement. ')+'Please keep this screen open. Verification elapsed '+Math.floor(elapsed/60)+':'+String(elapsed%60).padStart(2,'0')+'.');}
  await wait(1000);
 }
 return {ok:false,lastMm:last};
}
export async function verifyAndConfirmFirmware(s,read,state,expectedHash,options={}){
 const a=state.active;
 if(hex(a.hash)!==expectedHash||!a.bootable)throw Error('Expected bootable firmware is not active. No confirmation sent.');
 if(a.confirmed)return {confirmed:true,state,reading:null};
 const reading=await verifyRadar(read,options);
 if(!reading.ok)return {confirmed:false,state,reading};
 options.status?.('Radar readings verified. Confirming the firmware…');
 await s.confirm(a.hash);
 const after=imageState(await s.state());
 if(hex(after.active.hash)!==expectedHash||!after.active.confirmed)throw Error('Firmware confirmation could not be verified.');
 return {confirmed:true,state:after,reading};
}

// Keep the live GATT lease only while the user actively decides. A lost link
// cannot silently trigger a second connection or start writing firmware.
export function firmwareDecision({signal,connected=()=>true,onReady,timeout=90000,poll=250}={}){
 return new Promise((resolve,reject)=>{
  let timer,watch,done=false;
  const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);clearInterval(watch);signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};
  const abort=()=>finish(Object.assign(Error('Bluetooth operation cancelled.'),{name:'AbortError'}));
  const check=()=>{if(signal?.aborted){abort();return false;}if(!connected()){finish(Error('Bluetooth disconnected while waiting for your choice.'));return false;}return !done;};
  if(!check())return;
  signal?.addEventListener('abort',abort,{once:true});
  timer=setTimeout(()=>finish(Error('Update decision timed out. Sensor disconnected to conserve battery.')),timeout);
  watch=setInterval(check,poll);
  try{onReady?.(install=>{if(check())finish(null,install===true);});}catch(error){finish(error);}
 });
}
