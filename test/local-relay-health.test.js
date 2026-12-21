import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const policy=app.slice(app.indexOf('function localPhysicalRelay('),app.indexOf('function relayHealthSnapshot('));
const commands=app.slice(app.indexOf('async function localRelayHealthCommand('),app.indexOf("$('relayReadLocalDiagnostics').onclick="));
const id='1CDBD44511B4';
function fixture({saved=true,nearby=true,owned=false,demoMode=false}={}){
 const result={textContent:''},input={value:'TEST-CODE'},controls=[{disabled:false}],calls=[];
 const elements={relayLocalDiagnosticResult:result,relayHealthCode:input,relayHealthAuth:{open:false},relayHealthDialog:{querySelectorAll:()=>controls}};
 const context=vm.createContext({demoMode,relays:saved?[{id}]:[],nearbyRelays:new Map(nearby?[[id,{transportId:'ble-address'}]]:[]),demoCloud:{owned:()=>owned},healthRelayId:id,relaySetupBusy:false,localRelayDiagnostic:null,cloudOwnedRelayCode:()=>'',loadOwnerRelayCode:async()=>{},relayOperationCode:(_,i)=>i.value,realBle:{relayPublicDiagnostics:async(...args)=>{calls.push(['public',...args]);return {firmwareVersion:'0.1.13',wifiConnected:true,wifiRssi:-70,uptimeSeconds:60,cloudConfigured:false,queuedReadings:0,lastHttpStatus:0,freeHeap:1024,droppedReadings:0};},relayDiagnostics:async(...args)=>{calls.push(['legacy',...args]);return {firmwareVersion:'0.1.12',wifiConnected:true,wifiRssi:-70,uptimeSeconds:60,cloudConfigured:false,queuedReadings:0,lastHttpStatus:0,freeHeap:1024,droppedReadings:0};},relayRestart:async(...args)=>calls.push(['restart',...args])},$:(name)=>elements[name],renderRelayHealth:()=>{},autoAttempted:false,autoMonitor:()=>{},updateScanButton:()=>{}});
 vm.runInContext(policy+commands,context);
 return {context,calls,result,controls};
}
test('signed-out health reads without code, while restart and legacy diagnostics remain protected',async()=>{
 const {context,calls,result,controls}=fixture();
 assert.equal(context.canViewRelayHealth(id),true);
 await context.localRelayHealthCommand();
 assert.deepEqual(calls[0],['public',id,'ble-address']);
 assert.match(result.textContent,/Firmware 0.1.13/);
 await context.localRelayHealthCommand(true);
 assert.deepEqual(calls[1],['restart',id,'ble-address','TEST-CODE']);
 await context.localRelayHealthCommand(false,false,true);
 assert.deepEqual(calls[2],['legacy',id,'ble-address','TEST-CODE']);
 assert.equal(controls[0].disabled,false);
});
test('Cloud repair remains inaccessible signed out, and undiscovered unowned relays cannot be opened',async()=>{
 let f=fixture();await f.context.localRelayHealthCommand(false,true);
 assert.equal(f.calls.length,0);assert.match(f.result.textContent,/Sign in/);
 f=fixture({saved:false,nearby:false});assert.equal(f.context.canViewRelayHealth(id),false);
 f=fixture({saved:false,nearby:true});assert.equal(f.context.canViewRelayHealth(id),true);
});
