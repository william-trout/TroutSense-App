import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flushDiagnosticRecords,flushDiagnosticLabels} from '../src/diagnostic-outbox.js';
test('queue keeps unconfirmed captures; scope change stops uploads',async()=>{
 const rows=[{key:'a',record:{captureId:'a'}},{key:'b',record:{captureId:'b'}}];let current=true;
 const removed=[],seen=[],outbox={list:async scope=>{assert.equal(scope,'ownerA');return rows;},remove:async k=>removed.push(k)};
 await flushDiagnosticRecords(outbox,'ownerA',()=>current,async r=>{seen.push(r.captureId);current=false;return {ok:true,id:'a'};});
 assert.deepEqual(seen,['a']);assert.deepEqual(removed,['a']);
 current=true;removed.length=0;
 await flushDiagnosticRecords(outbox,'ownerA',()=>current,async()=>({ok:true,id:'unmatched'}));
 assert.deepEqual(removed,[]);
});

test('all twenty batch labels upload; unconfirmed labels remain available for retry',async()=>{
 const reference={estimatedFillHeightPct:35.5,notes:'known fill'};
 const rows=Array.from({length:20},(_,i)=>({id:'batch-'+i,reference,revision:'r1'}));
 const removed=[],seen=[],outbox={labels:async scope=>{assert.equal(scope,'ownerA');return rows.filter(r=>!removed.includes(r.id));},removeLabel:async entry=>removed.push(entry.id)};
 await flushDiagnosticLabels(outbox,'ownerA',()=>true,async (id,ref)=>{
  assert.deepEqual(ref,reference);seen.push(id);return {ok:true,id:id==='batch-7'?'wrong':id};
 });
 assert.equal(seen.length,8);assert.equal(removed.length,7);
 await flushDiagnosticLabels(outbox,'ownerA',()=>true,async (id,ref)=>{assert.deepEqual(ref,reference);return {ok:true,id};});
 assert.equal(removed.length,20);assert.equal(new Set(removed).size,20);
});
