import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flushDiagnosticRecords} from '../src/diagnostic-outbox.js';
test('queue keeps unconfirmed captures; scope change stops uploads',async()=>{
 const rows=[{key:'a',record:{captureId:'a'}},{key:'b',record:{captureId:'b'}}];let current=true;
 const removed=[],seen=[],outbox={list:async scope=>{assert.equal(scope,'ownerA');return rows;},remove:async k=>removed.push(k)};
 await flushDiagnosticRecords(outbox,'ownerA',()=>current,async r=>{seen.push(r.captureId);current=false;return {ok:true,id:'a'};});
 assert.deepEqual(seen,['a']);assert.deepEqual(removed,['a']);
 current=true;removed.length=0;
 await flushDiagnosticRecords(outbox,'ownerA',()=>current,async()=>({ok:true,id:'unmatched'}));
 assert.deepEqual(removed,[]);
});
