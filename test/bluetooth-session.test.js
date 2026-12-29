import test from 'node:test';
import assert from 'node:assert/strict';
import {bluetoothAction,bluetoothBusy,configureBluetoothSessions} from '../src/bluetooth-session.js';
test('native or relay failure is presented before cleanup and freezes progress',async()=>{
 let scope,updates=[],dismissed=false;
 configureBluetoothSessions(s=>{scope=s;s.update=(message,timing)=>updates.push({message,timing});return()=>{dismissed=true;assert(scope.failed);assert.equal(scope.progress.snapshot().phaseLabel,'Failed');};},()=>{});
 await assert.rejects(bluetoothAction('Remove Tank','sensor',async()=>{throw Object.assign(Error('Sensor connection window timed out'),{name:'AbortError'});},{operation:'releaseSensor',throughRelay:true,expectedSeconds:4}),/timed out/);
 assert.equal(updates.at(-1).message,'Sensor connection window timed out');assert.equal(updates.at(-1).timing.phase,'failed');assert(dismissed);assert(!bluetoothBusy());
});
test('explicit cancel dismisses immediately but waits for transport cleanup to release lease',async()=>{
 let cancel,scope,resolveTask;
 configureBluetoothSessions((s,c)=>{scope=s;cancel=c;return()=>{};},()=>{});
 const operation=bluetoothAction('Read Now','sensor',()=>new Promise(r=>resolveTask=r),{operation:'capture',expectedSeconds:4});
 await Promise.resolve();cancel();
 await assert.rejects(operation,/cancelled/);
 assert(scope.signal.aborted);assert(!scope.failed);assert(bluetoothBusy());
 resolveTask();await new Promise(r=>setImmediate(r));assert(!bluetoothBusy());
});
