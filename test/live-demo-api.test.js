import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LiveDemoApi} from '../src/live-demo-api.js';
import {readFileSync} from 'node:fs';
import {resolveDeployment,resolveDemoMode} from '../src/deployment.js';
const staging=resolveDeployment(JSON.parse(readFileSync(new URL('../config/staging.json',import.meta.url),'utf8')));
const production=resolveDeployment(JSON.parse(readFileSync(new URL('../config/production.json',import.meta.url),'utf8')));
const STAGING_CLOUD_URL=staging.cloudUrl;
import {DemoCloud} from '../src/demo-cloud.js';
test('Live Demo adapter is staging-only, asynchronous, cookie-free and logs no credentials',async()=>{
 const calls=[];
 const api=new LiveDemoApi(staging,async(url,options)=>{
  calls.push({url,options});
  const path=new URL(url).pathname;
  const account={id:'test',url:STAGING_CLOUD_URL,name:'live-demo-test',relayIds:['020102030405'],alerts:{enablePush:true}};
  const data=path.endsWith('/provision')?{sessionToken:'session-secret',account,claim:{relayId:'020102030405',deviceToken:'device-secret'}}:path.endsWith('/readings/latest')?{readings:{t1:{distanceMm:33}},alertStates:{}}:{accepted:true};
  return new Response(JSON.stringify(data),{status:200});
 });
 const cloud=new DemoCloud(api);
 await assert.rejects(cloud.provision('https://production.invalid','test','password','020102030405','code'));
 assert.equal(calls.length,0);
 await cloud.provision(STAGING_CLOUD_URL,'live-demo-test','password','020102030405','code');
 assert(cloud.owned('020102030405'));
 assert.equal(await cloud.upload('020102030405','t1','02:00:00:00:00:01',{distanceMm:33},Date.now()),true);
 assert.equal(calls[1].options.headers.Authorization,'Bearer device-secret');
 assert.equal(calls[1].options.credentials,'omit');
 assert.equal((await cloud.pull()).t1.distanceMm,33);
 assert(!JSON.stringify(api.activity).includes('secret'));
 api.online=false;
 await assert.rejects(cloud.upload('020102030405','t1','02:00:00:00:00:01',{},Date.now()),{status:503});
 assert.equal(calls.length,3);
});

test('configuration selects emulated by default for every deployment and denies forged live-mode links in production',()=>{
 for(const config of [staging,production]){
  assert.deepEqual(resolveDemoMode(config,'?demo=1'),{demo:true,live:false});
  assert.deepEqual(resolveDemoMode(config,'?demoApi=live'),{demo:false,live:false});
  assert.deepEqual(resolveDemoMode(config,'?demo=1&demoApi=mock'),{demo:true,live:false});
 }
 assert.deepEqual(resolveDemoMode(staging,'?demo=1&demoApi=live'),{demo:true,live:true});
 assert.deepEqual(resolveDemoMode(production,'?demo=1&demoApi=live'),{demo:true,live:false});
 assert.equal(resolveDemoMode({...production,allowLiveDemoApi:true},'?demo=1&demoApi=live').live,true);
 assert.throws(()=>resolveDeployment({...staging,cloudUrl:'http://insecure.invalid'}));
 assert.throws(()=>resolveDeployment({...staging,cloudUrl:'https://user:password@example.invalid'}));
 assert.throws(()=>resolveDeployment({...staging,cloudUrl:staging.cloudUrl+'/api'}));
 assert.throws(()=>resolveDeployment({...staging,defaultDemoApi:'live'}));
 assert.throws(()=>resolveDeployment({...staging,allowLiveDemoApi:'false'}));
});
test('the API transport independently guards the configured deployment and never follows request URLs',async()=>{
 const requests=[];
 const fake=async(url,options)=>{requests.push({url,options});return new Response(JSON.stringify({ok:true}),{status:200});};
 const prod=new LiveDemoApi(production,fake);
 const path='/api/v1/provision',body={username:'test'};
 assert.equal((await prod.request({url:production.cloudUrl,method:'POST',path,body})).status,403);
 assert.equal(requests.length,0);
 // Use an injected mock fetch even when demonstrating the explicit production override.
 const explicit=new LiveDemoApi({...production,allowLiveDemoApi:true},fake);
 assert.equal((await explicit.request({url:staging.cloudUrl,method:'POST',path,body})).status,400);
 assert.equal((await explicit.request({url:production.cloudUrl,method:'POST',path:'/api/v1/../admin',body})).status,400);
 assert.equal(requests.length,0);
 assert.equal((await explicit.request({url:production.cloudUrl,method:'POST',path,body})).status,200);
 assert.equal(requests[0].url,production.cloudUrl+path);
});

test('mode choice survives missing mobile URL parameter, but explicit URL and deployment policy take precedence',()=>{
 assert.deepEqual(resolveDemoMode(staging,'?demo=1','live'),{demo:true,live:true});
 assert.deepEqual(resolveDemoMode(staging,'?demo=1','mock'),{demo:true,live:false});
 assert.deepEqual(resolveDemoMode(staging,'?demo=1&demoApi=mock','live'),{demo:true,live:false});
 assert.deepEqual(resolveDemoMode(staging,'?demo=1&demoApi=live','mock'),{demo:true,live:true});
 assert.deepEqual(resolveDemoMode(staging,'?demo=1&demoApi=invalid','live'),{demo:true,live:false});
 assert.deepEqual(resolveDemoMode(staging,'','live'),{demo:false,live:false});
 assert.deepEqual(resolveDemoMode(production,'?demo=1','live'),{demo:true,live:false});
});

test('live relay provisioning verifies email first, then sends both account and relay in one request',async()=>{
 const calls=[],proof='a'.repeat(64),relayId='020102030405',username='NewUser',email='shared@example.test',password='test-password',ownershipCode='2345-6789';
 let verified=false;
 const api=new LiveDemoApi(staging,async(url,options)=>{
  const path=new URL(url).pathname,body=JSON.parse(options.body);
  calls.push({path,body});
  let status=201,data;
  if(path.endsWith('/registration-email')){status=200;assert.deepEqual(body,{username,email});data={proof,simulated:false,expiresIn:900};}
  else if(path.endsWith('/provision')){
   assert.deepEqual(body,{username,password,relayId,ownershipCode,email,emailProof:proof});
   if(!verified){status=409;data={error:{code:'EMAIL_VERIFICATION_REQUIRED',message:'Verify email first'}};}
   else data={sessionToken:'test-session',account:{id:'new-account',url:STAGING_CLOUD_URL,name:username,relayIds:[relayId]},claim:{relayId,deviceToken:'test-device'}};
  }else assert.fail('Unexpected separate sign-in or account-creation call: '+path);
  return new Response(JSON.stringify(data),{status});
 });
 const cloud=new DemoCloud(api);
 const result=await cloud.verifyRegistrationEmail(STAGING_CLOUD_URL,username,email);
 assert.equal(result.proof,proof);assert.equal(cloud.signedIn,false);
 await assert.rejects(cloud.provision(STAGING_CLOUD_URL,username,password,relayId,ownershipCode,email,result.proof),{code:'EMAIL_VERIFICATION_REQUIRED'});
 assert.equal(cloud.signedIn,false);
 verified=true;
 await cloud.provision(STAGING_CLOUD_URL,username,password,relayId,ownershipCode,email,result.proof);
 assert.equal(cloud.signedIn,true);assert.equal(cloud.owned(relayId),true);
 assert.deepEqual(calls.map(c=>c.path),['/api/v1/registration-email','/api/v1/provision','/api/v1/provision']);
});
