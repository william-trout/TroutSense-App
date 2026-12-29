import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverableOperation,recordOperation,matchesRecoveredJob,canCancelRecoveredJob,recoveredProgress} from '../src/operation-recovery.js';
const scope={title:'Remove Tank',operation:'releaseSensor',device:'sensor',throughRelay:true,startedAt:1000,cancelLocked:true,failed:false,
 progress:{snapshot:()=>({expected:53,elapsed:8,value:17,phase:0,boundaries:[19,53]})},
 relayJob:{relayId:'R',mac:'D4:C2:D1:51:CB:2C',jobId:'J',session:'S',action:'exchange',standalone:false,payload:'never persist this'}};
const job={id:'J',sensorMac:'D4C2D151CB2C',session:'S',action:'exchange',state:'pending',result:{code:'WRITE'}};
test('only presentation and exact existing job locator persist; destructive operation stays locked',()=>{
 const r=recordOperation(scope,'owner');assert(recoverableOperation(r,2000));
 assert(!JSON.stringify(r).includes('never persist'));assert(matchesRecoveredJob(r.relayJob,job));
 assert(!canCancelRecoveredJob(r,job));assert(!matchesRecoveredJob(r.relayJob,{...job,id:'OTHER'}));
 assert(!canCancelRecoveredJob({...r,cancelLocked:false},{...job,session:'other'}));
 assert(canCancelRecoveredJob({...r,cancelLocked:false},job));
});
test('recovered progress does not claim a multi-step removal succeeded from a single relay step',()=>{
 const r=recordOperation(scope,'owner');const p=recoveredProgress(r,job,10000);
 assert.equal(p.phase,1);assert(p.value<100);assert.equal(p.elapsed,9);assert(!p.terminal);
 const complete=recoveredProgress(r,{...job,state:'done',result:{ok:true}},10000);
 assert.equal(complete.phaseLabel,'Relay step complete');assert(complete.value<100);
 assert.equal(recoveredProgress(r,null,10000).phaseLabel,'Interrupted');
});
test('an exact standalone relay job can report confirmed completion',()=>{
 const r=recordOperation({...scope,relayJob:{...scope.relayJob,standalone:true}},'owner');
 assert.equal(recoveredProgress(r,{...job,state:'done',result:{ok:true}},10000).value,100);
 assert.equal(recoveredProgress(r,{...job,state:'done',result:{ok:false}},10000).phaseLabel,'Failed');
});
test('restored error is actionable while credentials remain out of history',()=>{
 const r=recordOperation({...scope,failed:true,failureMessage:'Sensor connection window timed out'},'owner');
 assert.equal(r.error,'Sensor connection window timed out');
 assert.equal(recoveredProgress(r,null,10000).phaseLabel,'Failed');
 const secret=recordOperation({...scope,failed:true,failureMessage:'Invalid ownership code ABCD-EFGH'},'owner');
 assert(!JSON.stringify(secret).includes('ABCD-EFGH'));
});
