import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeDetector,encodeDetector,tankRangeConfig,defaults} from '../src/detector.js';
const active=encodeDetector({...defaults,end:800,quality:20});
test('tank depth sets radar end with two-inch margin and preserves other tuning',()=>{
 for(const [empty,end] of [[254,305],[381,432],[609.6,661],[914.4,966],[3049,3100]]){
  const c=decodeDetector(tankRangeConfig(active,empty));
  assert.equal(c.end,end);
  assert.deepEqual({...c,end:800},decodeDetector(active));
 }
});
test('range supports minimum span and rejects impossible or unsupported depths',()=>{
 assert.equal(decodeDetector(tankRangeConfig(active,40)).end,100);
 for(const v of [NaN,0,-1,30,3050,4000])assert.throws(()=>tankRangeConfig(active,v));
 const c=encodeDetector({...defaults,start:80,end:800});
 assert.equal(decodeDetector(tankRangeConfig(c,81)).end,132);
});
test('unchanged range is idempotent; special calibration is never changed automatically',()=>{
 const s=tankRangeConfig(active,254);assert.equal(tankRangeConfig(s,254),s);
 for(const special of [{method:2},{leak:1}]){
  const c=encodeDetector({...defaults,...special,end:800});
  assert.throws(()=>tankRangeConfig(c,254),/manual range adjustment/);
 }
});
