import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudMonitor} from '../src/cloud-monitor.js';
const token='a'.repeat(64),other='b'.repeat(64),url='https://cloud.example.test';
test('read-only monitoring survives app restart and sign-out, and revocation clears saved access',async()=>{
 let saved=null,revoked=false,n=0;
 const store={load:async()=>saved,save:async t=>{saved=t;},clear:async()=>{saved=null;}};
 const api={request:async r=>{assert.equal(r.path,'/api/v1/monitoring');assert.equal(r.bearer,token);if(r.method==='DELETE'){revoked=true;return {status:200,body:{ok:true}};}return revoked?{status:401,body:{error:{code:'MONITOR_REVOKED'}}}:{status:200,body:{accountId:'owner',configuration:{tanks:[],revision:0},readings:{},relays:[]}};}};
 const cloud={active:'owner',grantMonitoring:async()=>{n++;return {monitorToken:token,accountId:'owner'};}};
 const first=new CloudMonitor(api,url,store);await first.ensure(cloud,'id');assert.equal(saved,token);
 await first.ensure(cloud,'id');assert.equal(n,1);
 cloud.active=null;
 const reopened=new CloudMonitor(api,url,store);assert.equal((await reopened.snapshot()).accountId,'owner');
 await reopened.clear(true);assert(revoked);assert.equal(saved,null);assert.equal(await reopened.snapshot(),null);
 saved=token;const rejected=new CloudMonitor(api,url,store);await assert.rejects(rejected.snapshot(),e=>e.code==='MONITOR_REVOKED');assert.equal(saved,null);
});
test('switching accounts revokes old monitoring before issuing another credential',async()=>{
 let saved=token;const calls=[];
 const store={load:async()=>saved,save:async t=>{saved=t;},clear:async()=>{saved=null;}};
 const api={request:async req=>{calls.push(req.method);return {status:200,body:{accountId:'old',configuration:{tanks:[]},readings:{},relays:[]}};}};
 const cloud={active:'new',grantMonitoring:async()=>({accountId:'new',monitorToken:other})};
 const monitor=new CloudMonitor(api,url,store);await monitor.ensure(cloud,'id');assert.deepEqual(calls,['GET','DELETE']);assert.equal(saved,other);assert.equal(monitor.owner,'new');
});
