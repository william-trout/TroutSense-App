import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LiveDemoApi,STAGING_CLOUD_URL} from '../src/live-demo-api.js';
import {DemoCloud} from '../src/demo-cloud.js';
test('Live Demo adapter is staging-only, asynchronous, cookie-free and logs no credentials',async()=>{
 const calls=[];
 const api=new LiveDemoApi(async(url,options)=>{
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
