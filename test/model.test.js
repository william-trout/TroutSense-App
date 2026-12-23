import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeBTHome,decodeSnapshot,decodeCurvePage,configBytes} from '../src/protocol.js';
import {DEFAULT_ALERT,level,evaluate,sameBurst,resetAlertState,alertCooldownRemaining} from '../src/model.js';
const bytes=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
test('current XM126 payload and negative temperature',()=>{const r=decodeBTHome(bytes('40000701640218fc0cb80b40640055e8030000'));assert.equal(r.packetId,7);assert.equal(r.distanceMm,100);assert.equal(r.temperatureC,-10);assert.equal(r.voltageV,3);assert.equal(r.firmwareLiters,1);});
test('invalid radar is not empty and unknown/truncated packets fail',()=>{assert.equal(decodeBTHome(bytes('40000701640200000cb80b')).distanceMm,null);assert.throws(()=>decodeBTHome(bytes('40000701640200000cb80b40ff')));});
const tank={id:'one',name:'Gray',fullMm:25,emptyMm:250,capacityLiters:100,alert:{...DEFAULT_ALERT,enabled:true,confirm:3}};
test('new alert settings confirm on the first valid threshold reading',()=>{assert.equal(DEFAULT_ALERT.confirm,1);const t={...tank,alert:{...DEFAULT_ALERT,enabled:true}};const now=Date.now();assert.equal(evaluate(t,{distanceMm:50,observedAt:now},{},now,true).event,'initial');});
test('calibration and alert confirmation/repeat/clear',()=>{const now=Date.now(),r={distanceMm:50,observedAt:now,packetId:1,fingerprint:'01'};assert.equal(level(tank,{distanceMm:null}),null);assert.equal(level(tank,{distanceMm:250}),0);assert.equal(level(tank,{distanceMm:25}),100);let s={};for(let i=0;i<3;i++){const x=evaluate(tank,r,s,now+i*5000,true);s=x.state;assert.equal(x.event,i===2?'initial':null);}assert.equal(evaluate(tank,{...r,observedAt:now+3610000},s,now+3610000,true).event,'repeat');assert.equal(evaluate(tank,r,s,now+3610000,false).event,null);assert.equal(evaluate(tank,{...r,distanceMm:200},s,now+20000).state.active,false);assert.equal(sameBurst(r,{...r,observedAt:now+1000}),true);});
test('diagnostic layout',()=>{let d=new DataView(new ArrayBuffer(300));d.setUint32(0,7,true);d.setUint8(4,2);d.setUint8(5,1);d.setUint16(6,100,true);d.setUint8(8,1);d.setUint8(9,0);d.setUint16(12,1234,true);d.setInt16(14,-123,true);d.setUint32(296,7,true);assert.equal(decodeSnapshot(d).frames[0].peaks[0].mm,123.4);assert.equal(decodeSnapshot(d).frames[0].peaks[0].db,-1.23);});
test('curve page and detector config',()=>{let d=new DataView(new ArrayBuffer(18));d.setUint32(0,1,true);d.setUint16(4,1,true);d.setUint16(8,1,true);d.setUint8(11,1);d.setInt16(12,-10,true);assert.equal(decodeCurvePage(d).points[0].mm,-10);assert.equal(configBytes('1e001c0c0100010103010000ac0de8036400000032000000').length,24);});

test('per-tank cooldown remains enforced when a level clears and re-triggers',()=>{
 const t={...tank,alert:{...tank.alert,confirm:1,repeatMinutes:60}};
 const start=100000000,at=(minute,distanceMm,state)=>evaluate(t,{distanceMm,observedAt:start+minute*60000},state,start+minute*60000,true);
 let x=at(0,50,{});assert.equal(x.event,'initial');assert.equal(x.state.lastSent,start);
 x=at(10,240,x.state);assert.equal(x.state.active,false);assert.equal(x.state.lastSent,start);assert.equal(x.event,null);
 x=at(20,50,x.state);assert.equal(x.state.active,true);assert.equal(x.state.pendingInitial,true);assert.equal(x.event,null);
 x=at(59,50,x.state);assert.equal(x.event,null);
 x=at(60,50,x.state);assert.equal(x.event,'initial');assert.equal(x.state.lastSent,start+60*60000);
 x=at(119,50,x.state);assert.equal(x.event,null);
 x=at(120,50,x.state);assert.equal(x.event,'repeat');
});
test('a disabled or reconfigured alert retains its last send time',()=>{
 const t={...tank,alert:{...tank.alert,confirm:1,repeatMinutes:60}};
 const start=100000000,reading={distanceMm:50,observedAt:start};
 const first=evaluate(t,reading,{},start);
 const disabled=evaluate({...t,alert:{...t.alert,enabled:false}},reading,first.state,start+1000);
 assert.equal(disabled.state.lastSent,start);
 const restart=resetAlertState(first.state);
 assert.equal(restart.lastSent,start);
 assert.equal(evaluate(t,{...reading,observedAt:start+3000},restart,start+3000).event,null);
 assert.equal(alertCooldownRemaining(t,restart,start+3000),3597000);
 assert.equal(evaluate(t,{...reading,observedAt:start+3600000},restart,start+3600000).event,'initial');
});
test('a cleared tank does not send a reminder even when its cooldown ends',()=>{
 const t={...tank,alert:{...tank.alert,confirm:1,repeatMinutes:60}};
 const start=100000000,first=evaluate(t,{distanceMm:50,observedAt:start},{},start);
 const clear=evaluate(t,{distanceMm:240,observedAt:start+60000},first.state,start+60000);
 assert.equal(evaluate(t,{distanceMm:240,observedAt:start+3600000},clear.state,start+3600000).event,null);
});

test('read now telemetry is valid only for matching radar sequence and complete measurements',async()=>{
 const {decodeReadNowTelemetry}=await import('../src/protocol.js');
 const d=new DataView(new ArrayBuffer(10));d.setUint32(0,7,true);d.setUint8(4,3);d.setUint8(5,0);d.setUint16(6,1800,true);d.setInt16(8,-525,true);
 assert.deepEqual(decodeReadNowTelemetry(d,7),{batteryPct:0,voltageV:1.8,temperatureC:-5.25,telemetryFresh:true});
 assert.throws(()=>decodeReadNowTelemetry(d,8));d.setUint8(4,1);assert.throws(()=>decodeReadNowTelemetry(d,7));
});
