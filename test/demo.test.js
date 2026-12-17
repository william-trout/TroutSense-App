import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo,advanceDemo,DEMO_MINUTES_PER_STEP} from '../src/demo.js';
import {level,validTank} from '../src/model.js';
test('demo starts with isolated valid tanks and directional readings',()=>{const a=createDemo(100000000),b=createDemo(100000000);assert.equal(a.tanks.length,3);assert.ok(a.tanks.every(validTank));const before=a.tanks.map(t=>level(t,a.readings[t.id]));advanceDemo(a);const after=a.tanks.map(t=>level(t,a.readings[t.id]));assert.ok(after[0]<before[0]);assert.ok(after[1]>before[1]);assert.ok(after[2]>before[2]);assert.equal(b.step,0);assert.equal(a.now-a.start,DEMO_MINUTES_PER_STEP*60000);assert.ok(Object.values(a.readings).every(r=>r.source==='Simulated'&&Number.isFinite(r.temperatureC)&&r.batteryPct<=100));});
test('all demo tanks trigger, repeat and clear using the actual alert engine',()=>{const d=createDemo(100000000),events=new Set();for(let i=0;i<100;i++){advanceDemo(d);for(const e of d.events)events.add(e.tank+':'+e.kind);}for(const t of d.tanks)for(const kind of ['initial','repeat','cleared'])assert.ok(events.has(t.name+':'+kind),t.name+':'+kind);});

test('simulated alerts never recur sooner than each tank minimum interval',()=>{
 const d=createDemo(100000000),last=new Map();
 for(let i=0;i<200;i++){
  advanceDemo(d);
  for(const e of d.events.filter(e=>e.minute===d.step*DEMO_MINUTES_PER_STEP&&e.kind!=='cleared')){
   if(last.has(e.tank))assert.ok(e.minute-last.get(e.tank)>=60,e.tank+' at '+e.minute+' after '+last.get(e.tank));
   last.set(e.tank,e.minute);
  }
 }
 assert.equal(last.size,3);
});
