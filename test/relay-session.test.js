import test from 'node:test';
import assert from 'node:assert/strict';
import {relaySessionCommands,withRelayRequestTimeout} from '../src/relay-session.js';
function fixture({poll=()=>({job:{id:'job',state:'done',result:{ok:true,data:'beef'}}}),cancelled=()=>false}={}){
 let at=0;const posts=[],reports=[],polls=[];
 const cloud={active:'owner',sensorExchange:async(id,body)=>{posts.push(body.action);return {jobId:'job'};},sensorExchangeState:async()=>{polls.push(1);return poll();}};
 const transport=relaySessionCommands({cloud,relayId:'relay',mac:'AA:BB:CC:DD:EE:FF',session:'session',owner:'owner',cancelled,report:m=>reports.push(m),now:()=>at,sleep:ms=>{at+=ms;},request:fn=>fn(null)});
 return {transport,posts,polls,reports};
}
test('open returns the authenticated status; close only enqueues and never polls',async()=>{
 const f=fixture();assert.equal(await f.transport.command('open'),'beef');await f.transport.close();
 assert.deepEqual(f.posts,['open','close']);assert.equal(f.polls.length,1);
});
test('a failed Bluetooth open does not hide its timeout behind a second polling period',async()=>{
 const f=fixture({poll:()=>({job:{id:'job',state:'pending'}})});
 await assert.rejects(f.transport.command('open'),/did not connect.*timeout/);
 const before=f.polls.length;await f.transport.close();
 assert.equal(f.polls.length,before);assert.deepEqual(f.posts,['open','close']);
});
test('transient Cloud error is shown and retried, but repeated errors surface promptly',async()=>{
 const error=Object.assign(Error('Browser network or CORS error.'),{status:503});
 const f=fixture({poll:()=>{throw error;}});
 await assert.rejects(f.transport.command('open'),/Browser network or CORS/);
 assert.equal(f.polls.length,3);assert.match(f.reports[0],/Cloud connection interrupted/);
});
test('cancel before opening never sends an unnecessary close request',async()=>{
 const f=fixture({cancelled:()=>true});await assert.rejects(f.transport.command('open'),{name:'AbortError'});
 await f.transport.close();assert.deepEqual(f.posts,[]);assert.equal(f.polls.length,0);
});
test('an unresponsive browser request has a real deadline',async()=>{
 let signal;await assert.rejects(withRelayRequestTimeout(s=>{signal=s;return new Promise(()=>{});},5),/Cloud request timed out/);assert.equal(signal.aborted,true);
});

function busyFixture(job,{approved=true,race=false}={}){
 let posts=[],prompts=0,polls=0;
 const cloud={active:'owner',sensorExchange:async(id,body)=>{
  posts.push(body);
  if(posts.length===1||race&&body.action==='open')throw Object.assign(Error('Another sensor session is active'),{code:'RELAY_BUSY',status:409});
  return {jobId:'new'};
 },sensorExchangeState:async()=>({job:++polls===1?job:{id:'new',state:'done',result:{ok:true,data:'beef'}}})};
 const transport=relaySessionCommands({cloud,relayId:'r',mac:'AABBCCDDEEFF',session:'new-session',owner:'owner',now:()=>1000,request:fn=>fn(),confirmRecovery:()=>{prompts++;return approved;}});
 return {transport,posts,prompts:()=>prompts};
}
test('legacy ownership session recovers only the exact completed job with explicit permission',async()=>{
 const f=busyFixture({id:'previous',state:'done',result:{ok:true}});
 assert.equal(await f.transport.command('open'),'beef');
 await f.transport.close();
 assert.equal(f.prompts(),1);
 assert.deepEqual(f.posts.map(x=>[x.action,x.recoverJobId]),[['open',undefined],['open','previous'],['close',undefined]]);
});
test('legacy ownership session never displaces pending work or closes a competing session',async()=>{
 const f=busyFixture({id:'upload',action:'control-upload',state:'pending',expiresAt:6000});
 await assert.rejects(f.transport.command('open'),/still active.*5 seconds/);
 await f.transport.close();assert.equal(f.prompts(),0);assert.equal(f.posts.length,1);
});
test('declining recovery and a raced recovery cannot close another session',async()=>{
 for(const opts of [{approved:false},{race:true}]){
  const f=busyFixture({id:'previous',state:'done',result:{ok:true}},opts);
  await assert.rejects(f.transport.command('open'));
  await f.transport.close();assert(!f.posts.some(x=>x.action==='close'));
 }
});
