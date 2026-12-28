import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
import {bluetoothAction,bluetoothBusy,configureBluetoothSessions} from '../src/bluetooth-session.js';
test('shared Cancel closes immediately, releases awaiting caller and suppresses a late operation',async()=>{
 let cancel,finish,dialog=false,disconnects=0,writes=0,reports=[];
 configureBluetoothSessions((scope,stop)=>{cancel=stop;dialog=true;scope.update=(m,t)=>reports.push([m,t]);return ()=>{dialog=false;};},()=>{});
 const p=bluetoothAction('Read Now','sensor',async scope=>{
  scope.onCancel(()=>disconnects++);
  await new Promise(r=>{finish=r;});
  scope.ready();
  await scope.guard(async()=>{writes++;})();
 });
 await Promise.resolve();
 assert.equal(dialog,true);assert.match(reports[0][0],/Waiting for sensor/);assert.ok(reports[0][1].deadline>Date.now());
 cancel();assert.equal(dialog,false);assert.equal(disconnects,1);
 await assert.rejects(p,{name:'AbortError'});
 assert.equal(bluetoothBusy(),true);await assert.rejects(bluetoothAction('Other','relay',async()=>{}),/previous operation/);
 finish();await new Promise(r=>setImmediate(r));
 assert.equal(writes,0);assert.equal(bluetoothBusy(),false);
});
test('successful shared session reports connected, closes, and returns the action result',async()=>{
 let visible=false,messages=[];
 configureBluetoothSessions((scope)=>{visible=true;scope.update=m=>messages.push(m);return ()=>{visible=false;};},()=>{});
 assert.equal(await bluetoothAction('Read Relay Diagnostics','relay',async scope=>{scope.ready();return 42;}),42);
 assert.match(messages[0],/Waiting for relay/);assert.match(messages[1],/^Connected/);assert.equal(visible,false);
});
test('diagnostic Close cancels immediately; late readings and errors cannot overwrite dashboard or partial capture',async()=>{
 const snippet=source.slice(source.indexOf('function stopDiagnosticCapture('),source.indexOf("$('cfg_start').oninput="));
 const dlg={open:true,close(){this.open=false;},addEventListener(){}},nodes={diagDialog:dlg,diagStop:{},closeDiag:{},diag:{},includeCurve:{checked:false}};
 let opts,finish;const messages=[],history=new Map();
 const ctx=vm.createContext({relayMode:()=>false,bluetoothScope:()=>null,diagBusy:false,manualReadBusy:false,diagSim:false,diagSensor:'sensor',diagTank:{id:'tank',name:'Tank'},captureRunning:false,captureStop:false,history,ble:{capture:(_,o)=>{opts=o;return new Promise(r=>{finish=r;});},isScanning:()=>false},scanActive:false,autoAttempted:false,$:id=>nodes[id],status:s=>messages.push(s),renderCapture(){},controls(){},renderTanks(){},updateScanButton(){},autoMonitor(){},run:fn=>fn()});
 vm.runInContext(snippet,ctx);
 const p=ctx.capture();opts.onBatch({seq:1},1);nodes.closeDiag.onclick();
 assert.equal(dlg.open,false);assert.equal(ctx.diagBusy,true);assert.equal(opts.cancelled(),true);
 opts.onStatus('Late status');opts.onBatch({seq:2},2);finish({stopped:true});await p;
 assert.equal(history.get('tank').length,1);assert.equal(ctx.diagBusy,false);assert.equal(messages.at(-1),'Capture cancelled. Partial data retained.');
});

test('production Bluetooth wrapper accepts a frozen module namespace',async()=>{
 const snippet=source.slice(source.indexOf('const actionTitles='),source.indexOf('const ble=demoMode?'));
 let calls=0;
 let relayRegistered=false;
 const ctx=vm.createContext({initialCoveragePending:false,relayMode:()=>relayRegistered,navigator:{userAgent:"Android",platform:"Linux",maxTouchPoints:1},expectedSensorConnectionSeconds:()=>35,realTransport:Object.freeze({native:false,configureSensorAuthorization:()=>++calls,readDetector:async()=>42}),bluetoothAction:(_title,_device,fn)=>fn({ready(){}})});
 vm.runInContext(snippet,ctx);
 assert.equal(vm.runInContext('realBle.native',ctx),false);
 assert.equal(vm.runInContext('realBle.configureSensorAuthorization()',ctx),1);
 assert.equal(await vm.runInContext("realBle.readDetector('test')",ctx),42);
 assert.equal(calls,1);
 ctx.initialCoveragePending=true;
 await assert.rejects(vm.runInContext("realBle.readDetector('test')",ctx),/Checking for a registered relay/);
 ctx.initialCoveragePending=false;
 relayRegistered=true;
 await assert.rejects(vm.runInContext("realBle.readDetector('test')",ctx),/Phone Bluetooth is not used/);
});

test('session start and expected Bluetooth cycle survive connection',async()=>{
 let first,connected;
 configureBluetoothSessions(scope=>{first=scope.startedAt;assert.equal(scope.expectedSeconds,35);return ()=>{};},()=>{});
 await bluetoothAction('Read Now','sensor',async scope=>{scope.ready();connected=scope.startedAt;assert.equal(scope.connected,true);},{expectedSeconds:35});
 assert.equal(first,connected);
});
