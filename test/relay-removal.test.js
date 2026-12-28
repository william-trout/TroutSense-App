import test from 'node:test';
import assert from 'node:assert/strict';
import {removeRelaySensor} from '../src/relay-removal.js';
import {bluetoothAction,bluetoothBusy,configureBluetoothSessions} from '../src/bluetooth-session.js';

function setup({pending=false,confirmed=false,confirmFails=false,owns=true}={}){
 const events=[],messages=[];let stop,visible=false,canCancel=true;
 configureBluetoothSessions((scope,cancel)=>{
  stop=cancel;visible=true;scope.update=m=>messages.push(m);scope.setCancelEnabled=x=>{canCancel=x;events.push('lock');};
  return ()=>{visible=false;};
 },()=>{});
 const auth={owns:()=>owns,syncAccount:async()=>{events.push('sync');owns=true;},factoryConfirmed:()=>confirmed,factoryResetPending:()=>pending,
  factoryReset:async(_,io,{beforeReset})=>{events.push('authorize');beforeReset();assert.equal(canCancel,false);events.push('reset');pending=true;},
  confirmFactoryReset:async()=>{events.push('verify');if(confirmFails)throw Error('Reset not confirmed');confirmed=true;},
  release:async()=>{assert(confirmed);assert.equal(canCancel,false);events.push('release');}};
 function start({hold,holdVerification}={}){
  return bluetoothAction('Remove Tank','sensor',scope=>removeRelaySensor({scope,auth,mac:'sensor',
   withSession:async(fn,verifying)=>{events.push(verifying?'reconnect':'connect');if(hold&&!verifying)await hold;if(holdVerification&&verifying)await holdVerification;try{scope.ready();await fn({});}finally{events.push('close');}},
   wait:async ms=>{assert.equal(ms,5000);events.push('reboot');},
   finish:async()=>{assert.equal(visible,true);events.push('remove config');}
  }),{operation:'releaseSensor',throughRelay:true});
 }
 return {events,messages,start,stop:()=>stop(),visible:()=>visible,canCancel:()=>canCancel};
}

test('removal opens shared dialog for reset, reboot, verification and cloud configuration',async()=>{
 const s=setup({owns:false});
 const p=s.start();assert(s.visible());assert(s.canCancel());
 await p;
 assert.deepEqual(s.events,['sync','connect','authorize','lock','reset','close','reboot','reconnect','verify','close','lock','release','remove config']);
 for(const stage of ['Checking sensor ownership','Sending factory reset','Waiting for sensor factory reboot','Reconnecting','Releasing sensor ownership and tank configuration in Cloud','Removing tank from Cloud'])assert(s.messages.some(m=>m.includes(stage)),stage);
 assert.equal(s.visible(),false);assert.equal(bluetoothBusy(),false);
});
test('cancel while connecting dismisses immediately and prevents destructive operations',async()=>{
 let resume;const hold=new Promise(r=>{resume=r;});
 const s=setup();const p=s.start({hold});await Promise.resolve();
 s.stop();assert.equal(s.visible(),false);await assert.rejects(p,{name:'AbortError'});
 assert(bluetoothBusy());resume();await new Promise(r=>setImmediate(r));
 assert.equal(bluetoothBusy(),false);assert(!s.events.includes('reset'));assert(!s.events.includes('release'));assert(!s.events.includes('remove config'));
});
test('retry after reset checks the reboot without resetting a second time',async()=>{
 const s=setup({pending:true});await s.start();
 assert.deepEqual(s.events,['reconnect','verify','close','lock','release','remove config']);
});
test('failed reboot confirmation must not release ownership or remove configuration',async()=>{
 const s=setup({confirmFails:true});await assert.rejects(s.start(),/Reset not confirmed/);
 assert(!s.visible());assert(!s.events.includes('release'));assert(!s.events.includes('remove config'));
});
test('cancel is ignored after the reset was issued and verification is in progress',async()=>{
 let resume;const holdVerification=new Promise(r=>{resume=r;});
 const s=setup();const p=s.start({holdVerification});
 await new Promise(r=>setImmediate(r));
 assert(s.events.includes('reset'));assert(!s.canCancel());s.stop();assert(s.visible());
 resume();await p;assert(s.events.includes('remove config'));assert(!s.visible());
});

test('connection timeout identifies the failed removal stage',async()=>{
 const s=setup();await assert.rejects(bluetoothAction('Remove Tank','sensor',scope=>removeRelaySensor({
  scope,auth:{owns:()=>true,factoryConfirmed:()=>false,factoryResetPending:()=>false},mac:'sensor',
  withSession:async()=>{throw Object.assign(Error('Sensor connection window timed out'),{code:'BLE_TIMEOUT'});},finish:async()=>{assert.fail('must not remove')},
 })),/connecting to the sensor.*Check sensor power/);
});
