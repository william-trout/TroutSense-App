// IndexedDB, rather than localStorage: six full radar curves can exceed the
// small synchronous storage quota after only a handful of offline captures.
export function createDiagnosticOutbox(factory=globalThis.indexedDB){
 let dbPromise;
 const db=()=>dbPromise??=new Promise((resolve,reject)=>{
  if(!factory){reject(Error('Local diagnostic storage unavailable. Export JSON instead.'));return;}
  const req=factory.open('troutsense-diagnostic-outbox-v1',1);
  req.onupgradeneeded=()=>{const s=req.result.createObjectStore('pending',{keyPath:'key'});s.createIndex('scope','scope');};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error??Error('Cannot open diagnostic storage.'));
 }).catch(error=>{dbPromise=null;throw error;});
 const tx=async(mode,fn)=>{
  const database=await db();return new Promise((resolve,reject)=>{
   const t=database.transaction('pending',mode),s=t.objectStore('pending');let result;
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
