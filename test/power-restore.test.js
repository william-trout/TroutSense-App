import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {DEFAULT_ADVERTISEMENT_POWER,withRadarInterval,validRadarMinutes} from '../src/power-settings.js';
const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const section=html.slice(html.indexOf('<details id="tankPowerSettings">'),html.indexOf('</details>',html.indexOf('<details id="tankPowerSettings">')));
test('power accordion contains radar interval and one settings write action, no Bluetooth timing controls',()=>{
 assert.match(section,/id="powerRadar"/);assert.match(section,/id="powerRead"/);assert.match(section,/id="powerApply"[^>]*>Apply\/Restore Settings/);
 assert.doesNotMatch(section,/powerWindow|powerQuiet|powerRestore|powerDefaults/);
});
function harness(){
 const events=[],prior={...DEFAULT_ADVERTISEMENT_POWER,radarMinutes:30},tank={id:'tank',sensorMac:'AA:BB:CC:DD:EE:FF',emptyMm:300,radarMinutes:30},nodes={tankForm:{elements:{id:{value:'tank'},empty:{value:'15'}}},powerRadar:{value:'5'}};
 const ctx=vm.createContext({powerBusy:false,fwBusy:false,powerMac:tank.sensorMac,editingSensor:'device',powerActionTitle:'',powerDesired:prior,powerCurrentRadar:null,powerExpanded:true,remoteTankEdit:null,tanks:[tank],$:id=>nodes[id],requireCaptureTransportIdle(){},powerControls(){},relayMode:()=>true,relayHandle:x=>x,
  ble:{native:false,isScanning:()=>false,readPowerSettings:async()=>({...DEFAULT_ADVERTISEMENT_POWER,expanded:true}),restoreSensor:async(id,mac,desired,range,report,config)=>{events.push({id,mac,desired,range,config});return {settings:{...desired,expanded:true},radar:{activeConfig:config},authorized:true};}},
  savedPower:()=>prior,savedDetector:()=> 'a'.repeat(48),rememberObservedPower:(mac,p)=>events.push({observed:p}),rememberPower:(mac,p)=>events.push({remembered:p}),rememberDetector:(mac,config)=>events.push({detector:config}),recordRadarForMac:async(mac,minutes)=>events.push({recorded:minutes}),validRadarMinutes,withRadarInterval,showPower:p=>{nodes.powerRadar.value=String(p.radarMinutes);ctx.powerDesired=p;},powerMessage:m=>{ctx.message=m;},scanActive:false,autoAttempted:false,updateScanButton(){},autoMonitor(){}});
 vm.runInContext(source.slice(source.indexOf('async function powerOperation('),source.indexOf("$('powerRead').onclick=")),ctx);
 return {ctx,events,nodes,prior,tank};
}
test('Apply/Restore sends selected interval and saved tank calibration through one authorized restore',async()=>{
 const {ctx,events,prior,tank}=harness();await ctx.powerOperation('apply');
 assert.equal(events[0].id,tank.sensorMac);assert.equal(events[0].range,300);assert.equal(events[0].desired.radarMinutes,5);
 assert.equal(events[0].desired.windowSeconds,prior.windowSeconds);assert.equal(events[0].config,'a'.repeat(48));assert.ok(events.some(x=>x.recorded===5));assert.match(ctx.message,/authorization verified/);
});
test('reading after battery replacement preserves saved interval instead of replacing it with factory defaults',async()=>{
 const {ctx,events,nodes}=harness();await ctx.powerOperation('read');
 assert.equal(nodes.powerRadar.value,'30');assert.equal(events[0].observed.radarMinutes,15);assert.ok(!events.some(x=>x.recorded));assert.match(ctx.message,/Saved interval: 30 min/);
});
