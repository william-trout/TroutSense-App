// Only the dedicated staging Worker is reachable through the Live Demo transport.
export const STAGING_CLOUD_URL='https://tank-monitor.trout-william-p.workers.dev';
export class LiveDemoApi {
 constructor(fetchImpl=globalThis.fetch.bind(globalThis)){this.fetch=fetchImpl;this.online=true;this.activity=[];}
 async request({url,method,path,body,bearer}){
  const fail=(status,code,message)=>({status,body:{error:{code,message}}});
  let result;
  if(url!==STAGING_CLOUD_URL||!/^\/api\/v1\/[a-zA-Z0-9/-]+$/.test(path))result=fail(400,'INVALID_CLOUD_URL','Live Demo is locked to the staging server.');
  else if(!this.online)result=fail(503,'API_OFFLINE','Cloud API paused.');
  else try{
   const headers={Accept:'application/json'};
   if(bearer)headers.Authorization='Bearer '+bearer;
   if(body!==null&&body!==undefined)headers['Content-Type']='application/json';
   const fetcher=this.fetch;
   const response=await fetcher(STAGING_CLOUD_URL+path,{method,headers,credentials:'omit',cache:'no-store',redirect:'error',...(body!=null?{body:JSON.stringify(body)}:{})});
   const data=await response.json();
   result={status:response.status,body:data};
  }catch(error){result=fail(503,'API_UNAVAILABLE','Staging API could not be reached. '+(error?.name==='TypeError'?'Browser network or CORS error.':'Check internet access and the Cloud deployment.'));}
  this.activity.unshift({method,path,status:result.status});this.activity=this.activity.slice(0,100);
  return result;
 }
}
