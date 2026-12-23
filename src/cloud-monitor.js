// Telemetry-only Cloud access belongs to this installation, not the sign-in session.
export class CloudMonitor {
 #token=null;#loaded=false;#loading=null;#owner=null;
 constructor(api,url,store){this.api=api;this.url=url;this.store=store;}
 get owner(){return this.#owner;}
 get available(){return !!this.#token;}
 async #load(){
  if(this.#loaded)return;
  if(!this.#loading)this.#loading=this.store.load().then(token=>{this.#token=token;this.#loaded=true;}).finally(()=>{this.#loading=null;});
  await this.#loading;
 }
 async #request(method,token){
  const r=await this.api.request({url:this.url,method,path:'/api/v1/monitoring',bearer:token});
  if(r.status>=400)throw Object.assign(Error(r.body?.error?.message??'Cloud monitoring unavailable.'),{status:r.status,code:r.body?.error?.code});
  return r.body;
 }
 async snapshot(){
  await this.#load();
  const credential=this.#token;if(!credential)return null;
  try{
   const data=await this.#request('GET',credential);
   if(credential!==this.#token)return null;
   if(!data.accountId||!Array.isArray(data.relays)||!Array.isArray(data.configuration?.tanks)||!data.readings)throw Error('Invalid Cloud monitoring response.');
   this.#owner=data.accountId;
   return data;
  }catch(e){
   if(e.status===401&&credential===this.#token){await this.clear(false);}
   throw e;
  }
 }
 async ensure(cloud,installationId){
  await this.#load();
  const owner=cloud.active;if(!owner)return;
  if(this.#token&&this.#owner===owner)return;
  if(this.#token&&!this.#owner){try{await this.snapshot();}catch(e){if(e.status!==401)throw e;}}
  if(this.#owner===owner&&this.#token)return;
  if(this.#token){try{await this.clear(true);}catch(error){await this.clear(false);throw error;}}
  if(cloud.active!==owner)return;
  const data=await cloud.grantMonitoring(installationId);
  if(data.accountId!==owner||! /^[a-f0-9]{64}$/.test(data.monitorToken))throw Error('Invalid Cloud monitoring credential.');
  if(cloud.active!==owner){await this.#request('DELETE',data.monitorToken).catch(()=>{});return;}
  await this.store.save(data.monitorToken);
  this.#token=data.monitorToken;this.#owner=owner;
 }
 async upload(owner,body){
  await this.#load();
  const token=this.#token;
  if(!token||owner!==this.#owner)throw Error('Cloud monitoring authorization pending.');
  const r=await this.api.request({url:this.url,method:'POST',path:'/api/v1/monitoring/readings',bearer:token,signal:AbortSignal.timeout(12000),body:{...body,accountId:owner}});
  if(r.status>=400)throw Object.assign(Error(r.body?.error?.message??'Cloud reading upload unavailable.'),{status:r.status,code:r.body?.error?.code});
  return r.body;
 }
 async clear(revoke=true){
  await this.#load();const token=this.#token;
  if(revoke&&token)await this.#request('DELETE',token).catch(e=>{if(e.status!==401)throw e;});
  this.#token=null;this.#owner=null;
  await this.store.clear();
 }
}
