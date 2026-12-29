import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const ble=readFileSync(new URL('../src/ble.js',import.meta.url),'utf8');
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const capture=ble.slice(ble.indexOf('export async function capture('),ble.indexOf('export async function readDetector(')).replace('export ','');
function fixture({supported=true,respond=true}={}){
 let clock=1000,seq=41,writes=0;const batches=[],statuses=[];
 const GATT={snapshot:'snapshot'};
 const io={read:async()=>({seq}),requestMeasurement:async()=>{writes++;if(supported&&respond)seq++;return supported;}};
 const context=vm.createContext({GATT,Date:{now:()=>clock},decodeSnapshot:x=>x,readCfg:async()=>({}),sleep:async ms=>{clock+=ms;},diagSession:async(id,fn,onStatus)=>{onStatus('Connecting');return fn(io);}});
 vm.runInContext(capture,context);
 return {batches,statuses,writes:()=>writes,run:()=>context.capture('sensor',{count:3,onBatch:b=>batches.push(b.seq),onStatus:s=>statuses.push(s)})};
}
test('opening diagnostics starts a capture, but restoring only reconnects to existing relay work and never replays a direct capture',()=>{assert.match(app,/diagDialog'\)\.showModal\(\);if\(relayMode\(\)\)\{rememberRelayDiagnostic\(\);void run\(\(\)=>captureRelayDiagnostics\(true,!restoring\)\);\}else if\(!restoring\)void run\(capture\)/);assert.match(app,/startIfMissing:startIfMissing&&!history\.get\(t\.id\)\.length/);});
test('requests each fresh measurement; never counts old snapshot',async()=>{const f=fixture();assert.equal((await f.run()).count,3);assert.deepEqual(f.batches,[42,43,44]);assert.equal(f.writes(),3);assert.match(f.statuses.join(' '),/Requesting fresh/);});
test('unsupported firmware fails promptly rather than waiting for scheduled measurements',async()=>{const f=fixture({supported:false});await assert.rejects(f.run(),/does not support on-demand/);assert.equal(f.writes(),1);assert.deepEqual(f.batches,[]);});
test('unresponsive radar retries are bounded and old data is not counted',async()=>{const f=fixture({respond:false});assert.equal((await f.run()).timedOut,true);assert.equal(f.writes(),4);assert.deepEqual(f.batches,[]);});
