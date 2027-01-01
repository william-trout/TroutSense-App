// IndexedDB, rather than localStorage: six full radar curves can exceed the
// small synchronous storage quota after only a handful of offline captures.
export function createDiagnosticOutbox(factory=globalThis.indexedDB){
 let dbPromise;
 const db=()=>dbPromise??=new Promise((resolve,reject)=>{
  if(!factory){reject(Error('Local diagnostic storage unavailable. Export JSON instead.'));return;}
  const req=factory.open('troutsense-diagnostic-outbox-v1',2);
  req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('pending')){const s=d.createObjectStore('pending',{keyPath:'key'});s.createIndex('scope','scope');}if(!d.objectStoreNames.contains('latest'))d.createObjectStore('latest',{keyPath:'key'});if(!d.objectStoreNames.contains('labels')){const s=d.createObjectStore('labels',{keyPath:'key'});s.createIndex('scope','scope');}};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error??Error('Cannot open diagnostic storage.'));
 }).catch(error=>{dbPromise=null;throw error;});
 const tx=async(mode,fn,store='pending')=>{
  const database=await db();return new Promise((resolve,reject)=>{
   const t=database.transaction(store,mode),s=t.objectStore(store);let result;
   t.oncomplete=()=>resolve(result);t.onerror=t.onabort=()=>reject(t.error??Error('Diagnostic could not be saved.'));
   try{fn(s,value=>{result=value;},t);}catch(error){t.abort();reject(error);}
  });
 };
 const key=(scope,id)=>JSON.stringify([scope,id]);
 return {
  async enqueue(scope,record){
   return tx('readwrite',(s,done,t)=>{
    const id=key(scope,record.captureId),q=s.get(id);
    q.onsuccess=()=>{
     const previous=q.result;
     if(previous&&JSON.stringify(previous.record)!==JSON.stringify(record)){done({conflict:true});return;}
     const entry={key:id,scope,record};s.put(entry);done(entry);
    };
   });
  },
  list(scope){return tx('readonly',(s,done)=>{const q=s.index('scope').getAll(scope);q.onsuccess=()=>done(q.result);});},
  remove(key){return tx('readwrite',s=>s.delete(key));},
  // Keep the latest series in durable storage independent of upload receipts.
  latest(){return tx('readonly',(s,done)=>{const q=s.getAll();q.onsuccess=()=>done(q.result);},'latest');},
  saveLatest(key,series){return tx('readwrite',s=>s.put({key,series}),'latest');},
  queueLabel(scope,id,reference){return tx('readwrite',s=>s.put({key:key(scope,id),scope,id,reference,revision:crypto.randomUUID()}),'labels');},
  queueLabels(scope,records){return tx('readwrite',s=>{for(const {captureId:id,reference} of records)s.put({key:key(scope,id),scope,id,reference,revision:crypto.randomUUID()});},'labels');},
  labels(scope){return tx('readonly',(s,done)=>{const q=s.index('scope').getAll(scope);q.onsuccess=()=>done(q.result);},'labels');},
  removeLabel(entry){return tx('readwrite',s=>{const q=s.get(entry.key);q.onsuccess=()=>{if(q.result?.revision===entry.revision)s.delete(entry.key);};},'labels');},

 };
}
export async function flushDiagnosticRecords(outbox,scope,isCurrent,upload){
 const results=new Map();
 for(const entry of await outbox.list(scope)){
  if(!isCurrent())break;
  try{
   const result=await upload(entry.record);
   if(result?.ok!==true||result.id!==entry.record.captureId.toLowerCase())throw Error('Cloud did not confirm diagnostic storage.');
   await outbox.remove(entry.key);results.set(entry.record.captureId,{saved:true});
  }catch(error){
   results.set(entry.record.captureId,{saved:false,error});
   if(!isCurrent()||[401,429,503].includes(error.status)||!error.status)break;
   // Keep rejected captures on disk; a later account configuration sync or
   // explicit retry may resolve them. Never silently discard labeled data.
  }
 }
 return results;
}

export async function flushDiagnosticLabels(outbox,scope,isCurrent,upload){
 const results=new Map();
 for(const entry of await outbox.labels(scope)){
  if(!isCurrent())break;
  try{const result=await upload(entry.id,entry.reference);if(result?.ok!==true||result.id!==entry.id.toLowerCase())throw Error('Cloud did not confirm estimate storage.');await outbox.removeLabel(entry);results.set(entry.id,{saved:true});}
  catch(error){results.set(entry.id,{saved:false,error});if(!isCurrent()||[401,429,503].includes(error.status)||!error.status)break;}
 }return results;
}
