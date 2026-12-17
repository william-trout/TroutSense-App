import {hex,imageState} from './smp.js';
export const firmwareWait=ms=>new Promise(r=>setTimeout(r,ms));

// A reset can drop GATT before the SMP response reaches the phone. Only a new
// connection and verified active hash prove activation; never infer it from the reply.
export async function requestFirmwareRestart(s,{status=()=>{},wait=firmwareWait}={}){
 status('Requesting sensor restart over Bluetooth…');
 try{await s.reset();await wait(1500);return '';}
 catch(e){return e.message??String(e);}
}

// The sensor opens connectable advertising windows every five seconds and
// MCUboot may spend additional time swapping the slots. Allow either delay.
export async function reconnectFirmware(session,inspect,{status=()=>{},wait=firmwareWait,attempts=4}={}){
 status('Restarting sensor; waiting for Bluetooth…');await wait(8000);
 let last=null,lastError='';
 for(let i=1;i<=attempts;i++){
  status('Reconnecting after restart ('+i+'/'+attempts+')…');
  try{last=await session(inspect);lastError='';if(last.done)return {...last,error:''};}
  catch(e){lastError=e.message??String(e);}
  if(i<attempts)await wait(6000);
 }
 return {...last,error:lastError,done:false};
}

// Valid fresh batches, not cached advertisements or repeated reads of one batch,
// are required before marking a test image permanent.
export async function verifyRadar(read,{status=()=>{},wait=firmwareWait,now=()=>Date.now(),duration=35000}={}){
 const deadline=now()+duration,seen=new Set();let last=null;
 status('New firmware active. Checking fresh radar readings (0/2)…');
 while(now()<deadline){
  let snapshot;
  try{snapshot=await read();}
  catch(e){if(!/not ready or inconsistent/i.test(e.message??''))throw e;}
  if(snapshot?.frames?.length&&Number.isInteger(snapshot.seq)&&snapshot.seq>0&&Number.isFinite(snapshot.filteredMm)&&snapshot.filteredMm>=0&&!seen.has(snapshot.seq)){
   seen.add(snapshot.seq);last=snapshot.filteredMm;
   status('Checking fresh radar readings ('+seen.size+'/2): '+(last/25.4).toFixed(2)+' in');
   if(seen.size>=2)return {ok:true,lastMm:last};
  }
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
