import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {nativeReadingConfig} from '../src/reading-policy.js';
import {scanStatus,liveMonitoringStatus} from '../src/scan-status.js';

const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const extract=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)));
const policy=extract('function dashboardTanks()', 'function renderTanks()')+
 extract('function relayOwnsAlert(t)', 'function acceptReading(')+
 extract('function relayCoversAllTanks()', 'function canMonitor()')+
 extract('function renderScanStatus()', 'function updateScanButton()')+
 extract('async function syncNativeMonitor()', 'let nativeReadingBusy=');
const tank={id:'one',sensorMac:'AA:BB:CC:DD:EE:FF',name:'Black Tank',alert:{enabled:true}};
function fixture({covered=true,local=[tank],remote=[tank],signedIn=true,relayOnly=false}={}){
 const elements=new Map(),calls=[];
 const context=vm.createContext({
  relayMode:()=>relayOnly,realAccountMode:true,demoMode:false,tanks:local,cloudView:{tanks:remote,relays:[{tankIds:covered?['one']:[],lastSeen:0}]},
  demoCloud:{signedIn,active:'owner'},relays:[],tankCloudOwners:{},tankMacs:{one:tank.sensorMac},aliases:{},
  initialCoveragePending:false,installationEnabled:true,monitoringWanted:true,localNotificationEnabled:true,
  ble:{native:false,isScanning:()=>false,capabilities:()=>({direct:true})},scanStarting:false,scanStartedAt:0,rawSeen:new Set(),qualifiedSeen:new Set(),lastTelemetryAt:0,scanError:'',
  scanStatus,liveMonitoringStatus,$:id=>{if(!elements.has(id))elements.set(id,{classList:{toggle(){}}});return elements.get(id);},
  androidMonitor:{configure:async({config})=>calls.push(JSON.parse(config))},nativeMonitorSignature:null,nativeMonitorPending:null,
  nativeReadingConfig,phoneReadingOwner:()=> 'owner',cloudMonitor:{owner:'owner'},deployment:{cloudUrl:'https://example.com'},phoneNotificationResult:()=>{},
 });
 vm.runInContext(policy,context);return {context,elements,calls};
}
test('registered relay coverage hides dashboard Bluetooth controls in live mode and stops native scanning, even if relay contact is stale',async()=>{
 const {context:c,elements:e,calls}=fixture();
 assert.equal(c.relayCoversAllTanks(),true);assert.equal(c.wantsMonitoring(),false);
 c.renderScanStatus();
 for(const id of ['dashboardBluetoothControls','dashboardScanState','directMonitoringNotice','browserReadingHelp','resumeScan'])assert.equal(e.get(id).hidden,true,id);
 assert.match(e.get('scanResultTitle').textContent,/Discovery Not Active/);
 await c.syncNativeMonitor();assert.deepEqual(calls,[[]]);
});
test('unassigned and partially assigned tanks retain Bluetooth controls and native scanning',async()=>{
 for(const opts of [{covered:false},{local:[tank,{id:'two',alert:{enabled:true}}]}]){
  const {context:c,elements:e,calls}=fixture(opts);assert.equal(c.wantsMonitoring(),true);
  c.renderScanStatus();assert.equal(e.get('dashboardBluetoothControls').hidden,false);assert.equal(e.get('resumeScan').hidden,false);
  await c.syncNativeMonitor();assert.equal(calls[0].length,1);
 }
});
test('signed-out cloud-only tanks use the authenticated monitoring snapshot; empty tanks are not full relay coverage',()=>{
 const {context:c}=fixture({signedIn:false,local:[]});assert.equal(c.relayCoversAllTanks(),true);
 c.cloudView={tanks:[],relays:[]};assert.equal(c.relayCoversAllTanks(),false);
});
test('app waits for first cloud coverage lookup before initiating automatic scanning',async()=>{
 const {context:c,calls}=fixture({covered:false});c.initialCoveragePending=true;
 assert.equal(c.wantsMonitoring(),false);await c.syncNativeMonitor();assert.equal(calls.length,0);
 c.initialCoveragePending=false;assert.equal(c.wantsMonitoring(),true);
 await c.syncNativeMonitor();assert.equal(calls[0].length,1);
});

test('PWA with registered relay does not fall back to Bluetooth for unassigned tanks or stale relay',()=>{
 const {context:c,elements:e}=fixture({covered:false,relayOnly:true});
 assert.equal(c.wantsMonitoring(),false);c.renderScanStatus();assert.equal(e.get('dashboardBluetoothControls').hidden,true);
});
