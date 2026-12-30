// Browser-side interoperable cryptographic handoff for the relay setup portal.
// The PWA stays on HTTPS; the phone navigates manually to the protected local
// HTTP portal. No mixed-content fetch or Web Bluetooth is required.
import {ownershipCode,toHex,fromHex} from './relay-secure.js';
const enc=new TextEncoder();
const SALT='TroutSense relay hotspot v1';
const WIFI='TroutSense hotspot WiFi v1';
const TICKET='TroutSense hotspot ticket v1|';
const BUNDLE='TroutSense hotspot bundle v1';
const ORIGINS=new Set(['https://tank-monitor.trout-william-p.workers.dev','https://live-cloud.troutfin.com']);
async function mac(key,message){
 const k=await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(message)));
}
export async function deriveHotspotKey(code){
 const key=await crypto.subtle.importKey('raw',enc.encode(ownershipCode(code)),'PBKDF2',false,['deriveBits']);
 return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(SALT),iterations:120000,hash:'SHA-256'},key,256));
}
export async function hotspotPassword(code){
 const key=await deriveHotspotKey(code);
 try{return toHex((await mac(key,WIFI)).slice(0,10));}finally{key.fill(0);}
}
export function parseHotspotTicket(value){
 const m=String(value??'').trim().match(/^TS1\.([A-F0-9]{12})\.([a-f0-9]{32})\.([a-f0-9]{64})$/);
 if(!m||/^02/.test(m[1]))throw Error('Paste the complete setup challenge from the physical relay hotspot.');
 return {id:m[1],nonce:m[2],proof:m[3]};
}
export async function verifyHotspotTicket(ticket,code){
 const {id,nonce,proof}=parseHotspotTicket(ticket),key=await deriveHotspotKey(code);
 try{
  const signature=await mac(key,TICKET+id+'|'+nonce),expected=fromHex(proof);
  let difference=0;for(let i=0;i<signature.length;i++)difference|=signature[i]^expected[i];
  if(difference)throw Error('The ownership code does not match this relay setup challenge.');
  return {id,nonce};
 }finally{key.fill(0);}
}
export async function buildHotspotPackage(ticket,code,origin,token,iv=crypto.getRandomValues(new Uint8Array(12))){
 if(!ORIGINS.has(origin)||!/^[a-f0-9]{64}$/.test(token)||iv.length!==12)throw Error('Invalid relay-only Cloud credential.');
 return encryptedRelayPackage(ticket,code,'CLOUD '+token+' '+origin,iv);
}
export async function buildLocalSensorPackage(ticket,code,credential,iv=crypto.getRandomValues(new Uint8Array(12))){
 const {sensorMac,privateKey,certificate}=credential??{};
 if(!/^[0-9A-F]{12}$/.test(sensorMac)||!/^[a-f0-9]{64}$/.test(privateKey)||!/^[a-f0-9]{128}$/i.test(certificate)||iv.length!==12)throw Error('Invalid local sensor credential.');
 return encryptedRelayPackage(ticket,code,'KEY '+sensorMac+' '+privateKey+' '+certificate.toLowerCase(),iv);
}
async function encryptedRelayPackage(ticket,code,clear,iv){
 const {id,nonce}=await verifyHotspotTicket(ticket,code);
 const key=await deriveHotspotKey(code);
 let encryptionKey;
 try{
  encryptionKey=await mac(key,BUNDLE);
  const aes=await crypto.subtle.importKey('raw',encryptionKey,'AES-GCM',false,['encrypt']);
  const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id+'|'+nonce),tagLength:128},aes,enc.encode(clear)));
  return ['TSB1',nonce,toHex(iv),toHex(sealed.slice(-16)),toHex(sealed.slice(0,-16))].join('.');
 }finally{key.fill(0);encryptionKey?.fill(0);}
}

// Backup transport is encrypted to the relay ownership code, not its
// short-lived portal nonce. It is never placed in a URL or sent to Cloud.
export async function openSensorBackup(value,code){
 const m=String(value??'').trim().match(/^TSR1\.([A-F0-9]{12})\.([a-f0-9]{24})\.([a-f0-9]{32})\.([a-f0-9]{2,1024})$/);
 if(!m||m[4].length%2)throw Error('Paste the complete encrypted sensor ownership backup.');
 const [,id,iv,tag,cipher]=m,key=await deriveHotspotKey(code);let encryptionKey;
 try{
  encryptionKey=await mac(key,'TroutSense sensor backup v1');
  const aes=await crypto.subtle.importKey('raw',encryptionKey,'AES-GCM',false,['decrypt']);
  const ct=fromHex(cipher),sealed=new Uint8Array(ct.length+16);sealed.set(ct);sealed.set(fromHex(tag),ct.length);
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromHex(iv),additionalData:enc.encode(id+'|sensor-backup'),tagLength:128},aes,sealed);
  return {relayId:id,backup:new TextDecoder('utf-8',{fatal:true}).decode(clear)};
 }catch{throw Error('The relay ownership code does not match the backup, or it was damaged.');}
 finally{key.fill(0);encryptionKey?.fill(0);}
}
export function factoryRelayId(value){
 const id=String(value??'').trim().replace(/^TroutSense-Setup-/i,'').replaceAll(':','').replaceAll('-','').toUpperCase();
 if(!/^[A-F0-9]{12}$/.test(id)||/^02/.test(id)||id==='000000000000')throw Error('Enter the full relay ID from its TroutSense-Setup Wi-Fi network.');
 return id;
}
export async function factoryHotspotPassword(value){
 const id=factoryRelayId(value);
 return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode('TroutSense setup WiFi v2|'+id))).slice(0,10));
}
export function parseFactoryDiscovery(value){
 const lines=String(value??'').trim().split(/\r?\n/);
 if(lines.length===1)return {current:'',networks:[]};
 if(lines.length!==2||lines.join('\n').length>2400)throw Error('Invalid network list. Search again or enter the name manually.');
 const match=lines[1].match(/^NETS\.((?:[a-f0-9]{2}){0,32})\.(.*)$/);
 if(!match)throw Error('Invalid network list. Search again or enter the name manually.');
 const decode=hex=>hex?new TextDecoder('utf-8',{fatal:true}).decode(fromHex(hex)):'';
 let current='';try{current=decode(match[1]);}catch{}
 const rows=match[2]?match[2].split(','):[];
 if(rows.length>20)throw Error('Invalid network list.');
 const networks=[];
 for(const row of rows){
  const m=row.match(/^((?:[a-f0-9]{2}){1,32}):(-?\d{1,3}):([01])$/);
  if(!m||Number(m[2])< -128||Number(m[2])>0)throw Error('Invalid network list.');
  let ssid;try{ssid=decode(m[1]);}catch{continue;}
  if(ssid&&!ssid.includes('\0')&&!networks.some(n=>n.ssid===ssid))networks.push({ssid,rssi:Number(m[2]),secured:m[3]==='1'});
 }
 return {current,networks};
}
export function factoryTicket(value){
 const m=String(value??'').trim().split(/\r?\n/)[0].match(/^TS2\.([A-F0-9]{12})\.([a-f0-9]{32})\.(04[a-f0-9]{128})$/);
 if(!m)throw Error('Copy the complete factory setup challenge from the relay hotspot.');
 return {id:factoryRelayId(m[1]),nonce:m[2],pub:m[3]};
}
export async function factorySession(value,expectedId){
 const {id,nonce,pub}=factoryTicket(value);
 if(id!==factoryRelayId(expectedId))throw Error('The challenge is for a different relay.');
 const peer=await crypto.subtle.importKey('raw',fromHex(pub),{name:'ECDH',namedCurve:'P-256'},false,[]);
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const secret=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:peer},pair.privateKey,256));
 try{return {id,nonce,pub,client:toHex(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey))),key:await mac(secret,'TroutSense setup v2|'+id+'|'+nonce)};}finally{secret.fill(0);}
}
async function factoryEnvelope(session,phase,clear,iv=crypto.getRandomValues(new Uint8Array(12))){
 const aes=await crypto.subtle.importKey('raw',session.key,'AES-GCM',false,['encrypt']);
 const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(session.id+'|'+session.nonce+'|'+phase),tagLength:128},aes,enc.encode(clear)));
 return ['TS2',session.nonce,session.client,toHex(iv),toHex(sealed.slice(-16)),toHex(sealed.slice(0,-16))].join('.');
}
export async function factoryWifiPackage(session,ssid,pwd,resume=false){
 if(resume)return factoryEnvelope(session,'wifi','RESUME');
 const s=enc.encode(ssid),p=enc.encode(pwd);
 if(!s.length||s.length>32||s.includes(0)||p.length>63||p.includes(0)||(p.length&&p.length<8))throw Error('Enter a 1–32 byte Wi-Fi network name and a valid password (8–63 bytes, or blank for an open network).');
 return factoryEnvelope(session,'wifi','WIFI '+toHex(s)+' '+(p.length?toHex(p):'-'));
}
export async function verifyFactoryWifi(session,proof){
 if(!session)throw Error('Prepare the encrypted Wi-Fi package first.');
 const expected='TSW2.'+session.nonce+'.'+toHex(await mac(session.key,'TroutSense WiFi connected v2|'+session.id+'|'+session.nonce));
 if(String(proof??'').trim()!==expected)throw Error('Join the relay Wi-Fi, wait for its network connection, then copy the matching connection proof.');
 return {id:session.id};
}
export async function factoryClaimPackage(session,proof,code,origin,token){
 await verifyFactoryWifi(session,proof);
 if(!ORIGINS.has(origin)||!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid relay-only Cloud credential.');
 return factoryEnvelope(session,'claim','OWN '+ownershipCode(code)+' CLOUD '+token+' '+origin);
}
