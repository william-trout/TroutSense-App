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
export async function connectRelayWifi(io,ssid,password,onStatus=()=>{}){
 await writeChunks(io,wifiCommand(ssid,password));let started=false;
 const deadline=Date.now()+130000;
 while(Date.now()<deadline){
  const state=await io.status();
  if(/^W:\d+$/.test(state)){started=true;onStatus('Connecting Wi-Fi · attempt '+state.slice(2)+' of 4…');}
  if(started&&state==='FAIL')throw Error('Relay could not connect to Wi-Fi after four attempts.');
  if(started&&/^C:\d+\.\d+\.\d+\.\d+$/.test(state))return {ip:state.slice(2)};
  await pause(500);
 }
 throw Error('Relay Wi-Fi connection timed out.');
}
