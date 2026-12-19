import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeTankOperation,enqueueTankOperation} from '../src/account-sync.js';
const a={id:'a',sensorMac:'AA',name:'a',alert:{enabled:true}},b={...a,id:'b',sensorMac:'BB'};
test('standalone tank changes preserve unrelated settings',()=>{
 assert.deepEqual(mergeTankOperation([b],{id:'a',base:null,value:a}).tanks,[b,a]);
 assert.deepEqual(mergeTankOperation([a,b],{id:'a',base:a,value:null}).tanks,[b]);
});
test('reject stale edits and duplicate MAC',()=>{
 assert.equal(mergeTankOperation([{...a,name:'other phone'}],{id:'a',base:a,value:null}).conflict,true);
 assert.equal(mergeTankOperation([a],{id:'b',base:null,value:{...b,sensorMac:'AA'}}).conflict,true);
});
test('queued edits retain original baseline and retries are idempotent',()=>{
 const updated={...a,name:'changed'},q=enqueueTankOperation([],a.id,a,updated);
 assert.deepEqual(enqueueTankOperation(q,a.id,updated,null),[{id:a.id,base:a,value:null}]);
 assert.equal(mergeTankOperation([updated],q[0]).changed,false);
});
