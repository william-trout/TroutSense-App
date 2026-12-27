// SRP-6a client compatible with Espressif's 3072-bit SHA-512 SRP server.
// Standard RFC 5054 group and proof formulas; Web Crypto AES-256-GCM.
import {compactOwnershipInput} from './ownership-input.js';
const N=BigInt('0xFFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3BE39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA051015728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864D87602733EC86A64521F2B18177B200CBBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF'),G=5n,WIDTH=384;
const enc=new TextEncoder(),dec=new TextDecoder(),pause=ms=>new Promise(r=>setTimeout(r,ms));
export function ownershipCode(value){
 const code=compactOwnershipInput(value);
 if(!/^[23456789BCDFGHJKMNPQRSTVWXZ]{8}$/.test(code))throw Error('Enter the eight-character relay ownership code from its label.');
 return code;
}
export const toHex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
export function fromHex(s){
 if(!/^(?:[a-f0-9]{2})+$/i.test(s))throw Error('Invalid secure relay response.');
 return Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
}
const number=b=>BigInt('0x'+toHex(b));
function bytes(n,w=0){let h=n.toString(16);if(h.length%2)h='0'+h;return fromHex(h.padStart(w*2,'0'));}
function cat(...parts){const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;}
async function hash(...p){return new Uint8Array(await crypto.subtle.digest('SHA-512',cat(...p)));}
const mod=n=>((n%N)+N)%N;
function pow(b,e){let r=1n;b=mod(b);for(;e>0n;e>>=1n){if(e&1n)r=mod(r*b);b=mod(b*b);}return r;}
function equal(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0;}
export function newSrpClient(id,code,privateBytes=crypto.getRandomValues(new Uint8Array(32))){
 const username='TankRelay-'+String(id).toUpperCase(),password=ownershipCode(code);
 const a=number(privateBytes);if(a===0n)throw Error('Invalid secure relay session.');
 const publicBytes=bytes(pow(G,a),WIDTH);
 return {publicBytes,async challenge(salt,Bbytes){
  if(salt.length!==16||Bbytes.length<1||Bbytes.length>WIDTH)throw Error('Invalid relay challenge.');
  const B=number(Bbytes);if(B<=1n||B>=N)throw Error('Invalid relay public key.');
  const k=number(await hash(bytes(N,WIDTH),bytes(G,WIDTH)));
  const u=number(await hash(publicBytes,bytes(B,WIDTH)));if(u===0n)throw Error('Invalid relay challenge.');
  const x=number(await hash(salt,await hash(enc.encode(username+':'+password))));
  const S=pow(mod(B-k*pow(G,x)),a+u*x);if(S===0n)throw Error('Invalid relay shared secret.');
  const K=await hash(bytes(S));
  const hn=await hash(bytes(N,WIDTH)),hg=await hash(bytes(G,WIDTH));
  const M=await hash(hn.map((v,i)=>v^hg[i]),await hash(enc.encode(username)),salt,publicBytes,Bbytes,K);
  const server=await hash(publicBytes,M,K);
  return {proof:M,async verify(proof){
   if(!equal(server,proof))throw Error('Relay ownership code verification failed.');
   const requestKey=await crypto.subtle.importKey('raw',K.slice(0,32),'AES-GCM',false,['encrypt']);
   const responseKey=await crypto.subtle.importKey('raw',K.slice(32),'AES-GCM',false,['decrypt']);
   K.fill(0);
   return {async encrypt(clear){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const out=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('TroutSense relay request v1'),tagLength:128},requestKey,enc.encode(clear)));
    return toHex(cat(iv,out.slice(-16),out.slice(0,-16)));
   },async decrypt(encoded){
    const raw=fromHex(encoded);if(raw.length<29||raw.length>156)throw Error('Invalid secure relay result.');
    const out=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:enc.encode('TroutSense relay response v1'),tagLength:128},responseKey,cat(raw.slice(28),raw.slice(12,28)));
    return dec.decode(out);
   }};
  }};
 }};
}
async function chunks(io,text){const b=enc.encode(text);for(let i=0;i<b.length;i+=20)await io.write(b.slice(i,i+20));}
async function response(io,prefix){
 const until=Date.now()+20000;
 while(Date.now()<until){
  const status=await io.status();
  if(status==='NO_CODE')throw Error('Relay ownership code has not been programmed. Use the USB flasher first.');
  if(status==='AUTHFAIL')throw Error('Relay ownership code authentication failed. Check the code and retry.');
  if(status.startsWith(prefix+':')){
   const pages=Number(status.slice(2));if(!Number.isInteger(pages)||pages<1||pages>45)throw Error('Invalid secure relay response.');
   let data='';for(let i=0;i<pages;i++){await chunks(io,'P:'+i);data+=await io.data();}
   return data;
  }
  await pause(150);
 }
 throw Error('Relay Bluetooth authentication timed out. Retry with the relay nearby. If it persists, restart the relay.');
}
// GATT can reconnect before the relay's main loop has reset its previous
// authenticated session. Wait for the actual protocol readiness, not a version guess.
export async function waitForRelayReady(io,{timeoutMs=20000,intervalMs=250,now=Date.now,sleep=pause,acceptPreviousSession=false}={}){
 const deadline=now()+timeoutMs;let lastState='';
 do{
  const state=await io.status();lastState=state;
  if(state==='READY3')return state;
  // A fresh A: request resets the relay's old SRP state. These are
  // recognized ownership-code protocol statuses, not evidence of an older firmware.
  if(acceptPreviousSession&&(/^[MR]:[1-9][0-9]?$/.test(state)||['CLOUDOK','CLOUDFAIL','RESTARTOK','ACCEPTED','AUTHFAIL'].includes(state)))return state;
  if(state==='NO_CODE')throw Error('Relay ownership code has not been programmed. Use the USB flasher first.');
  if(now()>=deadline)break;
  await sleep(intervalMs);
 }while(now()<=deadline);
 const observed=/^(?:READY[0-9]*|NO_CODE|AUTHFAIL|ACCEPTED|CLOUDOK|CLOUDFAIL|RESTARTOK|[AMR]:[0-9]{1,2})$/.test(lastState)?lastState:lastState?'unrecognized response':'empty response';
 throw Error('Relay Bluetooth authentication is not ready ('+observed+'). Retry nearby; if it persists, restart the relay.');
}
export async function authenticateRelay(io,id,code){
 const state=await waitForRelayReady(io,{acceptPreviousSession:true});
 if(state!=='READY3')await pause(1600); // relay rate-limits fresh SRP attempts
 const client=newSrpClient(id,code);
 await chunks(io,'A:'+toHex(client.publicBytes)+'\n');
 const challenge=fromHex(await response(io,'A'));
 const srp=await client.challenge(challenge.slice(0,16),challenge.slice(16));
 await chunks(io,'M:'+toHex(srp.proof)+'\n');
 const session=await srp.verify(fromHex(await response(io,'M')));
 return {async send(message){await chunks(io,'E:'+await session.encrypt(message)+'\n');},
 async result(){await chunks(io,'E:'+await session.encrypt('RESULT')+'\n');return session.decrypt(await response(io,'R'));},
 async diagnostic(){await chunks(io,'E:'+await session.encrypt('DIAG')+'\n');return session.decrypt(await response(io,'R'));}};
}
