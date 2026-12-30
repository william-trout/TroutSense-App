// Registration is not a customer Cloud account and conveys no telemetry rights.
const key=mac=>'troutsense.relay-registration.v1:'+mac;
const id=value=>String(value??'').replaceAll(':','').toUpperCase();
const validMac=mac=>/^[A-F0-9]{12}$/.test(mac);
const token=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const randomToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
export function relayRegistration({url,storage=localStorage,fetcher=fetch}){
 const get=mac=>{try{return JSON.parse(storage.getItem(key(mac))||'null');}catch{return null;}};
 const set=(mac,row)=>storage.setItem(key(mac),JSON.stringify(row));
 async function request(action,body){
  const res=await fetcher(url.replace(/\/$/,'')+'/api/v1/relay-registration/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  const data=await res.json();if(!res.ok)throw Object.assign(Error(data?.error?.message||'Relay registration unavailable.'),{code:data?.error?.code,status:res.status});return data;
 }
 async function claim(setupId,ownershipCode){
  const match=String(setupId??'').trim().match(/^([a-f0-9]{12})-([a-f0-9]{16})$/i);if(!match)throw Error('Enter the Relay Setup ID from its Wi-Fi setup page.');
  const mac=id(match[1]);let row=get(mac);
  if(!token(row?.nonce)){row={nonce:randomToken()};set(mac,row);} // stable across a lost response
  const data=await request('claim',{relayId:mac,pairingCode:match[2],ownershipCode,registrationNonce:row.nonce});
  if(data.relayId!==mac||!token(data.credential))throw Error('Registration service returned an invalid credential.');
  set(mac,{...row,credential:data.credential,status:data.status});return data;
 }
 async function status(mac){
  mac=id(mac);const row=get(mac);if(!validMac(mac)||!token(row?.credential))throw Error('Register this relay on this phone first.');
  const data=await request('status',{relayId:mac,credential:row.credential});set(mac,{...row,status:data.status});return data;
 }
 async function remove(mac){
  mac=id(mac);const row=get(mac);if(!validMac(mac)||!token(row?.credential))throw Error('Use the phone that registered this relay.');
  const data=await request('remove',{relayId:mac,credential:row.credential});if(!data.ok)throw Error('Removal not confirmed. Retry.');
  storage.removeItem(key(mac));return data;
 }
 function registered(mac){return validMac(id(mac))&&token(get(id(mac))?.credential);}
 return {claim,status,remove,registered};
}
