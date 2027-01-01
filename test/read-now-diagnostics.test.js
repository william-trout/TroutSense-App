import test from 'node:test';
import assert from 'node:assert/strict';
import {readNowDiagnostic,labelReadNowDiagnostic,labelReadNowSeries,readNowSeriesReference,readNowSeriesExport,diagnosticStorageKey,retainReadNowDiagnostic} from '../src/read-now-diagnostics.js';
import {encodeDetector,defaults} from '../src/detector.js';
const tank={id:'tank',name:'Gray Tank',fullMm:50,emptyMm:250};
const batch={seq:7,ts:1700000000000,filteredMm:100,config:encodeDetector(defaults),activeConfig:encodeDetector(defaults),revision:2,frames:Array.from({length:6},()=>({flags:0,peaks:[{mm:100,db:-12,selected:true},{mm:200,db:-14,selected:false}]})),curve:{seq:7,matchesSnapshot:true,flags:0,points:[{mm:100,magnitude:300,subsweep:0,profile:1}]},batteryPct:0,temperatureC:20,voltageV:2.5,telemetryFresh:true};
test('Read Now exports the exact sequence, all peaks, curve, settings, time and geometry',()=>{
 const r=readNowDiagnostic(tank,'AA:BB:CC:DD:EE:FF',batch,{transport:'relay',previous:{observedAt:1699999999000,distanceMm:110}});
 assert.equal(r.source,'read-now');assert.equal(r.transport,'relay');assert.equal(r.reportedFillHeightPct,75);
 assert.equal(r.capturedReadings,1);assert.equal(r.batches[0].seq,batch.seq);
 assert.equal(r.batches[0].frames.length,6);assert.deepEqual(r.batches[0].frames[0].peaks.map(({inches,...x})=>x),batch.frames[0].peaks);
 assert.deepEqual(r.batches[0].curve,batch.curve);assert.equal(r.batches[0].batteryPct,0);
 assert.equal(r.previousReading.fillHeightPct,70);assert.equal(r.tankGeometry.emptyMm,250);
 assert.equal(r.batches[0].detectorSettings.end,defaults.end);
 assert.equal(r.capturedAt,new Date(batch.ts).toISOString());
 assert.equal(readNowDiagnostic(tank,'sensor',batch,{previous:{observedAt:batch.ts,distanceMm:100}}).previousReading,null);
});
test('mismatched or missing curves never masquerade as the captured radar batch',()=>{
 const a=readNowDiagnostic(tank,'sensor',{...batch,curve:{...batch.curve,seq:8}});
 assert.equal(a.batches[0].curve,undefined);assert.match(a.batches[0].curveError,/different sequence/);
 const b=readNowDiagnostic(tank,'sensor',{...batch,curve:undefined,config:'invalid',filteredMm:null});
 assert.equal(b.reportedFillHeightPct,null);assert.equal(b.batches[0].filteredIn,null);
 assert.equal(b.batches[0].detectorSettings,null);assert.match(b.batches[0].curveError,/not returned/);
});
test('estimate is optional independent metadata, including zero, and never alters the reading',()=>{
 const record=readNowDiagnostic(tank,'sensor',batch),labeled=labelReadNowDiagnostic(record,'35',' draining ');
 assert.equal(labeled.reference.estimatedFillHeightPct,35);assert.equal(labeled.reference.estimatedSurfaceDistanceMm,180);
 assert.equal(labeled.reference.notes,'draining');assert.equal(labeled.reportedFillHeightPct,75);
 assert.deepEqual(labeled.batches,record.batches);assert.equal(record.reference,null);
 assert.equal(labelReadNowDiagnostic(record,'0').reference.estimatedSurfaceDistanceMm,250);
 assert.equal(labelReadNowDiagnostic(record,'100').reference.estimatedSurfaceDistanceMm,50);
 assert.equal(labelReadNowDiagnostic(record,'').reference.estimatedSurfaceDistanceMm,null);
 for(const v of ['-1','101','abc','Infinity'])assert.throws(()=>labelReadNowDiagnostic(record,v),/0 to 100/);
});
test('retains latest capture per owner, tank and sensor with bounded storage',()=>{
 const a=diagnosticStorageKey('owner','tank','AA'),b=diagnosticStorageKey('other','tank','AA'),c=diagnosticStorageKey('owner','tank','BB');
 assert.notEqual(a,b);assert.notEqual(a,c);assert.equal(a,diagnosticStorageKey('owner','tank','aa'));
 let rows=retainReadNowDiagnostic({},a,{seq:1});rows=retainReadNowDiagnostic(rows,b,{seq:2});
 rows=retainReadNowDiagnostic(rows,a,{seq:3});assert.equal(rows[a].seq,3);assert.equal(Object.keys(rows).length,2);
 rows=retainReadNowDiagnostic(rows,c,{seq:4},2);assert.deepEqual(Object.keys(rows),[a,c]);
});
test('six matching frames retained independently; stale and duplicate curves excluded',()=>{
 const curves=Array.from({length:6},(_,frame)=>({...batch.curve,frame,format:2,points:[{...batch.curve.points[0],magnitude:frame+20}]}));
 const r=readNowDiagnostic(tank,'AABBCCDDEEFF',{...batch,curves,curve:curves[5]});
 assert.equal(r.batches[0].curves.length,6);
 assert.equal(r.batches[0].curve,undefined);
 assert.deepEqual(r.batches[0].curves.map(c=>c.points[0].magnitude),[20,21,22,23,24,25]);
 const stale=readNowDiagnostic(tank,'AABBCCDDEEFF',{...batch,curves:[{...curves[0],seq:8},curves[1],curves[1]]});
 assert.deepEqual(stale.batches[0].curves.map(c=>c.frame),[1]);
 assert.match(stale.batches[0].curveError,/unavailable/);
});

test('one estimate and notes label every batch without changing any of the 120 curves',()=>{
 const records=Array.from({length:20},(_,i)=>{
  const seq=i+1,curves=Array.from({length:6},(_,frame)=>({...batch.curve,seq,frame,format:2,points:[{...batch.curve.points[0],magnitude:seq*10+frame}]}));
  return readNowDiagnostic(tank,'AABBCCDDEEFF',{...batch,seq,ts:batch.ts+i,filteredMm:100+i,curves,curve:curves[5]},{readNowId:'series',batchIndex:i+1,batchTotal:20});
 });
 const series={id:'series',requested:20,records};
 const labeled=labelReadNowSeries(series,'35.5','  stable tank  ');
 assert.equal(readNowSeriesReference(labeled).estimatedFillHeightPct,35.5);
 assert.equal(readNowSeriesExport(labeled).records.length,20);
 assert.equal(labeled.records.reduce((n,r)=>n+r.batches[0].curves.length,0),120);
 for(let i=0;i<records.length;i++){
  const {reference,...actual}=labeled.records[i],{reference:original,...expected}=records[i];
  assert.deepEqual(actual,expected);assert.equal(original,null);
  assert.equal(reference.estimatedFillHeightPct,35.5);assert.equal(reference.estimatedSurfaceDistanceMm,179);assert.equal(reference.notes,'stable tank');
 }
 const updated=labelReadNowSeries(labeled,'0','empty');
 assert(updated.records.every(r=>r.reference.estimatedFillHeightPct===0&&r.reference.notes==='empty'));
 const cleared=labelReadNowSeries(updated,'','');
 assert(cleared.records.every(r=>r.reference.estimatedFillHeightPct===null&&r.reference.notes===''));
 assert.throws(()=>labelReadNowSeries(series,'101'),/0 to 100/);
 const partial={...series,records:[labelReadNowDiagnostic(records[0],'70','legacy'),records[1]]};
 assert.equal(readNowSeriesReference(partial).estimatedFillHeightPct,70);
 assert(labelReadNowSeries(partial,'70','legacy').records.every(r=>r.reference.estimatedFillHeightPct===70));
});
