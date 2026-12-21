import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
test('Read Now Cancel closes immediately while transport is pending and suppresses late results',async()=>{
 const snippet=source.slice(source.indexOf('async function readTankNow('),source.indexOf('function displaySensorName('));
 const tank={id:'a',name:'Tank',sensorMac:'AA:BB:CC:DD:EE:FF'};
 let finish,opts,stored=0;
 const dlg={open:false,showModal(){this.open=true;},close(){this.open=false;},addEventListener(){}},nodes={readNowDialog:dlg,readNowStatus:{},cancelReadNow:{},readNowCountdown:{},readNowTitle:{}};
 const messages=[];
 const ctx=vm.createContext({manualReadBusy:false,manualReadCancelled:false,diagBusy:false,powerBusy:false,fwBusy:false,relaySetupBusy:false,scanStarting:false,tankMacs:{a:tank.sensorMac},aliases:{},devices:new Map(),sensorNames:{},demoMode:false,knownMac:()=>'',tanks:[tank],readings:{},cloudView:null,realAccountMode:true,scanActive:false,autoAttempted:false,ble:{native:true,isScanning:()=>false,capture:(_,o)=>{opts=o;return new Promise(r=>{finish=r;});}},$:id=>nodes[id],status:s=>messages.push(s),renderTanks(){},updateScanButton(){},autoMonitor(){},setInterval:()=>0,clearInterval(){},save:()=>stored++,readNowCountdown:()=>'',newestReading:()=>null,onDemandReading:()=>({})});
 vm.runInContext(snippet,ctx);
 const pending=ctx.readTankNow(tank);assert.equal(dlg.open,true);assert.equal(ctx.manualReadBusy,true);
 nodes.cancelReadNow.onclick();assert.equal(dlg.open,false);assert.equal(opts.cancelled(),true);assert.equal(ctx.manualReadBusy,true);
 opts.onStatus('Late connection');opts.onBatch({filteredMm:55});finish({count:1});await pending;
 assert.equal(stored,0);assert.equal(ctx.manualReadBusy,false);assert.deepEqual(messages,['Read Now cancelled.']);
});
test('diagnostic Close cancels immediately; late readings and errors cannot overwrite dashboard or partial capture',async()=>{
 const snippet=source.slice(source.indexOf('function stopDiagnosticCapture('),source.indexOf("$('cfg_start').oninput="));
 const dlg={open:true,close(){this.open=false;},addEventListener(){}},nodes={diagDialog:dlg,diagStop:{},closeDiag:{},diag:{},includeCurve:{checked:false}};
 let opts,finish;const messages=[],history=new Map();
 const ctx=vm.createContext({diagBusy:false,manualReadBusy:false,diagSim:false,diagSensor:'sensor',diagTank:{id:'tank',name:'Tank'},captureRunning:false,captureStop:false,history,ble:{capture:(_,o)=>{opts=o;return new Promise(r=>{finish=r;});},isScanning:()=>false},scanActive:false,autoAttempted:false,$:id=>nodes[id],status:s=>messages.push(s),renderCapture(){},controls(){},renderTanks(){},updateScanButton(){},autoMonitor(){},run:fn=>fn()});
 vm.runInContext(snippet,ctx);
 const p=ctx.capture();opts.onBatch({seq:1},1);nodes.closeDiag.onclick();
 assert.equal(dlg.open,false);assert.equal(ctx.diagBusy,true);assert.equal(opts.cancelled(),true);
 opts.onStatus('Late status');opts.onBatch({seq:2},2);finish({stopped:true});await p;
 assert.equal(history.get('tank').length,1);assert.equal(ctx.diagBusy,false);assert.equal(messages.at(-1),'Capture cancelled. Partial data retained.');
});
