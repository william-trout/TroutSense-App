// The build's deployment configuration is the only authority for the real demo endpoint.
import {resolveDeployment} from './deployment.js';
export class LiveDemoApi {
 constructor(deployment,fetchImpl=globalThis.fetch.bind(globalThis)){this.deployment=resolveDeployment(deployment);this.fetch=fetchImpl;this.online=true;this.activity=[];}
 async request({url,method,path,body,bearer,signal}){
  const fail=(status,code,message)=>({status,body:{error:{code,message}}});
  let result;
  if(!this.deployment.allowLiveDemoApi)result=fail(403,'LIVE_DEMO_DISABLED','Live Demo API is disabled in this deployment.');
  else if(url!==this.deployment.cloudUrl||!/^\/api\/v1\/[a-zA-Z0-9/-]+$/.test(path))result=fail(400,'INVALID_CLOUD_URL','Live Demo is locked to the configured Cloud server.');
  else if(!this.online)result=fail(503,'API_OFFLINE','Cloud API paused.');
  else try{
   const headers={Accept:'application/json'};
   if(bearer)headers.Authorization='Bearer '+bearer;
   if(body!==null&&body!==undefined)headers['Content-Type']='application/json';
   const fetcher=this.fetch;
   const response=await fetcher(this.deployment.cloudUrl+path,{method,headers,...(signal?{signal}:{}),credentials:'omit',cache:'no-store',redirect:'error',...(body!=null?{body:JSON.stringify(body)}:{})});
   const data=await response.json();
   result={status:response.status,body:data};
  }catch(error){result=fail(503,'API_UNAVAILABLE','Configured Cloud API could not be reached. '+(error?.name==='TypeError'?'Browser network or CORS error.':'Check internet access and the Cloud deployment.'));}
  this.activity.unshift({method,path,status:result.status});this.activity=this.activity.slice(0,100);
  return result;
 }
}
