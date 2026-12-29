import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationProgress,operationEstimate} from '../src/operation-progress.js';
test('estimates use full sensor broadcast cadence, action complexity and transport overhead',()=>{
 const legacy=operationEstimate({operation:'capture',connectionSeconds:35});
 const fast=operationEstimate({operation:'capture',connectionSeconds:2});
 const relay=operationEstimate({operation:'capture',connectionSeconds:2,throughRelay:true});
 assert(legacy[0]>fast[0]);assert(relay[0]>fast[0]);
 assert(operationEstimate({operation:'capture',count:10,curve:true})[1]>legacy[1]);
 const fw=operationEstimate({operation:'firmwareSession',throughRelay:true,firmwareMode:'install'});
 assert(fw[1]>=600&&fw[2]>=240);
});
test('one weighted bar uses actual phase boundaries and never fills from time alone',()=>{
 let t=0;const p=createOperationProgress([40,20,10],{now:()=>t});
 assert.equal(p.snapshot().expected,70);assert.equal(p.snapshot().value,0);
 t=90000;const stalled=p.snapshot();assert(stalled.value<stalled.boundaries[0]);assert.equal(stalled.elapsed,90);
 p.phase(1);assert.equal(p.snapshot().value,stalled.boundaries[0]);p.fraction(.8);const mid=p.snapshot().value;
 p.fraction(.2);assert.equal(p.snapshot().value,mid);
 p.phase(2);assert(p.snapshot().value>=stalled.boundaries[1]);p.phase(0);t+=100000;
 assert(p.snapshot().value<100);p.complete();assert.equal(p.snapshot().value,100);
});
test('fast completion advances phases immediately rather than waiting for guessed durations',()=>{
 let t=100;const p=createOperationProgress([30,60,20],{now:()=>t});
 t+=1000;p.phase(1);assert.equal(p.snapshot().phase,1);
 t+=2000;p.phase(2);p.complete();assert.equal(p.snapshot().value,100);assert.equal(p.snapshot().elapsed,3);
});
test('failed connection freezes the single bar and labels failure instead of Finishing',()=>{
 let t=0;const p=createOperationProgress([53,45,15],{now:()=>t});
 t=1000;p.stop('Failed');const failed=p.snapshot();
 assert.equal(failed.phase,0);assert.equal(failed.phaseLabel,'Failed');
 assert.equal(failed.expected,113);assert(failed.value<2);assert.equal(failed.elapsed,1);
 t=20000;p.phase(2);p.complete();assert.deepEqual(p.snapshot(),failed);
});
test('firmware transfer bar uses actual measured percentages and does not advance with time',()=>{
 let t=0;const p=createOperationProgress([35,900,360],{now:()=>t});
 t=450000;p.measure('Uploading firmware',0);assert.equal(p.snapshot().value,0);assert.equal(p.snapshot().measured,true);
 p.measure('Uploading firmware',.12);assert.equal(p.snapshot().value,12);t+=300000;assert.equal(p.snapshot().value,12);
 p.measure('Uploading firmware',.52);assert.equal(p.snapshot().value,52);p.measure('Uploading firmware',.47);assert.equal(p.snapshot().value,52);
 p.measure('Uploading firmware',1);assert.equal(p.snapshot().value,100);p.phase(2);assert.equal(p.snapshot().measured,undefined);assert.equal(p.snapshot().phaseLabel,'Finishing');
 p.complete();assert.equal(p.snapshot().value,100);
});

test('single read on a 500 ms fixed-advertising sensor uses a short target, not a legacy window',()=>{
 assert.deepEqual(operationEstimate({operation:'capture',throughRelay:true,connectionSeconds:0.5,count:1}),[4,5,2]);
 assert.deepEqual(operationEstimate({operation:'capture',connectionSeconds:0.5,count:1}),[2,5,1]);
 assert(operationEstimate({operation:'capture',throughRelay:true,connectionSeconds:35,count:1})[0]>4);
 assert(operationEstimate({operation:'capture',throughRelay:true,connectionSeconds:0.5,count:10})[1]>5);
});

test('four-second sparse sensor estimates account for multiple advertising opportunities, not a legacy window',()=>{
 assert.deepEqual(operationEstimate({operation:'capture',connectionSeconds:4,throughRelay:true}),[10,8,4]);
 assert.deepEqual(operationEstimate({operation:'capture',connectionSeconds:4}),[7,5,2]);
 const removal=operationEstimate({operation:'releaseSensor',connectionSeconds:4,throughRelay:true});
 assert.equal(removal.reduce((a,b)=>a+b),53);
 assert(operationEstimate({operation:'capture',connectionSeconds:4,throughRelay:true,count:10})[1]>=25);
 assert(operationEstimate({operation:'firmwareSession',connectionSeconds:4,firmwareMode:'install',throughRelay:true})[1]>=900);
});
