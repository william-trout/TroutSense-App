import {authenticateRelay} from './relay-secure.js';
export const RELAY_GATT={service:'0ad1b400-ae9d-43c1-9db4-35b7f4b98800',control:'0ad1b400-ae9d-43c1-9db4-35b7f4b98801',status:'0ad1b400-ae9d-43c1-9db4-35b7f4b98802',data:'0ad1b400-ae9d-43c1-9db4-35b7f4b98803'};
const encoder=new TextEncoder(),decoder=new TextDecoder();
export function wifiCommand(ssid,password){
 const s=encoder.encode(ssid),p=encoder.encode(password);
 if(!s.length||s.length>32||s.includes(0))throw Error('Wi-Fi network name must be 1–32 bytes.');
 if(p.length&&(p.length<8||p.length>63||p.includes(0)))throw Error('Wi-Fi password must be 8–63 bytes.');
 const hex=b=>Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');
 return 'WIFI '+hex(s)+' '+(p.length?hex(p):'-')+'\n';
}
export function decodeNetworks(rows){
 return rows.split('\n').filter(Boolean).map(row=>{
  const [hex,strength,channel,security]=row.split(',');
  if(!/^(?:[a-f0-9]{2}){1,32}$/i.test(hex)||!Number.isInteger(+strength)||+strength>0||+strength< -127||!Number.isInteger(+channel)||+channel<1||+channel>14||!Number.isInteger(+security))throw Error('Invalid relay network scan result.');
  return {ssid:decoder.decode(Uint8Array.from(hex.match(/../g),v=>parseInt(v,16))),rssi:+strength,channel:+channel,security:+security};
 }).sort((a,b)=>b.rssi-a.rssi);
}
export async function writeChunks(io,text){
 const bytes=encoder.encode(text);
 for(let i=0;i<bytes.length;i+=20)await io.write(bytes.slice(i,i+20));
}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export async function readNetworkScan(io,onStatus=()=>{}){
 await writeChunks(io,'SCAN\n');let started=false;
 const deadline=Date.now()+35000;
 while(Date.now()<deadline){
  const state=await io.status();
  if(state==='SCAN'){started=true;onStatus('Scanning nearby Wi-Fi networks…');}
  if(started&&state==='SCANFAIL')throw Error('Wi-Fi scan failed. Try again.');
  if(started&&/^S:\d+$/.test(state)){
   const n=Number(state.slice(2));if(n>320)throw Error('Relay scan result too large.');
   let rows='';for(let p=0;p<n;p++){await writeChunks(io,'P:'+p);rows+=await io.data();}
   return decodeNetworks(rows);
  }
  await pause(250);
 }
 throw Error('Wi-Fi scan timed out. Reopen the Relay Setup and retry.');
}
// One transaction ID ties acknowledgement and final outcome to this exact
// credential submission, never to an old successful Wi-Fi connection.
export function wifiTrialCommand(token,ssid,password){
 if(!/^[0-9a-f]{8}$/.test(token))throw Error('Invalid relay setup transaction.');
 return 'TRY '+token+' '+wifiCommand(ssid,password);
}
function makeToken(){return Array.from(crypto.getRandomValues(new Uint8Array(4)),b=>b.toString(16).padStart(2,'0')).join('');}
function validIp(ip){return /^\d{1,3}(\.\d{1,3}){3}$/.test(ip)&&ip.split('.').every(v=>Number(v)<=255)&&ip!=='0.0.0.0';}
export async function connectRelayWifi(openSession,id,code,ssid,password,onStatus=()=>{},options={}){
 const token=options.token??makeToken(),sleep=options.sleep??pause,now=options.now??Date.now,authenticate=options.authenticate??authenticateRelay;
 const check=()=>{if(options.cancelled?.())throw Object.assign(Error('Bluetooth operation cancelled.'),{name:'AbortError'});};
 check();const command=wifiTrialCommand(token,ssid,password).trimEnd();
 onStatus('Authenticating relay ownership code…');
 await openSession(async io=>{
  const session=await authenticate(io,id,code);
  await session.send(command);
  const deadline=now()+1500;
  while(now()<deadline){
   let state;try{state=await io.status();}catch{return;}
   if(state==='ACCEPTED')return;
   if(state==='AUTHFAIL')throw Error('Relay rejected the secure Wi-Fi request.');
   await sleep(100);
  }
 });
 check();onStatus('Credentials sent. Relay restarting with Bluetooth off; waiting for Wi-Fi…');
 const deadline=now()+175000;await sleep(3500);
 while(now()<deadline){
  check();let result;
  try{
   result=await openSession(async io=>{
    const session=await authenticate(io,id,code);
    const [state,ip]=String(await session.result()).split('|');
    if(state==='F:'+token)return {failed:true};
    if(state==='E:'+token)return {saveFailed:true};
    if(state==='C:'+token&&validIp(ip))return {ip};
    return null;
   },true);
  }catch(e){check();if(e.name==='AbortError')throw e;/* Expected while relay Bluetooth is off. */}
  if(result?.failed)throw Error('Relay could not connect after four Wi-Fi attempts. Check network and password, then retry.');
  if(result?.saveFailed)throw Error('Wi-Fi connected, but the relay could not save the settings. Please retry.');
  if(result?.ip)return result;
  onStatus('Waiting for the relay to return after its Wi-Fi-only connection attempt…');await sleep(2500);
 }
 throw Error('Authenticated relay setup result was not received. Verify relay firmware 0.1.8 or later, then retry nearby.');
}

// Authenticate again before claiming a previously Wi-Fi-verified relay.
export async function verifyRelayWifi(io,id,code,authenticate=authenticateRelay){
 const session=await authenticate(io,id,code);
 const [state,reported]=String(await session.result()).split('|');
 const ip=/^C:[0-9a-f]{8}$/i.test(state)&&validIp(reported)?reported:state.startsWith('C:')&&validIp(state.slice(2))?state.slice(2):'';
 if(!validIp(ip))throw Error('Relay Wi-Fi is not currently verified. Choose Change Wi-Fi and reconnect before provisioning.');
 return {ip};
}

async function waitAck(io,ok,fail,options={}){
 const now=options.now??Date.now,sleep=options.sleep??pause,deadline=now()+6000;
 while(now()<deadline){const status=await io.status();if(status===ok)return;if(status===fail||status==='AUTHFAIL')throw Error('Relay rejected the authenticated request. Verify firmware 0.1.9 or later.');await sleep(150);}
 throw Error('Relay did not acknowledge the request. Retry nearby.');
}
export async function installRelayCredential(io,id,code,origin,token,options={}){
 if(!/^https:\/\/[a-zA-Z0-9.-]{4,112}$/.test(origin)||(typeof token!=='function'&&!/^[a-f0-9]{64}$/.test(token)))throw Error('Invalid relay Cloud configuration.');
 const session=await (options.authenticate??authenticateRelay)(io,id,code);
 // Do not rotate the Cloud credential until local ownership has been proven.
 const credential=typeof token==='function'?await token():token;
 if(!/^[a-f0-9]{64}$/.test(credential))throw Error('Invalid relay Cloud credential.');
 await session.send('CLOUD '+credential+' '+origin);
 await waitAck(io,'CLOUDOK','CLOUDFAIL',options);
}
export async function readRelayDiagnostics(io,id,code,authenticate=authenticateRelay){
 const session=await authenticate(io,id,code);
 return decodeRelayDiagnostics(await session.diagnostic());
}
function decodeRelayDiagnostics(value){
 const parts=String(value).split(',');
 if(parts.length!==9||!/^\d+\.\d+\.\d+$/.test(parts[0])||parts.slice(1).some(v=>! /^-?\d+$/.test(v)))throw Error('Invalid relay diagnostic response.');
 const [firmwareVersion,wifi,rssi,uptime,queued,http,heap,credential,dropped]=parts;
 return {firmwareVersion,wifiConnected:wifi==='1',wifiRssi:Number(rssi),uptimeSeconds:Number(uptime),queuedReadings:Number(queued),lastHttpStatus:Number(http),freeHeap:Number(heap),cloudConfigured:credential==='1',droppedReadings:Number(dropped)};
}
// Public health is paged like the secure responses, but never authenticates.
export async function readPublicRelayDiagnostics(io,{token=makeToken(),sleep=pause,now=Date.now}={}){
 if(!/^[0-9a-f]{8}$/.test(token))throw Error('Invalid health request.');
 await writeChunks(io,'HEALTH:'+token+'\n');
 const prefix='D:'+token+':',deadline=now()+6000;
 while(now()<deadline){
  const state=await io.status();
  if(state.startsWith(prefix)){
   const pages=Number(state.slice(prefix.length));
   if(!Number.isInteger(pages)||pages<1||pages>8)throw Error('Invalid relay health response.');
   let value='';for(let p=0;p<pages;p++){await writeChunks(io,'P:'+p);value+=await io.data();}
   return decodeRelayDiagnostics(value);
  }
  if(state==='AUTHFAIL'||state==='NO_CODE')throw Error('This relay may need firmware 0.1.13. Use Protected Actions to read authenticated diagnostics, or update the relay.');
  await sleep(150);
 }
 throw Error('No public relay health response. Retry nearby or update the relay to 0.1.13.');
}
export async function restartPhysicalRelay(io,id,code){
 const session=await authenticateRelay(io,id,code);await session.send('RESTART');await waitAck(io,'RESTARTOK','RESTARTFAIL');
}
