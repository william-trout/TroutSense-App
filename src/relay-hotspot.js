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
 const {id,nonce}=await verifyHotspotTicket(ticket,code);
 const key=await deriveHotspotKey(code);
 let encryptionKey;
 try{
  encryptionKey=await mac(key,BUNDLE);
  const aes=await crypto.subtle.importKey('raw',encryptionKey,'AES-GCM',false,['encrypt']);
  const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id+'|'+nonce),tagLength:128},aes,enc.encode('CLOUD '+token+' '+origin)));
  return ['TSB1',nonce,toHex(iv),toHex(sealed.slice(-16)),toHex(sealed.slice(0,-16))].join('.');
 }finally{key.fill(0);encryptionKey?.fill(0);}
}
