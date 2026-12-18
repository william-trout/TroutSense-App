// Validate public, non-secret deployment settings at build time and at use.
export function resolveDeployment(value) {
 if(!value||!['staging','production'].includes(value.environment))throw Error('Select a staging or production deployment configuration.');
 let url;
 try{url=new URL(value.cloudUrl);}catch{throw Error('Configure a valid HTTPS Cloud URL.');}
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'||value.cloudUrl!==url.origin)throw Error('Cloud URL must be a bare HTTPS origin, without credentials, path, parameters or trailing slash.');
 if(value.defaultDemoApi!=='emulated')throw Error('Demo mode must default to emulated.');
 if(typeof value.allowLiveDemoApi!=='boolean')throw Error('Configure allowLiveDemoApi as true or false.');
 return Object.freeze({environment:value.environment,cloudUrl:url.origin,defaultDemoApi:value.defaultDemoApi,allowLiveDemoApi:value.allowLiveDemoApi});
}
// A crafted query string never overrides the deployment's live-demo permission.
export function resolveDemoMode(config,search){
 const query=new URLSearchParams(search);
 const demo=query.get('demo')==='1';
 return {demo,live:demo&&config.allowLiveDemoApi&&query.get('demoApi')==='live'};
}
