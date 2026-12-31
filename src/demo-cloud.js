// App/virtual relay API adapter. It only sees serialized request/response data;
// the in-memory mock server owns all account, configuration and reading storage.
import {MockCloudApi,API_PREFIX,DEMO_CLAIM_CODE,DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,SAMPLE_EMAIL} from './mock-cloud-api.js';
export {DEMO_CLAIM_CODE,DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,SAMPLE_EMAIL};
export function cloudUrl(value){
 const invalid=()=>Object.assign(Error('Enter an HTTPS cloud URL without credentials, query or fragment.'),{code:'INVALID_CLOUD_URL',field:'url'});
 let u;try{u=new URL(value);}catch{throw invalid();}
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw invalid();
 return u.href.replace(/\/$/,'');
}
const map=(result,fn)=>result instanceof Promise?result.then(fn):fn(result);
function receive(r){if(r.status>=400)throw Object.assign(Error(r.body?.error?.message??'Cloud request failed.'),{status:r.status,code:r.body?.error?.code,field:r.body?.error?.field});return r.body;}
export class DemoCloud {
 #api;#storage;#session=null;#account=null;#emailVerification=null;#devices=new Map();#registered=new Map();#config=new Map();#events=[];#eventsLoaded=false;#alertStates={};#relayState=new Map();#relayRefresh=0;
 constructor(api=new MockCloudApi(),storage=null){this.#api=api;this.#storage=storage;}
 async #remember(){try{await this.#storage?.save(this.#session);}catch{/* Current session still works if storage is unavailable. */}}
 async restoreSession(url){
  if(!this.#storage||this.signedIn)return false;
  const target=cloudUrl(url),token=await this.#storage.load();if(!token)return false;
  try{const data=await this.#request('GET','/sessions/current',null,{url:target,bearer:token});if(this.signedIn)return false;if(!data.account||data.account.url!==target)throw Error('Invalid Cloud session response.');this.#adopt({sessionToken:token,account:data.account});return true;}
  catch(e){if(e.status===401||e.status===403){await this.#storage.clear();return false;}throw e;}
 }
 get online(){return this.#api.online;}
 set online(value){this.#api.online=!!value;}
 get activity(){return this.#api.activity.slice();}
 #request(method,path,body=null,{url=this.#account?.url,bearer=this.#session,now,signal}={}){
  const result=this.#api.request({url,method,path:API_PREFIX+path,body,bearer,now,...(signal?{signal}:{})});
  return result instanceof Promise?result.then(receive):receive(result);
 }
  #adopt(data){++this.#relayRefresh;this.#session=data.sessionToken;this.#account=data.account;this.#events=[];this.#eventsLoaded=false;this.#alertStates={};this.#relayState.clear();this.#config.clear();for(const id of data.account.relayIds)this.#registered.set(id,{url:data.account.url,owner:data.account.id});}
 #adoptClaim(claim){++this.#relayRefresh;const {relayId,deviceToken}=claim;
  this.#registered.set(relayId,{url:this.#account.url,owner:this.#account.id});
  if(deviceToken)this.#devices.set(relayId,{url:this.#account.url,bearer:deviceToken});
 }
 async authenticate(url,name,password,create,requiredRelayId=null,email=''){
  const target=cloudUrl(url),data=await this.#request('POST',create?'/accounts':'/sessions',{username:name,password,...(create?{email}:{})},{url:target,bearer:''});
  if(requiredRelayId&&!data.account.relayIds.includes(requiredRelayId)){
   await this.#request('DELETE','/sessions/current',null,{url:target,bearer:data.sessionToken});
   throw Object.assign(Error('This relay is registered to a different account. Sign in as its owner.'),{field:'account'});
  }
  // Only replace the current session after new credentials have been verified.
  if(this.signedIn)await this.#request('DELETE','/sessions/current');
  this.#adopt(data);await this.#remember();this.#emailVerification=null;return this.account;
 }
 async connectRelayAccount(url,name,password,email=''){
  const data=await this.#request('POST','/relay-account',{username:name,password,email},{url:cloudUrl(url),bearer:''});
  this.#adopt(data);await this.#remember();this.#emailVerification=data.emailVerification??null;return this.account;
 }
 async provision(url,name,password,relayId,ownershipCode,email='',alerts,reuseExisting=false,physical=false){
  const data=await this.#request('POST','/provision',{username:name,password,relayId,ownershipCode,email,...(alerts===undefined?{}:{alerts}),...(reuseExisting?{reuseExisting:true}:{}),...(physical?{physical:true}:{})},{url:cloudUrl(url),bearer:''});
  this.#adopt(data);await this.#remember();this.#adoptClaim(data.claim);this.#emailVerification=data.emailVerification??null;return this.account;
 }
 networkClaim(id,code,pairingCode){return map(this.#request('POST','/relay-claims',{relayId:id,ownershipCode:code,physical:true,pairingCode}),x=>{this.#account=x.account;this.#adoptClaim(x.claim);return x.claim;});}
 networkRelays(){return this.#request('GET','/relay-discovery');}
 requestRelayButton(id,code){return this.#request('POST','/relay-discovery',{action:'request',relayId:id,ownershipCode:code});}
 relayButtonStatus(requestId){return this.#request('POST','/relay-discovery',{action:'status',requestId});}
 cancelRelayButton(requestId){return this.#request('POST','/relay-discovery',{action:'cancel',requestId});}
 networkButtonClaim(id,code,buttonClaim){return map(this.#request('POST','/relay-claims',{relayId:id,ownershipCode:code,physical:true,buttonClaim}),x=>{this.#account=x.account;this.#adoptClaim(x.claim);return x.claim;});}
 nearbySensors(id,{signal}={}){return this.#request('GET','/relays/'+id+'/nearby',null,{signal});}
 sensorExchange(id,body,{signal}={}){return this.#request('POST','/relays/'+id+'/sensor-exchange',body,{signal});}
 sensorExchangeState(id,{signal}={}){return this.#request('GET','/relays/'+id+'/sensor-exchange',null,{signal});}
 saveDiagnostic(record){return this.#request('POST','/diagnostics',record);}
 diagnosticRecord(id){return this.#request('GET','/diagnostics/'+encodeURIComponent(id));}
 labelDiagnostic(id,reference){return this.#request('PUT','/diagnostics/'+encodeURIComponent(id),{estimatedFillHeightPct:reference.estimatedFillHeightPct,notes:reference.notes});}
 sensorOwnership(action,body){return this.#request('POST','/sensor-ownership/'+action,body);}
 get emailVerification(){return this.#emailVerification;}
 get account(){return this.#account;}
 get active(){return this.#account?.id??null;}
 get signedIn(){return !!this.#account;}
 signOut(){try{if(this.signedIn&&this.online){const result=this.#request('DELETE','/sessions/current');if(result instanceof Promise)result.catch(()=>{});}}finally{void this.#storage?.clear().catch(()=>{});this.#session=null;this.#account=null;this.#emailVerification=null;this.#events=[];this.#eventsLoaded=false;this.#alertStates={};this.#relayState.clear();this.#config.clear();}}
 async deleteAccount(password){const owner=this.active,result=await this.#request('POST','/accounts/current/delete',{password,confirm:true});for(const [id,r] of this.#registered)if(r.owner===owner){this.#registered.delete(id);this.#devices.delete(id);}this.#account=null;this.signOut();return result;}
 async sample(){if(this.signedIn)return;try{return await this.authenticate(DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,false);}catch(e){if(e.code!=='INVALID_LOGIN')throw e;return this.authenticate(DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,true,null,SAMPLE_EMAIL);}}
 claim(id,code,alerts,reuseExisting=false,physical=false){return map(this.#request('POST','/relay-claims',{relayId:id,ownershipCode:code,...(alerts===undefined?{}:{alerts}),...(reuseExisting?{reuseExisting:true}:{}),...(physical?{physical:true}:{})}),x=>{this.#account=x.account;this.#emailVerification=null;this.#adoptClaim(x.claim);});}
 async readOwnershipCode(id){
  if(!this.owned(id)||/^02[A-F0-9]{10}$/.test(id))throw Error('Sign in as the physical relay owner.');
  const result=await this.#request('GET','/relays/'+id+'/ownership-code');
  return result.ownershipCode;
 }
 async physicalCredential(id,code){
  if(!this.owned(id)||/^02[A-F0-9]{10}$/.test(id))throw Error('Sign in as the physical relay owner.');
  const existing=this.#devices.get(id);
  if(existing?.url===this.account.url&&/^[a-f0-9]{64}$/.test(existing.bearer))return existing.bearer;
  const result=await this.#request('POST','/relays/'+id+'/physical-credential',{ownershipCode:code});
  if(!/^[a-f0-9]{64}$/.test(result.deviceToken))throw Error('Cloud did not issue a valid relay credential.');
  return result.deviceToken;
 }
 forgetPhysicalCredential(id){this.#devices.delete(id);}
 async ensureDemoCredential(id){if(!this.owned(id))throw Error("Sign in as the relay owner.");if(!this.#devices.has(id)){const result=await this.#request("POST","/relays/"+id+"/demo-credential",{});this.#adoptClaim({relayId:id,...result});}}
 owned(id){const r=this.#registered.get(id);return this.signedIn&&r?.owner===this.active&&r.url===this.account.url;}
 registered(id){return this.#registered.has(id);}
 covered(relays){return relays.some(r=>this.owned(r.id)&&r.provisioned&&r.tankIds.length);}
 releaseRelay(id,claimedAt){return map(this.#request('POST','/relays/'+id+'/release',{claimedAt}),result=>{if(!result.pending){const r=this.#relayState.get(id);if(!r||r.claimedAt===claimedAt){this.#registered.delete(id);this.#devices.delete(id);this.#relayState.delete(id);}}return result;});}
 grantMonitoring(installationId){return this.#request('POST','/monitoring',{installationId});}
 revokeAllMonitoring(){return this.#request('DELETE','/monitoring/all');}
 reportDeviceVersions(app,sensors){return this.#request('POST','/device-versions',{app,sensors});}
 readAccountConfiguration(){return this.#request('GET','/configuration');}
 saveAccountConfiguration(tanks,revision){return this.#request('PUT','/configuration',{tanks,revision});}
 syncConfiguration(relay, tanks){
  if(!this.owned(relay.id)||!this.online)return;
  const signature=JSON.stringify(tanks);
  if(this.#config.get(relay.id)===signature)return;
  return map(this.#request('PUT','/relays/'+relay.id+'/configuration',{tanks}),()=>{this.#config.set(relay.id,signature);});
 }
 refreshAlerts(){
  const current=this.#account;
  if(!current)throw Error('Sign in to a cloud account first.');
  return map(this.#request('GET','/sessions/current'),({account})=>{
   if(this.#account!==current||account.id!==current.id)return null;
   this.#account={...current,alerts:account.alerts};
   return account.alerts;
  });
 }
 saveAlerts(settings){
  const session=this.#session;
  if(!session)throw Error('Sign in to a cloud account first.');
  return map(this.#request('PUT','/notifications',settings),data=>{
   if(this.#session!==session)throw Error('Cloud account changed. Review alert settings and try again.');
   this.#account={...this.#account,...data};
  });
 }
 testAlertEmail(){return this.#request('POST','/notifications/email',{test:true});}
 emailStatus(){return this.#request('GET','/notifications/email');}
 requestAlertEmail(){return this.#request('POST','/notifications/email',{auto:true});}
 verifyAlertEmail(code){return this.#request('POST','/notifications/email',code===undefined?{}:{code});}
 nativePushReady(){return this.#request('GET','/notifications/native-push/ready');}
 saveNativePush(installationId,token){return this.#request('PUT','/notifications/native-push/subscription',{installationId,token});}
 removeNativePush(installationId){return this.#request('DELETE','/notifications/native-push/subscription',{installationId});}
 testNativePush(installationId){return this.#request('POST','/notifications/native-push/test',{installationId});}
 saveRelaySettings(id,tanks,name,expectedTankIds,expectedName){return this.#request('PUT','/relays/'+id+'/configuration',{tanks,name,expectedTankIds,expectedName});}
 pushKey(){return this.#request('GET','/notifications/push/key');}
 savePushSubscription(installationId,subscription){return this.#request('PUT','/notifications/push/subscription',{installationId,subscription});}
 removePushSubscription(installationId){return this.#request('DELETE','/notifications/push/subscription',{installationId});}
 testPush(installationId){return this.#request('POST','/notifications/push/test',{installationId});}
 upload(relayId,tankId,sensorMac,reading,now){
  const device=this.#devices.get(relayId);if(!device)return false;
  return map(this.#request('POST','/relays/'+relayId+'/readings',{tankId,sensorMac,reading},{...device,now}),x=>x.accepted);
 }
 reportRelayHealth(id,health,now){
  const device=this.#devices.get(id);if(!device)return null;
  return this.#request('POST','/relays/'+id+'/health',{health},{...device,now});
 }
 refreshRelays(){
  if(!this.signedIn||!this.online)return null;
  const session=this.#session,owner=this.active,url=this.account.url,request=++this.#relayRefresh;
  return map(this.#request('GET','/relays'),data=>{
   // A response begun before a claim or a newer refresh cannot overwrite it.
   if(session!==this.#session||request!==this.#relayRefresh||owner!==this.active)return null;
   if(!Array.isArray(data.relays))throw Error('Invalid Cloud relay registry response.');
   const ids=data.relays.map(r=>r.relayId),activeIds=new Set(ids);
   this.#relayState.clear();
   for(const [id,registered] of this.#registered)if(registered.owner===owner&&registered.url===url&&!activeIds.has(id)){this.#registered.delete(id);this.#devices.delete(id);}
   for(const r of data.relays){this.#relayState.set(r.relayId,r);this.#registered.set(r.relayId,{owner,url});}
   if(JSON.stringify(ids)!==JSON.stringify(this.#account.relayIds))this.#account={...this.#account,relayIds:ids};
   return data.relays;
  });
 }
 relayState(id){return this.owned(id)?this.#relayState.get(id)??null:null;}
 checkRelayFirmware(){return map(this.#request('GET','/firmware/relay'),data=>data.manifest);}
 queueRelayUpdate(id,version){return map(this.#request('POST','/relays/'+id+'/firmware',{version}),({job})=>{this.refreshRelays();return job;});}
 pull(){if(!this.signedIn)return {};try{return map(this.#request('GET','/readings/latest'),data=>{this.#alertStates=data.alertStates??{};return data.readings;});}catch(e){if(e.status===503)return {};throw e;}}
 alertState(tankId){return this.#alertStates[tankId]??null;}
 refreshEvents(){
  if(!this.signedIn||!this.online)return [];
  const previous=new Set(this.#events.map(e=>e.id));return map(this.#request('GET','/notifications/events'),({events})=>{
  const fresh=this.#eventsLoaded?events.filter(e=>!previous.has(e.id)).reverse():[];
  this.#events=events;this.#eventsLoaded=true;return fresh;});
 }
 visibleEvents(){return this.#events;}
}

