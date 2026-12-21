// Persist only an opaque server session token, never account credentials.
// Android uses the system Keystore. Web uses origin-scoped IndexedDB.
// The server validates the token on every restore; no account is trusted offline.
export function createCloudSessionStore({native=null,origin,purpose='session',indexedDB=globalThis.indexedDB}){
 const key='cloud:'+origin+(purpose==='session'?'':':'+purpose);
 const scope={origin,...(purpose==='session'?{}:{purpose})};
 const valid=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
 let pending=Promise.resolve();
 function serialize(fn){const result=pending.then(fn);pending=result.catch(()=>{});return result;}
 async function web(mode,action){
  if(!indexedDB)return null;
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('troutsense-session',1);req.onupgradeneeded=()=>req.result.createObjectStore('sessions');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  try{return await new Promise((resolve,reject)=>{const tx=db.transaction('sessions',mode),req=action(tx.objectStore('sessions'));tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
 }
 return {
  load:()=>serialize(async()=>{const token=native?(await native.readCloudSession(scope)).token:await web('readonly',s=>s.get(key));return valid(token)?token:null;}),
  save:token=>serialize(async()=>{if(!valid(token))throw Error('Invalid Cloud session.');if(native)await native.saveCloudSession({...scope,token});else await web('readwrite',s=>s.put(token,key));}),
  clear:()=>serialize(async()=>{if(native)await native.clearCloudSession(scope);else await web('readwrite',s=>s.delete(key));})
 };
}
