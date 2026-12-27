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
test('cancel closes without starting or polling an additional connection',async()=>{
 const f=fixture({cancelled:()=>true});await assert.rejects(f.transport.command('open'),{name:'AbortError'});
 await f.transport.close();assert.deepEqual(f.posts,['close']);assert.equal(f.polls.length,0);
});
test('an unresponsive browser request has a real deadline',async()=>{
 let signal;await assert.rejects(withRelayRequestTimeout(s=>{signal=s;return new Promise(()=>{});},5),/Cloud request timed out/);assert.equal(signal.aborted,true);
});
