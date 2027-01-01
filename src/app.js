import {createDiagnosticOutbox,flushDiagnosticRecords,flushDiagnosticLabels} from './diagnostic-outbox.js';
import {readNowDiagnostic,labelReadNowSeries,readNowSeriesReference,diagnosticStorageKey,retainReadNowDiagnostic,READ_NOW_BATCHES,asReadNowSeries,diagnosticCurveCount,readNowSeriesExport} from './read-now-diagnostics.js';
import {relayRegistration} from './relay-registration.js';
import {CloudMonitor} from './cloud-monitor.js';
import {setupAppUpdates} from './app-updates.js';
import {refreshAfterPending} from './foreground-refresh.js';
import {createDialogHistory,createDialogRestore} from './dialog-history.js';
import {BT_OPERATION_KEY,recoverableOperation,recordOperation,matchesRecoveredJob,canCancelRecoveredJob,recoveredProgress} from './operation-recovery.js';
import {newestReading,onDemandReading,nativeReadingConfig,pendingRelayCloudStatus} from './reading-policy.js';
import {DEFAULT_POWER,DEFAULT_ADVERTISEMENT_POWER,DEFAULT_FIXED_POWER,DEFAULT_BURST_POWER,expectedConnectionSeconds,validPower,withRadarInterval,validRadarMinutes,freshnessMinutes} from './power-settings.js';
import {validFirmwareVersion,fetchSensorCatalog,fetchRelayCatalog} from './device-versions.js';
import {mergeBackgroundReadings} from './background-readings.js';
import {mergeTankOperation,enqueueTankOperation} from './account-sync.js';
import {Capacitor,registerPlugin} from '@capacitor/core';
import {enableCloudPush as registerCloudPush,disableCloudPush,testCloudPush,cloudPushPermissionGranted,reconcileCloudPushOwner,setInstallationPushPaused} from './cloud-push.js';
import {validEmail,EMAIL_RULE,validUsername,validNewPassword,validLoginPassword,USERNAME_RULE,PASSWORD_RULE} from './account-policy.js';
import {DISCOVERY_WAIT_MS,scanStatus,liveMonitoringStatus} from './scan-status.js';
import {sensorMac,knownMac,sameSensor,matchingTanks,reconcile,pendingKey,pendingRecord,tankSensorLabel} from './sensor-identity.js';
import {relayName,assignTanks,assignSensor,restoreAssignments} from './relay.js';
import {LiveDemoApi} from './live-demo-api.js';
import {resolveDeployment,resolveDemoMode} from './deployment.js';
import {createCloudSessionStore} from './cloud-session-store.js';
import {DemoCloud,DEFAULT_CLOUD_URL,DEMO_CLAIM_CODE,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,SAMPLE_EMAIL} from './demo-cloud.js';
import {DEMO_NETWORKS,RELAY_MANIFEST,checkDemoWiFi,demoNetworkValid,relayUpdateBusy} from './virtual-relay.js';
import {TANK_COLORS,defaultTankColor,tankColorKey,tankColor} from './tank-colors.js';
import './style.css';
import {submitSupportMessage} from './support-message.js';
import {installModalScrollLock} from './modal-scroll.js';
import {setupPwaInstall} from './pwa-install.js';
import {fields,defaults,decodeDetector,encodeDetector} from './detector.js';
import * as realTransport from './ble.js';
import {bluetoothAction,bluetoothBusy,bluetoothScope,configureBluetoothSessions} from './bluetooth-session.js';
import {removeRelaySensor} from './relay-removal.js';
import {ownershipCode} from './relay-secure.js';
import {createOperationProgress,operationEstimate,paintOperationProgress} from './operation-progress.js';
import {installOwnershipInputMask} from './ownership-input.js';
import {sensorAuthorization,claimWithTransfer} from './sensor-auth.js';
import {relayDiscoveryMessage} from './relay-discovery.js';
import {relaySessionCommands,withRelayRequestTimeout} from './relay-session.js';
import {relayLanUrl,localWifiCandidate,readingRoute,relayRequired} from './relay-routing.js';
import {createRelayTransport,relayCommands} from './relay-control.js';
import {hotspotPassword,verifyHotspotTicket,buildHotspotPackage,buildLocalSensorPackage,factoryHotspotPassword,factoryTicket,parseFactoryDiscovery,factorySession,factoryWifiPackage,verifyFactoryWifi,factoryClaimPackage,openSensorBackup} from './relay-hotspot.js';
import {hex,unhex,imageState,newer,validateManifest,verifyImage,MODEL} from './smp.js';
import {requestFirmwareRestart,reconnectFirmware,verifyAndConfirmFirmware,firmwareDecision} from './firmware-update.js';
import {createDemo,DEMO_INTERVAL,DEMO_MINUTES_PER_STEP} from './demo.js';
import {DemoHardware,DEMO_SENSORS,DEMO_RELAY_ID,DEMO_NETWORK} from './demo-hardware.js';
import {DEFAULT_ALERT,validTank,level,fresh,sameBurst,evaluate,alertText,resetAlertState,alertCooldownRemaining} from './model.js';
// Navigation deliberately creates a fresh app instance for each mode. No shared
// local storage, cloud credentials, pending firmware records or live device handles.
const deployment=resolveDeployment(__TANK_DEPLOYMENT__);
// Remember only the explicitly selected API mode for this demo tab. Some
// mobile browser reloads/launches omit the optional query parameter. An
// explicit URL selection always overrides the remembered preference.
const DEMO_API_MODE_KEY='tankMonitor.demoApiMode';
function rememberedDemoApiMode(){try{return sessionStorage.getItem(DEMO_API_MODE_KEY);}catch{return null;}}
function rememberDemoApiMode(mode){try{if(mode===null)sessionStorage.removeItem(DEMO_API_MODE_KEY);else sessionStorage.setItem(DEMO_API_MODE_KEY,mode);}catch{}}
const {demo:demoMode,live:liveDemo}=resolveDemoMode(deployment,location.search,rememberedDemoApiMode());
rememberDemoApiMode(demoMode?(liveDemo?'live':'mock'):null);
const selectedCloudUrl=demoMode&&!liveDemo?DEFAULT_CLOUD_URL:deployment.cloudUrl;
// Remove obsolete pre-provision proofs left by v0.1.66.
try{sessionStorage.removeItem('tankMonitor.liveDemoRegistration');}catch{}
const emulatedAccountActions=demoMode&&!liveDemo;
const accountActionHelp={
 'forgot-username':['Forgot Username','Sends an email to the Recovery Email address for the account listing your username(s).'],
 'forgot-password':['Forgot Password','Sends a password reset link to the Recovery Email address for this account.'],
 'account-settings':['Account Settings','Redirects to your Cloud Account where you can see and change your account username, password, devices, and notification settings, but not Sensor Alerts.'],
 'delete-account':['Delete Account','Removes all information associated with your account, including usernames, passwords, devices, and notification settings.']
};
function showDemoAccountAction(action){
 const [title,message]=accountActionHelp[action];
 $('demoAccountActionTitle').textContent=title;
 $('demoAccountActionMessage').textContent=message;
 $('demoAccountActionDialog').showModal();
}
for(const links of document.querySelectorAll('[data-recovery-links]')){
 links.hidden=false;
 for(const [action,path] of [['forgot-username','/forgot-username'],['forgot-password','/forgot-password'],['account-settings','/account']]){
  const link=links.querySelector('[data-'+action+']');
  if(emulatedAccountActions){
   link.href='#demoAccountActionDialog';link.removeAttribute('target');
   link.onclick=e=>{e.preventDefault();showDemoAccountAction(action);};
  }else link.href=deployment.cloudUrl+path;
 }
}
const cloudEnvironment=deployment.environment==='staging'?'Staging':'Production';
installModalScrollLock();
installOwnershipInputMask();
const appTitle=Capacitor.isNativePlatform()?'Tank Monitor':'Tank Monitor PWA';
document.querySelector('header h1').textContent=appTitle;
document.title=appTitle;
setupPwaInstall({native:Capacitor.isNativePlatform(),demo:demoMode});
if(Capacitor.isNativePlatform())document.title='Tank Monitor';
function persistentVirtualRelayMac(){
 const key='tankMonitor.virtualRelayMac';
 try{
  const saved=localStorage.getItem(key)??JSON.parse(localStorage.getItem('tankMonitor.virtualInstaller')??sessionStorage.getItem('tankMonitor.virtualInstaller')??'null')?.id;
  if(/^02[A-F0-9]{10}$/.test(saved??'')){localStorage.setItem(key,saved);return saved;}
 }catch{}
 const id='02'+Array.from(crypto.getRandomValues(new Uint8Array(5)),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
 try{localStorage.setItem(key,id);}catch{}return id;
}
let demo=demoMode?new DemoHardware(Date.now(),liveDemo?{relayId:persistentVirtualRelayMac(),realClock:true}:{}):null,demoTimer=null,demoHiddenAt=null,demoBrowserInterrupted=false,demoCatchingUp=false;
const actionTitles={capture:'Capture Readings',readDetector:'Read Detector Settings',applyDetector:'Apply Detector Settings',readPowerSettings:'Read Current Settings',writePowerSettings:'Apply Power Settings',restoreSensor:'Apply/Restore Settings',applyTankRange:'Configure Radar Range',claimSensor:'Verify Sensor Ownership',releaseSensor:'Release Sensor Ownership',firmwareSession:'Sensor Firmware Update',relayWifiConnect:'Connect Relay to Wi-Fi',relayWifiVerify:'Verify Relay Wi-Fi',relayCloudInstall:'Install Relay Cloud Credential',relayDiagnostics:'Read Relay Diagnostics',relayPublicDiagnostics:'Read Relay Diagnostics',relayRestart:'Restart Relay',relayWifiScan:'Scan Relay Wi-Fi Networks',geometry:'Read or Apply Tank Geometry'};
function sessionTransport(transport,simulated=false){
 return new Proxy(transport,{get(target,key){
  const value=target[key];if(typeof value!=='function')return value;
  if(!actionTitles[key])return value.bind(target);
  return (...args)=>{
   const title=key==='capture'?(manualReadBusy?'Read Now':args[1]?.count===1?'Capture Empty Distance':'Capture Readings'):key==='writePowerSettings'?powerActionTitle:key==='applyTankRange'?radarActionTitle:key==='firmwareSession'?firmwareActionTitle:actionTitles[key];
   return bluetoothAction(title,key.startsWith('relay')?'relay':'sensor',async scope=>{
    if(simulated)scope.ready();
    const after=key==='capture'?args[1]?.onAfter:null;
    if(key==='capture'){const opts=args[1]??{},report=opts.onStatus;args[1]={...opts,onStatus:(m,t)=>{scope.report(m,t);if(!scope.signal.aborted)report?.(m,t);},cancelled:()=>scope.signal.aborted||opts.cancelled?.(),onBatch:(...b)=>{if(!scope.signal.aborted){scope.progress?.fraction((b[1]??0)/(opts.count??10));return opts.onBatch?.(...b);}}};}
    const result=await value.apply(target,args);
    if(after){scope.finishing?.();scope.check?.();await after(result);scope.check?.();}
    return result;
   },{expectedSeconds:key.startsWith('relay')?null:expectedSensorConnectionSeconds(args[0]),operation:key,throughRelay:!simulated&&relayMode(),count:args[1]?.count??1,curve:!!args[1]?.includeCurve,allCurves:!!args[1]?.allCurves,firmwareMode:key==='firmwareSession'?fwOperationMode:'check'});
  };
 }});
}
let powerActionTitle='Apply Power Settings',radarActionTitle='Configure Radar Range',firmwareActionTitle='Sensor Firmware Update';
// Rollup freezes its module namespace; proxy a mutable copy rather than the namespace.
const directBtActions=new Set([...Object.keys(actionTitles),'scan','initialize','pairDiagnostics','pairFirmware','rememberedFirmwareDevices']);
const realBle=sessionTransport(new Proxy({...realTransport},{get(target,key){
 const v=target[key];
 if(directBtActions.has(key)&&typeof v==='function')return (...args)=>{
  if(initialCoveragePending)throw Error('Checking for a registered relay. Please wait a moment.');
  if(relayMode()||phoneIsIOS())throw Error('Phone Bluetooth is not used. Connect through a registered relay.');
  return v(...args);
 };
 return v;
}}));
function phoneIsIOS(){return !realTransport.native&&(/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);}
const relayOps=new Set(['capture','readDetector','applyDetector','readPowerSettings','writePowerSettings','restoreSensor','applyTankRange','firmwareSession','geometry']);
const ble=demoMode?sessionTransport(demo,true):new Proxy(realBle,{get(target,key){
 if(relayMode()){
  if(relayOps.has(key))return relayBle[key];
  if(['scan','pairDiagnostics','pairFirmware','claimSensor','releaseSensor','initialize'].includes(key))return async()=>{throw Error('Use the registered relay. Phone Bluetooth is disabled in relay mode.');};
  if(key==='rememberedFirmwareDevices')return async()=>[];
 }
 return target[key];
}});
const realAccountMode=!demoMode&&deployment.environment==='staging'&&deployment.allowLiveDemoApi;
const realCloud=liveDemo||realAccountMode,cloudAccountAvailable=demoMode||realAccountMode;
const rememberedSession=realAccountMode?createCloudSessionStore({native:Capacitor.getPlatform()==='android'?registerPlugin('TankMonitor'):null,origin:deployment.cloudUrl}):null;
const demoCloud=cloudAccountAvailable?new DemoCloud(realCloud?new LiveDemoApi(deployment):undefined,rememberedSession):null;
const cloudMonitor=realAccountMode?new CloudMonitor(new LiveDemoApi(deployment),deployment.cloudUrl,createCloudSessionStore({native:Capacitor.getPlatform()==='android'?registerPlugin('TankMonitor'):null,origin:deployment.cloudUrl,purpose:'monitor'})):null;

// Preserve relay-only policy through a transient outage or sign-out. Only an
// authoritative successful registry refresh can remove the relay restriction.
const relayPresenceKey='troutsense.relay-presence';
function cachedRelayPresence(){try{return JSON.parse(localStorage.getItem(relayPresenceKey)||'false')===true;}catch{return false;}}
function persistRelayPresence(present){try{localStorage.setItem(relayPresenceKey,JSON.stringify(present));}catch{}}
function relayMode(){return relayRequired({realAccountMode,demoMode,cached:cachedRelayPresence(),registry:cloudView?.relays,account:demoCloud?.account?.relayIds,local:relays.some(r=>r.localRegistered)});}
function relayHandle(mac){if(!mac)return '';const id=mac.toUpperCase();sensorNames[id]={...sensorNames[id],pairName:'XM126 - '+id};return id;}
function selectSensorRelay(mac){
 if(!demoCloud?.signedIn){if(relays.some(r=>r.localRegistered))throw Error('Open Local Relay Wi-Fi to use your registered relay.');throw Error('Sign in to the Cloud account to use your relay.');}
 const available=registeredDiscoveryRelays().filter(r=>demoCloud.owned(r.relayId));
 if(!available.length)throw Error('Relay registry unavailable. Refresh My Relays. Phone Bluetooth will not be used.');
 const t=cloudView?.tanks?.find(t=>sameRelaySensor(t.sensorMac,mac));
 const assigned=t?available.filter(r=>r.tankIds.includes(t.id)):[];
 if(assigned.length)return assigned.sort((a,b)=>(b.lastSeen??0)-(a.lastSeen??0))[0].relayId;
 if(available.length===1)return available[0].relayId;
 const chosen=$('relayDiscoveryChoice').value;if(available.some(r=>r.relayId===chosen))return chosen;
 throw Error('Select a relay under Nearby Devices or assign the tank to a relay.');
}
const relayBle=sessionTransport(createRelayTransport({cloud:demoCloud,selectRelay:selectSensorRelay,supportsCombined:id=>{const v=registeredDiscoveryRelays().find(r=>r.relayId===id)?.health?.firmwareVersion;return validFirmwareVersion(v)&&!newer('0.1.32',v);},supportsAllCurves:id=>{const v=registeredDiscoveryRelays().find(r=>r.relayId===id)?.health?.firmwareVersion;return validFirmwareVersion(v)&&!newer('0.1.38',v);},supportsFastRead:(id,sensor)=>{const v=registeredDiscoveryRelays().find(r=>r.relayId===id)?.health?.firmwareVersion;const seconds=expectedSensorConnectionSeconds(sensor);return validFirmwareVersion(v)&&(!newer('0.1.34',v)&&seconds<=4||!newer('0.1.33',v)&&seconds<=0.5);},resolveMac:id=>knownMac(id,sensorNames)||(/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(id??'')?id:null),confirmRecovery:()=>confirm('The previous relay command finished, but its session was not closed. If no other phone is using this relay for a sensor operation, select OK to release the old session and reconnect.')}));
let initialCoveragePending=realAccountMode,initialCoverageCheck=null;
let remoteViewer=realAccountMode,cloudView=null,remoteRefresh=null,remoteTankEdit=null,remoteAlertEdit=null,remoteRelayEdit=null,remoteWriteBusy=false;
let liveAssignmentBaseline=new Map();
const installerKey='tankMonitor.virtualInstaller';
function installerRelay(){try{return JSON.parse(localStorage.getItem(installerKey)??sessionStorage.getItem(installerKey));}catch{return null;}}
function rememberInstaller(id){try{const value=JSON.stringify({account:demoCloud.active,id});localStorage.setItem(installerKey,value);localStorage.setItem('tankMonitor.virtualRelayMac',id);sessionStorage.setItem(installerKey,value);}catch{}}
function existingVirtualRelayIds(){return liveDemo?(demoCloud?.account?.relayIds??[]).filter(id=>/^02[A-F0-9]{10}$/.test(id)):[];}
function updateResumeRelayControls(){
 const ids=existingVirtualRelayIds(),show=remoteViewer&&ids.length>0;
 const select=$('resumeRelayChoice'),selected=select.value;
 $('resumeVirtualRelay').hidden=!show;
 $('resumeRelayLabel').hidden=!show;
 if(!show)return;
 const choices=ids.map(id=>{const r=demoCloud.relayState(id);const label=(r?.name??relayName(id))+(r?' · '+r.tankIds.length+' tanks'+(r.lastSeen?' · Last contact '+new Date(r.lastSeen).toLocaleString():''):'');return [id,label];});
 if(JSON.stringify(choices)!==select.dataset.choices){
  select.replaceChildren(...choices.map(([id,label])=>new Option(label,id)));
  select.dataset.choices=JSON.stringify(choices);
  if(ids.includes(selected))select.value=selected;
  else {const assigned=ids.filter(id=>demoCloud.relayState(id)?.tankIds.length);if(assigned.length===1)select.value=assigned[0];}
 }
}

let accountConfigSync=null,accountConfigurationOwner=null;
let emailStatusRequest=0;
let alertDraft=false,cloudFormAccount=null,localNotificationEnabled=false,cloudAccountBusy=false,accountDeletionBusy=false,relaySetupBusy=false,cloudSaveBusy=false;
const sandboxStorage=new Map();
const $=id=>document.getElementById(id),load=(k,f)=>{try{return JSON.parse(demoMode?sandboxStorage.get(k)??'null':localStorage.getItem(k))??f;}catch{return f;}},save=(k,v)=>{const json=JSON.stringify(v);if(demoMode)sandboxStorage.set(k,json);else localStorage.setItem(k,json);};
let tanks=load('tanks',[]).map(({capacityLiters,...t})=>({...t,alert:{...t.alert,hysteresis:DEFAULT_ALERT.hysteresis}})),readings=load('readings',{}),aliases=load('aliases',{}),sensorNames=load('sensorNames',{}),states=load('alerts',{}),devices=new Map(),latestDiag=null,scanActive=false;
let tankMacs=load('tankSensorMacs',{});
if(!demoMode)realBle.configureSensorAuthorization(deployment.cloudUrl,id=>knownMac(id,sensorNames),{account:()=>demoCloud?.active,accountRequest:(action,body)=>demoCloud.sensorOwnership(action,body)});
let sensorVersions=load('sensorVersions',{});
let appInstallationId=load('appInstallationId',null);
if(!appInstallationId&&!demoMode){appInstallationId=crypto.randomUUID();save('appInstallationId',appInstallationId);}
let firmwareCheckSignature='',versionReportSignature='',versionReportAt=0,versionReportBusy=false,versionReportRetryAt=0;
function inventoryVersions(){
 return [...new Set(Object.values(tankMacs).filter(Boolean))].sort().map(sensorMac=>({sensorMac,version:sensorVersions[sensorMac]?.version??null}));
}
function syncFirmwareChecks(force=false){
 if(!androidMonitor)return;
 const inventory=inventoryVersions(),enabled=installationEnabled&&localNotificationEnabled,signature=JSON.stringify({inventory,enabled});
 if(!force&&signature===firmwareCheckSignature)return;
 firmwareCheckSignature=signature;
 void androidMonitor.configureFirmwareChecks({inventory:JSON.stringify(inventory),enabled}).catch(e=>{firmwareCheckSignature='';console.debug('Firmware check unavailable',e.message);});
}
function rememberSensorVersion(mac,version){
 if(demoMode||!mac||!validFirmwareVersion(version))return;
 const old=sensorVersions[mac],at=Date.now();
 if(old?.version===version&&at-old.observedAt<86400000)return;
 sensorVersions[mac]={version,observedAt:at};save('sensorVersions',sensorVersions);
 syncFirmwareChecks();
 if(!cloudView||!realAccountMode)return;
 void reportDeviceVersions(cloudView.tanks??[]);
}
async function reportDeviceVersions(registered){
 if(!realAccountMode||!demoCloud?.signedIn||!demoCloud.online||versionReportBusy||Date.now()<versionReportRetryAt)return;
 const owner=demoCloud.active,app={installationId:appInstallationId,platform:Capacitor.getPlatform(),version:__TANK_APP_VERSION__};
 const sensors=[...new Set(registered.map(t=>t.sensorMac))].filter(mac=>sensorVersions[mac]).map(sensorMac=>({sensorMac,...sensorVersions[sensorMac]}));
 const signature=JSON.stringify({owner,app,sensors});
 if(signature===versionReportSignature&&Date.now()-versionReportAt<3600000)return;
 versionReportBusy=true;
 try{await demoCloud.reportDeviceVersions(app,sensors);versionReportSignature=signature;versionReportAt=Date.now();}
 catch(e){versionReportRetryAt=Date.now()+600000;console.debug('Device version report pending',e.message);}
 finally{versionReportBusy=false;}
}
let relayFirmwareCheckedAt=0,relayFirmwareChecking=false;
async function notifyRelayUpdates(){
 if(!realAccountMode||!demoCloud?.signedIn||!installationEnabled||!localNotificationEnabled||!cloudView?.relays.length||relayFirmwareChecking||Date.now()-relayFirmwareCheckedAt<3600000)return;
 relayFirmwareChecking=true;relayFirmwareCheckedAt=Date.now();
 try{
  const catalog=await demoCloud.checkRelayFirmware();
  if(!validFirmwareVersion(catalog?.version))return;
  const outdated=cloudView.relays.filter(r=>validFirmwareVersion(r.health?.firmwareVersion)&&newer(catalog.version,r.health.firmwareVersion));
  const seen=load('relayFirmwareNotified',{});
  const key=demoCloud.active+':'+catalog.version;
  if(outdated.length&&!seen[key]&&await realBle.notify('Relay firmware '+catalog.version+' is available. Open Relay Health to update.','Relay firmware update available')){seen[key]=true;save('relayFirmwareNotified',seen);}
 }catch(e){console.debug('Relay firmware catalog unavailable',e.message);}
 finally{relayFirmwareChecking=false;}
}
for(const [t,id] of Object.entries(aliases)){const mac=knownMac(id,sensorNames);if(mac&&!tankMacs[t])tankMacs[t]=mac;}
save('tankSensorMacs',tankMacs);
let relayReleaseQueues=load('relayReleaseQueues',{});
function clearLegacyRelayRelease(owner,id){
 const queue=Array.isArray(relayReleaseQueues[owner])?relayReleaseQueues[owner]:[];
 const next=queue.filter(op=>op?.id!==id);
 if(next.length!==queue.length){relayReleaseQueues[owner]=next;save('relayReleaseQueues',relayReleaseQueues);}
}
function reconcileLegacyRelayReleases(owner,registry){
 const queue=Array.isArray(relayReleaseQueues[owner])?relayReleaseQueues[owner]:[];
 // Never replay an old local removal against a later claim of the same MAC.
 const current=queue.filter(op=>op&&Number.isSafeInteger(op.claimedAt)&&registry.some(r=>r.relayId===op.id&&r.claimedAt===op.claimedAt));
 if(current.length!==queue.length){relayReleaseQueues[owner]=current;save('relayReleaseQueues',relayReleaseQueues);}
 return current;
}
let tankSyncQueues=load('tankSyncQueues',{}),tankCloudOwners=load('tankCloudOwners',{}),tankCloudBases=load('tankCloudBases',{});
function syncStorage(){save('tankSyncQueues',tankSyncQueues);save('tankCloudOwners',tankCloudOwners);save('tankCloudBases',tankCloudBases);}
function dropCloudOnlyTanks(owner){
 if(!realAccountMode||!owner)return;
 const removed=tanks.filter(t=>tankCloudOwners[t.id]===owner&&!aliases[t.id]);
 if(!removed.length)return;
 for(const t of removed){delete tankMacs[t.id];delete readings[t.id];delete states[t.id];}
 tanks=tanks.filter(t=>!removed.includes(t));persist();
}
function definition(t){return t&&tankMacs[t.id]?{id:t.id,name:t.name,color:tankColorKey(t),fullMm:t.fullMm,emptyMm:t.emptyMm,sensorMac:tankMacs[t.id],...(validRadarMinutes(t.radarMinutes)?{radarMinutes:t.radarMinutes}:{}),alert:{...t.alert}}:null;}
function queueTankSync(id,value){
 if(!realAccountMode)return;
 const owner=demoCloud?.active??tankCloudOwners[id];if(!owner)return;
 if(tankCloudOwners[id]&&tankCloudOwners[id]!==owner){status('Saved locally. This tank belongs to a different Cloud account.');return;}
 const base=tankCloudBases[owner]?.[id]??null;
 if(!value&&!base&&!(tankSyncQueues[owner]??[]).some(x=>x.id===id))return;
 tankCloudOwners[id]=owner;
 const prior=tankSyncQueues[owner]?.find(op=>op.id===id);if(prior?.conflict){if(!confirm('Another phone changed this tank. Replace the newer Cloud settings with your local change?'))return; tankSyncQueues[owner]=tankSyncQueues[owner].filter(op=>op.id!==id);}
 tankSyncQueues[owner]=enqueueTankOperation(tankSyncQueues[owner]??[],id,base,value);
 syncStorage();status('Saved locally. Cloud sync pending.');
 // If the poll already has an older snapshot in flight, flush again immediately after it.
 void (async()=>{if(remoteRefresh)await remoteRefresh;if(demoCloud?.active===owner)await refreshRemoteCloud();})();
}
async function synchronizeRealTanks(config,owner){
 let remote=config.tanks??[],revision=config.revision;
 const previous=tankCloudBases[owner]??{},queue=tankSyncQueues[owner]??[];
 // Back up locally installed sensors when this account is first connected.
 // Never re-publish a previously synchronized deletion or copy another owner's device.
 for(const t of tanks){
  const def=definition(t);
  if(def&&!tankCloudOwners[t.id]&&!remote.some(r=>r.sensorMac===def.sensorMac)&&!queue.some(o=>o.id===t.id)){
   tankCloudOwners[t.id]=owner;queue.push({id:t.id,base:null,value:def});
  }
 }
 tankSyncQueues[owner]=queue;syncStorage();
 let conflict=false;
 for(const op of [...queue]){
  if(owner!==demoCloud.active)return config;
  const merged=mergeTankOperation(remote,op);
  if(merged.conflict){conflict=true;op.conflict=true;syncStorage();continue;}
  if(merged.changed){const saved=await demoCloud.saveAccountConfiguration(merged.tanks,revision);revision=saved.revision;remote=merged.tanks;}
  // If maintenance occurred during the request, don't discard the newer op.
  const current=tankSyncQueues[owner]??[];
  const later=current.find(x=>x.id===op.id);
  if(later===op)tankSyncQueues[owner]=current.filter(x=>x!==op);
  else if(later)later.base=op.value;
  if(!op.value&&!later?.value)delete tankCloudOwners[op.id];
  syncStorage();
 }
 if(owner!==demoCloud.active)return config;
 const pending=new Set((tankSyncQueues[owner]??[]).map(o=>o.id));
 // Restore account configurations to the local Bluetooth monitor by MAC.
 const activeIds=new Set(remote.map(t=>t.id));
 for(const t of [...tanks]){
  if(tankCloudOwners[t.id]===owner&&previous[t.id]&&!activeIds.has(t.id)&&!pending.has(t.id)){
   tanks=tanks.filter(x=>x.id!==t.id);delete aliases[t.id];delete tankMacs[t.id];delete readings[t.id];delete states[t.id];delete tankCloudOwners[t.id];
  }
 }
 for(const r of remote){
  if(pending.has(r.id))continue;
  const matching=tanks.find(t=>t.id===r.id||(!tankCloudOwners[t.id]&&tankMacs[t.id]===r.sensorMac));
  if(matching&&matching.id!==r.id){
   if(aliases[matching.id])aliases[r.id]=aliases[matching.id];if(readings[matching.id])readings[r.id]=readings[matching.id];
   delete aliases[matching.id];delete tankMacs[matching.id];delete readings[matching.id];delete states[matching.id];
  }
  const {sensorMac,...local}=r;
  if(matching&&(matching.fullMm!==local.fullMm||matching.emptyMm!==local.emptyMm||JSON.stringify(matching.alert)!==JSON.stringify(local.alert)))states[r.id]=resetAlertState(states[r.id]);
  tanks=tanks.filter(t=>t.id!==r.id&&t.id!==matching?.id);tanks.push(local);
  tankMacs[r.id]=sensorMac;tankCloudOwners[r.id]=owner;
 }
 tankCloudBases[owner]=Object.fromEntries(remote.map(t=>[t.id,t]));syncStorage();persist();
 if(conflict)status('Cloud sync needs attention: another phone changed a tank. Local settings retained; no Cloud settings overwritten.');
 return {revision,tanks:remote};
}
const assignedTanks=id=>matchingTanks(id,aliases,sensorNames,tankMacs).map(t=>tanks.find(x=>x.id===t)).filter(Boolean);
const assignedTank=id=>{const hits=assignedTanks(id),remote=cloudView?.tanks.filter(t=>t.sensorMac===knownMac(id,sensorNames))??[];return realAccountMode&&hits.length===1?hits[0]:remote.length===1?remote[0]:hits.length===1?hits[0]:null;};
let relayWifiEditing=false,relayWifiRequest=false;
let relays=load('relays',[]),nearbyRelays=new Map(),editingRelay='',healthRelayId='',relayManifest=null,demoPhoneLAN=true;
let localRelayDiagnostic=null,transientRelayCode=null,relayCatalogChecking=false;
let scanPurpose='monitoring',coverageStopPending=false;
let scanStarting=false,scanStartedAt=0,scanError='',lastTelemetryAt=0,foregroundAt=0,foregroundRetry=false,autoAttempted=false;const rawSeen=new Set(),qualifiedSeen=new Set();
let monitoringWanted=demoMode?true:load('monitoringWanted',null);
// Installation-specific opt-out, independent of account-wide Cloud preferences.
let installationEnabled=demoMode||load('installationMonitoringEnabled',true)!==false,installationToggleBusy=false;
// Account-scoped durable outbox. Distinct samples are sent in observation order;
// a failed network request is retried without fabricating a new measurement.
let phoneReadingQueue=load('phoneReadingQueue',[]),phoneUploadBusy=null;
function phoneReadingOwner(t){
 const owner=demoCloud?.active??cloudMonitor?.owner;
 return realAccountMode&&owner&&(tankCloudOwners[t.id]===owner||cloudView?.tanks.some(c=>c.id===t.id&&c.sensorMac===(tankMacs[t.id]||t.sensorMac)))?owner:null;
}
function queuePhoneReading(t,r){
 const owner=phoneReadingOwner(t),sensorMac=tankMacs[t.id]||t.sensorMac;
 if(!installationEnabled||!owner||!sensorMac)return Promise.resolve(false);
 const fingerprint=r.onDemand?'read-now-'+r.observedAt+'-'+r.distanceMm:r.fingerprint;
 if(!fingerprint)return Promise.resolve(false);
 const reading={...r,fingerprint};
 delete reading.source;
 if(!phoneReadingQueue.some(x=>x.owner===owner&&x.tankId===t.id&&x.reading.fingerprint===fingerprint&&Math.abs(x.reading.observedAt-r.observedAt)<10000)){
  phoneReadingQueue.push({owner,tankId:t.id,sensorMac,reading});
  phoneReadingQueue=phoneReadingQueue.slice(-500);save('phoneReadingQueue',phoneReadingQueue);
 }
 return phoneUploadBusy?phoneUploadBusy.then(()=>flushPhoneReadings()):flushPhoneReadings();
}
function flushPhoneReadings(){
 if(!realAccountMode||!installationEnabled||!cloudMonitor?.owner||!phoneReadingQueue.length)return Promise.resolve(false);
 if(phoneUploadBusy)return phoneUploadBusy;
 const owner=cloudMonitor.owner;
 phoneUploadBusy=(async()=>{
  let sent=false;
  for(const row of [...phoneReadingQueue].sort((a,b)=>a.reading.observedAt-b.reading.observedAt)){
   if(!installationEnabled||cloudMonitor.owner!==owner)break;
   if(row.owner!==owner)continue;
   const tank=cloudView?.tanks.find(t=>t.id===row.tankId);
   if(!tank||tank.sensorMac!==row.sensorMac)continue; // wait for configuration sync
   try{
    const {owner:_,...body}=row;await cloudMonitor.upload(owner,body);
    phoneReadingQueue=phoneReadingQueue.filter(x=>x!==row);save('phoneReadingQueue',phoneReadingQueue);sent=true;
   }catch(error){console.debug('Cloud reading upload pending',error.message);break;}
  }
  return sent;
 })().finally(()=>{phoneUploadBusy=null;});
 return phoneUploadBusy;
}
function cloudReadingSource(r){return cloudEnvironment+' Cloud'+(r.onDemand?' · Bluetooth (Read Now)':r.source==='phone'?' · Bluetooth':'');}

async function enableCloudPush(cloud){if(installationEnabled)return registerCloudPush(cloud);}
// The parent view and the in-flight Bluetooth presentation are independent
// history entries. Restore the UI, never replay an interrupted command.
const btHistory=createDialogHistory({history:window.history,storage:sessionStorage,context:deployment.environment+':'+(demoMode?(liveDemo?'live-demo':'demo'):'live'),key:BT_OPERATION_KEY});
let interruptedBt=btHistory.read(),recoveredBtOpen=false,recoveredBtEpoch=0;
function clearBtRecord(){interruptedBt=null;btHistory.write(null);}
function restoreLiveBtPresentation(){bluetoothScope()?.restorePresentation?.();}
function restoreInterruptedBtDialog(){
 if(document.hidden)return;
 if(bluetoothBusy()){restoreLiveBtPresentation();return;}
 if(recoveredBtOpen||$('bluetoothSessionDialog').open||!interruptedBt)return;
 const saved=interruptedBt;
 if(!recoverableOperation(saved)){clearBtRecord();return;}
 if(saved.owner&&saved.owner!==demoCloud?.active){if(realCloud&&!demoCloud?.signedIn)return;clearBtRecord();return;}
 // Firmware transfer and a relay-owned diagnostic capture have specialized
 // recovery in their own dialogs and can reattach to the full result.
 if(saved.operation==='firmwareSession'&&(fwBusy||rememberedFirmwareTransfer())){clearBtRecord();return;}
 const dialog=$('bluetoothSessionDialog'),message=$('bluetoothSessionStatus'),root=$('bluetoothSessionProgress'),button=$('cancelBluetoothSession'),dismiss=$('closeRecoveredBluetoothSession');
 const token=++recoveredBtEpoch;recoveredBtOpen=true;dialog.dataset.failed='false';
 $('bluetoothSessionTitle').textContent=saved.title;
 let observed=null,refreshing=false,terminal=saved.failed||!saved.relayJob,ownCancel=false,clock=null,poller=null;
 const paint=()=>paintOperationProgress(root,{snapshot:()=>recoveredProgress(saved,observed)});
 function close(){if(recoveredBtEpoch!==token)return;++recoveredBtEpoch;clearInterval(clock);clearInterval(poller);recoveredBtOpen=false;dismiss.hidden=true;dialog.close();clearBtRecord();}
 function showTerminal(text){terminal=true;ownCancel=false;clearInterval(poller);message.textContent=text;dialog.dataset.failed=saved.failed||observed?.result?.ok===false?'true':'false';button.textContent='Close';button.disabled=false;button.onclick=close;dismiss.hidden=true;paint();}
 function interpret(job){
  if(!matchesRecoveredJob(saved.relayJob,job)){observed=null;showTerminal('The previous relay operation is no longer reported. Refresh the tank or Relay Health and verify the result before retrying. No command was repeated.');return;}
  observed=job;paint();
  if(job.state==='done'){
   const result=job.result??{};
   showTerminal(result.ok?(saved.relayJob.standalone?'The relay confirmed completion. Refresh the tank to see the result.':'The relay step completed, but the previous app session was interrupted. Verify the operation before retrying.'):(result.message??'The relay operation failed.'));return;
  }
  if(job.state==='expired'){showTerminal('The previous relay operation expired. Check Relay Health and sensor power before retrying.');return;}
  ownCancel=canCancelRecoveredJob(saved,job);
  message.textContent=job.result?.message??'The relay is still working. Waiting for its status…';
  button.disabled=!ownCancel;button.textContent='Cancel';dismiss.hidden=false;
 }
 async function poll(){
  if(terminal||refreshing||recoveredBtEpoch!==token)return;
  if(Date.now()-saved.startedAt>45*60000||saved.owner&&saved.owner!==demoCloud?.active){showTerminal('The previous session can no longer be verified. Check the device before retrying.');return;}
  refreshing=true;
  try{
   const {job}=await withRelayRequestTimeout(signal=>demoCloud.sensorExchangeState(saved.relayJob.relayId,{signal}));
   if(recoveredBtEpoch===token)interpret(job);
  }catch(error){if(recoveredBtEpoch===token){message.textContent='Unable to refresh relay status: '+(error.message??String(error))+'. Retrying…';button.disabled=true;}}
  finally{refreshing=false;}
 }
 button.onclick=async()=>{
  if(terminal){close();return;}
  if(!ownCancel||refreshing||saved.owner&&saved.owner!==demoCloud?.active)return;
  button.disabled=true;refreshing=true;
  try{
   const {job}=await withRelayRequestTimeout(signal=>demoCloud.sensorExchangeState(saved.relayJob.relayId,{signal}));
   if(recoveredBtEpoch!==token)return;
   if(!canCancelRecoveredJob(saved,job)){interpret(job);return;}
   const {relayId,mac,session}=saved.relayJob;
   await withRelayRequestTimeout(signal=>demoCloud.sensorExchange(relayId,{sensorMac:mac,session,action:'close',chunks:[]},{signal}),4000);
   if(recoveredBtEpoch!==token)return;
   message.textContent='Cancellation requested. Waiting for the relay to disconnect…';ownCancel=false;
  }catch(error){if(recoveredBtEpoch===token)message.textContent='Could not cancel the relay operation: '+(error.message??String(error));}
  finally{refreshing=false;}
 };
 dismiss.onclick=close;dismiss.hidden=terminal;dialog.oncancel=e=>{e.preventDefault();close();};
 dialog.showModal();clock=setInterval(paint,1000);paint();
 if(terminal){showTerminal(saved.failed?(saved.error??'The previous Bluetooth operation failed. Verify the device before retrying.'):saved.throughRelay?'The app was reloaded before the relay job could be restored. Check Relay Health and verify the result before retrying.':'The previous Bluetooth connection was interrupted by an app reload. Bluetooth connections cannot be resumed after a full reload. Check the result before retrying.');}
 else{message.textContent='Restoring the relay operation status…';button.textContent='Cancel';button.disabled=true;poller=setInterval(poll,1500);void poll();}
}
configureBluetoothSessions((scope,cancel)=>{
 const owner=demoCloud?.signedIn?demoCloud.active:null;
 recoveredBtOpen=false;interruptedBt=null;
 const persist=(model=scope.progress)=>{interruptedBt=recordOperation(scope,owner,model);btHistory.write(interruptedBt);};
 // Sensor firmware uses the same progress component in its existing dialog;
 // keep it visible through upload, reboot, reconnection and verification.
 if(scope.operation==='firmwareSession'&&fwBusy){
  const root=$('fwOperationProgress'),button=$('fwSessionCancel');
  root.hidden=false;button.hidden=!!fwUploadAbort||!!fwDecision;button.onclick=cancel;
  scope.persistRecovery=()=>persist(fwOperation??scope.progress);
  scope.update=(message,timing)=>{if(timing?.phase==='action'&&fwOperationMode==='check')fwOperation?.phase(1);if(timing?.phase==='action'&&fwOperationMode==='verify')fwOperation?.phase(1);if(timing?.phase==='post'&&fwOperationMode==='check')fwOperation?.phase(2);if(!['complete','post'].includes(timing?.phase))$('fwState').textContent=message.replace(/ \(up to \d+ s\)/,'');paintOperationProgress(root,fwOperation);scope.persistRecovery();};
  scope.setPresentationVisible=visible=>{scope.check();button.hidden=!visible||!!fwUploadAbort;};
  scope.restorePresentation=()=>{if(!document.hidden&&!$('fwDialog').open&&!scope.signal.aborted)$('fwDialog').showModal();};
  scope.persistRecovery();
  return ()=>{button.hidden=true;clearBtRecord();};
 }
 const dialog=$('bluetoothSessionDialog'),message=$('bluetoothSessionStatus'),button=$('cancelBluetoothSession'),root=$('bluetoothSessionProgress');
 $('closeRecoveredBluetoothSession').hidden=true;dialog.dataset.failed='false';
 $('bluetoothSessionTitle').textContent=scope.title;
 const tick=()=>paintOperationProgress(root,scope.progress);
 scope.persistRecovery=()=>persist();
 scope.update=(text,timing)=>{message.textContent=text.replace(/ \(up to \d+ s\)/,'');if(timing?.phase==='failed')dialog.dataset.failed='true';tick();persist();};
 message.textContent='Connecting…';tick();button.textContent='Cancel';button.disabled=false;button.onclick=cancel;scope.setCancelEnabled=enabled=>{button.disabled=!enabled;};dialog.oncancel=e=>{e.preventDefault();cancel();};
 let visible=true;
 dialog.showModal();const timer=setInterval(tick,250);persist();
 scope.restorePresentation=()=>{if(visible&&!scope.signal.aborted&&!document.hidden&&!dialog.open)dialog.showModal();};
 scope.setPresentationVisible=value=>{scope.check();visible=value;if(value&&!dialog.open)dialog.showModal();else if(!value&&dialog.open)dialog.close();};
 return ()=>{
  clearInterval(timer);
  if(scope.failed&&!scope.signal.aborted){
   // Real errors must remain visible in this modal, not in its parent.
   dialog.dataset.failed='true';tick();persist();
   const close=()=>{dialog.dataset.failed='false';if(dialog.open)dialog.close();clearBtRecord();};
   button.textContent='Close';button.disabled=false;button.onclick=close;dialog.oncancel=e=>{e.preventDefault();close();};
   if(!dialog.open&&!document.hidden)dialog.showModal();
   return;
  }
  if(dialog.open)dialog.close();button.disabled=false;clearBtRecord();
 };
},()=>{renderTanks();autoAttempted=false;void autoMonitor();});
const status=s=>{
 const bt=$('bluetoothSessionDialog');
 if(bt.open&&bt.dataset.failed==='true')return;
 $('status').textContent=s;$('status').hidden=!s;
 const d=document.querySelector('#cloudAccountDialog[open] .dialog-status')??document.querySelector('#diagDialog[open] .dialog-status')??document.querySelector('dialog[open] .dialog-status');if(d)d.textContent=s;
};
const androidMonitor=Capacitor.getPlatform()==='android'&&!demoMode?registerPlugin('TankMonitor'):null;
let nativeMonitorSignature=null,nativeMonitorPending=null;
async function syncNativeMonitor(){
 if(!androidMonitor)return true;
 if(initialCoveragePending&&installationEnabled)return true;
 // A user changing monitoring while a configure call is in flight must
 // still send the new preference to the Android background service.
 while(nativeMonitorPending)await nativeMonitorPending;
 const config=nativeReadingConfig(tanks,tankMacs,aliases,{monitor:installationEnabled&&monitoringWanted!==false&&!relayCoversAllTanks(),notifications:installationEnabled&&localNotificationEnabled,covered:relayOwnsAlert,cloud:t=>{const owner=phoneReadingOwner(t);return owner&&cloudMonitor?.owner===owner?{cloudOrigin:deployment.cloudUrl,cloudAccountId:owner}:null;}});
 const signature=JSON.stringify(config);if(signature===nativeMonitorSignature)return true;
 const pending=(async()=>{
  try{await androidMonitor.configure({config:signature});nativeMonitorSignature=signature;return true;}
  catch(error){phoneNotificationResult('Background monitoring needs attention: '+error.message);return false;}
 })();
 nativeMonitorPending=pending;
 try{return await pending;}finally{if(nativeMonitorPending===pending)nativeMonitorPending=null;}
}
let nativeReadingBusy=false,lastNativeReadingRefresh=0;
async function refreshNativeReadings(force=false){
 if(relayMode()||!installationEnabled||!androidMonitor||document.hidden||nativeReadingBusy||(!force&&Date.now()-lastNativeReadingRefresh<5000))return;
 nativeReadingBusy=true;lastNativeReadingRefresh=Date.now();
 try{
  const result=await androidMonitor.latestReadings();
  const direct=tanks;
  if(mergeBackgroundReadings(readings,direct,tankMacs,result.readings)){
   save('readings',readings);renderTanks();renderDevices();
  }
 }catch(error){console.debug('Background reading refresh unavailable',error.message);}
 finally{nativeReadingBusy=false;}
}
const persist=()=>{save('tanks',tanks);save('aliases',aliases);save('tankSensorMacs',tankMacs);save('sensorNames',sensorNames);save('readings',readings);save('alerts',states);void syncNativeMonitor();syncFirmwareChecks();};
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const button=(name,fn)=>{const b=el('button',name);b.type='button';b.onclick=()=>run(fn);return b;};
const run=async fn=>{try{await fn();}catch(e){status(e.message??String(e));}};
const dialogStatus=()=>{for(const e of document.querySelectorAll('.dialog-status'))e.textContent='';};
let manualReadBusy=false;
// Keep the most recent Read Now snapshot per tank and account on this installation.
const readNowStorage='readNowDiagnosticsV1:'+deployment.environment;
let readNowRecords=load(readNowStorage,{}),readNowResult=null,readNowStorageFailed=false;
const diagnosticOutbox=createDiagnosticOutbox();let diagnosticFlush=null;
function readNowKey(t,mac=tankMacs[t.id]||t.sensorMac){return diagnosticStorageKey(demoCloud?.signedIn?demoCloud.active:null,t.id,mac);}
const diagnosticScope=()=>!demoMode&&realCloud&&demoCloud?.signedIn?JSON.stringify([demoCloud.account.url,demoCloud.active]):null;
async function retainReadNow(key,series){
 readNowRecords=retainReadNowDiagnostic(readNowRecords,key,series);
 try{await diagnosticOutbox.saveLatest(key,series);readNowStorageFailed=false;}catch{readNowStorageFailed=true;}
}
function flushDiagnosticOutbox(){
 const scope=diagnosticScope();if(!scope)return Promise.resolve(new Map());
 if(diagnosticFlush)return diagnosticFlush;
 const current=()=>diagnosticScope()===scope;
 diagnosticFlush=(async()=>{
  const captures=await flushDiagnosticRecords(diagnosticOutbox,scope,current,record=>demoCloud.saveDiagnostic(record));
  await flushDiagnosticLabels(diagnosticOutbox,scope,current,(id,reference)=>demoCloud.labelDiagnostic(id,reference));return captures;
 })().finally(()=>{diagnosticFlush=null;});
 return diagnosticFlush;
}
function showReadNowResult(key,value,index=null){
 const series=asReadNowSeries(value);if(!series?.records.length)return;
 const i=index??series.records.length-1,record=series.records[i],b=record.batches[0],p=record.reportedFillHeightPct;
 readNowResult={key,series,index:i,record};
 $('readNowResultTank').textContent=record.tank+' · '+new Date(record.capturedAt).toLocaleString();
 $('readNowResultLevel').textContent=p===null?'No valid level':p.toFixed(1)+'% Fill Height';
 $('readNowResultDistance').textContent=b.filteredIn==null?'No valid distance':b.filteredIn.toFixed(2)+' in to surface';
 const curves=series.records.reduce((n,r)=>n+diagnosticCurveCount(r),0);
 $('readNowResultDetails').textContent=series.records.length+' of '+series.requested+' batches · '+curves+'/'+(series.requested*6)+' amplitude curves'+(series.records.length<series.requested?' · Interrupted or incomplete':'')+(record.simulated?' · Simulated':'')+'.';
 const select=$('readNowBatch');select.replaceChildren(...series.records.map((r,j)=>new Option('Batch '+(r.batchIndex??j+1)+' · '+(r.reportedFillHeightPct===null?'No valid level':r.reportedFillHeightPct.toFixed(1)+'%'),String(j))));select.value=String(i);
 // The estimate and notes belong to the series, not the batch dropdown.
 // Leave in-progress input alone when switching between batches.
 if(index===null||!$('readNowResultDialog').open){
  const reference=readNowSeriesReference(series);
  $('readNowEstimatedLevel').value=reference?.estimatedFillHeightPct??'';
  $('readNowDiagnosticNotes').value=reference?.notes??'';
 }
 $('readNowDiagnosticStatus').textContent=record.simulated?'Simulated data is not uploaded.':!diagnosticScope()?'No signed-in Cloud account: data retained on this device.':series.records.every(r=>r.cloudStored)?'Automatically saved to your Cloud account. Estimated level and notes apply to all batches and are optional.':'Diagnostic data is automatically queued for your Cloud account. Estimated level and notes apply to all batches and are optional.';
 if(readNowStorageFailed)$('readNowDiagnosticStatus').textContent+=' Local history storage unavailable; export if needed.';
 if(!$('readNowResultDialog').open)$('readNowResultDialog').showModal();
}
$('readNowBatch').onchange=()=>{if(readNowResult)showReadNowResult(readNowResult.key,readNowResult.series,Number($('readNowBatch').value));};
$('readNowResultClose').onclick=async()=>{try{await labelCurrentDiagnostic();$('readNowResultDialog').close();}catch(e){$('readNowDiagnosticStatus').textContent=e.message??String(e);}};
async function labelCurrentDiagnostic(){
 const result=readNowResult;if(!result)return;
 const input=$('readNowEstimatedLevel');
 if(input.validity.badInput||!input.checkValidity())throw Error('Enter an estimated fill height from 0 to 100%.');
 const notes=$('readNowDiagnosticNotes').value;
 if(!input.value.trim()&&!notes.trim()&&!readNowSeriesReference(result.series))return;
 const scope=diagnosticScope();
 const series=labelReadNowSeries(result.series,input.value,notes);
 const changed=series.records.some((record,i)=>JSON.stringify(record.reference)!==JSON.stringify(result.series.records[i].reference));
 if(!changed)return;
 // Labels are shared across the burst, independently of the selected batch.
 const records=series.records.filter(record=>!record.simulated&&record.captureId);
 const upload=scope&&records.length&&JSON.parse(result.key)[0]===demoCloud.active;
 // Update the dialog synchronously so switching batches or editing notes
 // immediately cannot resurrect a stale estimate.
 readNowResult={...result,record:series.records[result.index],series};
 const retained=retainReadNow(result.key,series);
 if(upload){
  // Queue all labels in one transaction, preserving the immutable capture JSON.
  await diagnosticOutbox.queueLabels(scope,records);
  await retained;
  if(readNowResult?.series===series)$('readNowDiagnosticStatus').textContent='Estimate and notes queued for all '+records.length+' batches.';
  void flushDiagnosticOutbox().catch(()=>{});
 }else{
  await retained;
  if(readNowResult?.series===series)$('readNowDiagnosticStatus').textContent='Estimate and notes retained locally for all '+series.records.length+' batches.';
 }
}
for(const id of ['readNowEstimatedLevel','readNowDiagnosticNotes'])$(id).onchange=()=>labelCurrentDiagnostic().catch(e=>{$('readNowDiagnosticStatus').textContent=e.message??String(e);});
$('readNowExportDiagnostic').onclick=async()=>{
 try{
  await labelCurrentDiagnostic();const result=readNowResult;if(!result)return;
  const records=[];
  for(const r of result.series.records){if(r.cloudStored){
    if(!diagnosticScope()||JSON.parse(result.key)[0]!==demoCloud.active)throw Error('Sign in to the capture’s Cloud account to export its curves.');
    const stored=await demoCloud.diagnosticRecord(r.captureId);records.push(r.reference?{...stored,reference:r.reference}:stored);
   }else records.push(r);}
  const data=readNowSeriesExport({...result.series,records}),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');
  a.href=url;a.download='xm126-read-now-'+(result.series.id??Date.now())+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('readNowDiagnosticStatus').textContent='Diagnostic JSON download requested.';
 }catch(error){$('readNowDiagnosticStatus').textContent=error.message??String(error);}
};
setTimeout(()=>{void diagnosticOutbox.latest().then(rows=>{for(const {key,series} of rows)if(!readNowRecords[key]||asReadNowSeries(readNowRecords[key])?.records.at(-1)?.capturedAt<=series.records.at(-1)?.capturedAt)readNowRecords[key]=series;renderTanks();}).catch(()=>{});},0);
const captureTransportBusy=()=>manualReadBusy||diagBusy||bluetoothBusy();
const requireCaptureTransportIdle=()=>{if(captureTransportBusy())throw Error('Bluetooth is finishing a previous operation. Try again shortly.');};
let editingSensor='',diagTank=null,diagSensor='',diagSim=false,diagBusy=false,powerBusy=false,powerMac='',powerExpanded=true,powerDesired=DEFAULT_POWER,powerCurrentRadar=null;
// Apply defaults on startup and when a panel's configuration condition changes.
// Telemetry/scan renders must never reopen a panel the user manually collapsed.
const dashboardDefaults=new Map();
function updateDashboardPanels(){
 const hasTanks=tanks.length>0||!!cloudView?.tanks.length,hasRelays=relays.length>0||!!cloudView?.relays.length;
 for(const [id,open] of [['myTanksPanel',hasTanks],['myRelaysPanel',hasRelays],['nearbyDevicesPanel',!hasTanks||!hasRelays]]){
  if(dashboardDefaults.get(id)===open)continue;
  dashboardDefaults.set(id,open);$(id).open=open;
 }
}
const history=new Map();

function renderRelays(){
 renderRelayDiscovery();
 updateDashboardPanels();
 const root=$('relays'),near=$('relayDevices');root.replaceChildren();near.replaceChildren();
 $('addRelayHotspot').hidden=!realAccountMode;
 $('localRelayAccess').hidden=demoMode;
 $('refreshRelayRegistry').hidden=!realAccountMode||!demoCloud?.signedIn;
 if(!relays.length&&!cloudView?.relays.length)root.append(el('p',realAccountMode?'No relays configured. Add a relay by Wi-Fi or use Bluetooth discovery on supported devices.':'No relays configured. Start Bluetooth Scan to find a relay.','muted'));
 for(const r of relays){if(cloudView?.relays.some(c=>c.relayId===r.id))continue;
 if(!demoMode&&r.localRegistered){const card=el('article',null,'tank');card.append(el('strong',r.name??'My Relay'),el('p','Local relay · '+(r.registrationStatus??'registered')),el('p','Readings via relay Wi-Fi · Cloud reporting off','muted'));const actions=el('div',null,'actions');actions.append(button('Local Relay Wi-Fi',()=>$('localRelayAccess').click()));card.append(actions);root.append(card);continue;}
 const card=el('article',null,'tank');card.append(el('strong',r.name),el('p','Assigned Tanks: '+(tanks.filter(t=>r.tankIds.includes(t.id)).map(t=>t.name).join(', ')||'None')),el('p',demoMode?(r.provisioned?(demo.relayOnline?'Online · Simulated Wi-Fi':'Offline · Simulated Wi-Fi'):'Not Provisioned · Simulated'):(r.wifiIp?'Wi-Fi Verified · '+r.wifiIp:'Not Provisioned')+' · Phone Monitoring Continues','muted'));card.append(el('p',demoMode?(demoCloud.registered(r.id)?(demoCloud.owned(r.id)?'Cloud: Registered':'Cloud: Registered · Sign In to View'):'Cloud: Not Registered'):pendingRelayCloudStatus(r,{available:realAccountMode,signedIn:!!demoCloud?.signedIn,owned:!!demoCloud?.owned(r.id),monitoring:!!cloudMonitor?.available}),'muted'));const actions=el('div',null,'actions');actions.append(button('Setup',()=>openRelay(r.id)));if(demoMode&&demoCloud.owned(r.id)){const h=demoCloud.relayState(r.id)?.health;if(h)card.append(el('small','Firmware: '+h.firmwareVersion+' · Last Cloud Contact: '+demoAge(h.lastCloudContact??demoCloud.relayState(r.id)?.lastSeen),'tank-meta'));}if(canViewRelayHealth(r.id))actions.append(button('Health',()=>openRelayHealth(r.id)));card.append(actions);root.append(card);}
 for(const r of cloudView?.relays??[]){const card=el('article',null,'tank');card.append(el('strong',r.name??'My Relay'),el('p','Assigned Tanks: '+(cloudView.tanks.filter(t=>r.tankIds.includes(t.id)).map(t=>t.name).join(', ')||'None')),el('p',r.releasePending?'Factory reset pending. If already reset, select Reconnect Relay.':r.lastSeen?'Last Cloud Contact: '+new Date(r.lastSeen).toLocaleString():'Cloud: Registered · Waiting for first relay contact','muted'));const actions=el('div',null,'actions');actions.append(button('Setup',()=>relays.some(local=>local.id===r.relayId)?openRelay(r.relayId):openCloudRelay(r)),button('Health',()=>openRelayHealth(r.relayId)));if(realAccountMode&&demoCloud?.signedIn&&demoCloud.owned(r.relayId)&&(r.releasePending||!r.lastSeen||Date.now()-Number(new Date(r.lastSeen))>15*60000))actions.append(button('Reconnect Relay',()=>openNetworkRelay()));card.append(actions);root.append(card);}
 for(const [id,d] of nearbyRelays){const card=el('article',null,'tank scan-device'),r=relays.find(x=>x.id===id),shared=!demoMode&&cloudView?.relays.find(x=>x.relayId===id);card.append(el('strong',relayName(id)),el('small',(demoMode?'Virtual Relay':'Relay')+' · '+(d.rssi??'—')+' dBm','tank-meta'));if(shared||r)card.append(el('p','Already Defined As '+(shared?.name??r?.name??'My Relay'),'assigned'));else if(!demoMode&&demoCloud?.account?.relayIds?.includes(id))card.append(el('p','Already Registered to Your Cloud Account','assigned'));else card.append(button('Add Relay',()=>openRelay(id)));near.append(card);}
 renderCloud();
}
// Independent Wi-Fi provisioning wizard: only the phone talks to the account API.
// The relay receives its own scoped credential, authenticated and encrypted to
// the fresh setup challenge. No existing tank assignments are changed here.
const hotspotPendingKey='troutsense.hotspot.pending';
let hotspotBusy=false,factorySessionState=null;
function clearFactorySession(){factorySessionState?.key.fill(0);factorySessionState=null;}
function factoryMode(){return $('hotspotFactory').checked;}
function renderFactoryMode(){$('factoryFields').hidden=!factoryMode();$('factoryOwnershipLabel').hidden=!factoryMode();$('legacyFields').hidden=factoryMode();$('factoryNetworkChoice').disabled=$('factorySsid').disabled=$('factoryWifiPassword').disabled=$('factoryResume').checked;}
function readHotspotPending(){try{return JSON.parse(sessionStorage.getItem(hotspotPendingKey)||'null');}catch{return null;}}
function writeHotspotPending(row){try{if(row)sessionStorage.setItem(hotspotPendingKey,JSON.stringify(row));else sessionStorage.removeItem(hotspotPendingKey);}catch{}}
function hotspotNotice(message){$('hotspotStatus').textContent=message;}
function hotspotAccountFields(){
 $('hotspotAccountFields').hidden=!!demoCloud?.signedIn;
 $('hotspotAccountStatus').textContent=demoCloud?.signedIn?'Signed in as '+demoCloud.account.name:'Connect to your Cloud account to register the relay.';
}
function renderFactoryDiscovery(value){
 const select=$('factoryNetworkChoice'),old=$('factorySsid').value;
 select.replaceChildren(new Option('Enter manually',''));
 $('factoryCurrentNetwork').textContent='Not yet checked';
 if(!value)return;
 try{
  factoryTicket(value);
  const {current,networks}=parseFactoryDiscovery(value);
  $('factoryCurrentNetwork').textContent=current||(value.includes('\nNETS.')?'Not configured':'Not reported');
  for(const n of networks)select.add(new Option(n.ssid+' ('+n.rssi+' dBm'+(n.secured?', secured':', open')+')',n.ssid));
  if(!old&&current)$('factorySsid').value=current;
  select.value=networks.some(n=>n.ssid===$('factorySsid').value)?$('factorySsid').value:'';
 }catch{}
}
function hotspotClear(){
 clearFactorySession();$('factoryResume').checked=false;
 for(const id of ['factoryId','factoryTicket','factorySsid','factoryWifiPassword','factoryPasswordValue','factoryWifiBundle','factoryProof','hotspotLegacyCode','hotspotCode','hotspotTicket','hotspotPasswordValue','hotspotBundle','hotspotUsername','hotspotEmail','hotspotAccountPassword'])$(id).value='';
 for(const id of ['factoryPasswordLabel','factoryCopyPassword','factoryWifiBundleLabel','factoryCopyWifi','hotspotPasswordLabel','hotspotCopyPassword','hotspotBundleLabel','hotspotCopyBundle'])$(id).hidden=true;
 renderFactoryDiscovery('');renderFactoryMode();
}
function openHotspot(){
 if(!realAccountMode||hotspotBusy)return;
 hotspotClear();hotspotAccountFields();
 hotspotNotice(readHotspotPending()?'A previous setup is pending. Reconnect to normal internet access and check Cloud contact, or start again.':'');
 $('relayHotspotDialog').showModal();
}
async function hotspotAction(task){
 if(hotspotBusy||cloudAccountBusy||relaySetupBusy||cloudSaveBusy||remoteWriteBusy)return;
 hotspotBusy=true;relaySetupBusy=true;
 const controls=[...$('relayHotspotDialog').querySelectorAll('button,input,textarea,select')],previous=controls.map(c=>c.disabled);
 controls.forEach(c=>c.disabled=true);
 try{await task();}catch(error){hotspotNotice(error.message??String(error));}
 finally{hotspotBusy=false;relaySetupBusy=false;controls.forEach((c,i)=>c.disabled=previous[i]);}
}
async function copyHotspot(id){
 const value=$(id).value;if(!value)return;
 try{await navigator.clipboard.writeText(value);hotspotNotice('Copied.');}
 catch{$(id).focus();$(id).select();hotspotNotice('Select and copy the displayed text.');}
}
let networkRelayBusy=false,networkRelayPending=null,networkRelayCancelled=false;
const pairStatus=s=>{$('networkRelayStatus').textContent=s;};
function networkRelayAccount(){
 $('networkRelayAccountFields').hidden=!!demoCloud?.signedIn;
 $('networkRelayAccountStatus').textContent=demoCloud?.signedIn?'Signed in as '+demoCloud.account.name:'Enter your existing Cloud account or create one.';
 $('networkRelayFind').textContent=demoCloud?.signedIn?'Find Relays':'Connect to Cloud & Find Relays';
}
function openNetworkRelay(){
 if(!realAccountMode||networkRelayBusy)return;
 for(const id of ['networkRelaySetupId','networkRelayCode','networkRelayUser','networkRelayPassword','networkRelayEmail'])$(id).value='';
 $('networkRelayList').replaceChildren(new Option('Search for relays',''));
 $('networkRelayManual').open=false;
 const linked=location.hash.match(/^#relay-setup=([0-9a-f]{12}-[0-9a-f]{16})$/i);
 if(linked){$('networkRelaySetupId').value=linked[1];$('networkRelayManual').open=true;}
 pairStatus('');$('networkRelayCheck').hidden=!networkRelayPending;
 networkRelayAccount();$('networkRelayDialog').showModal();
 if(demoCloud?.signedIn&&!linked)void networkRelayAction(findNetworkRelays);
}
$('addRelayHotspot').onclick=openNetworkRelay;
const localRegistration=relayRegistration({url:deployment.cloudUrl});
const localRelayDialog=$('localRelayDialog'),localRelayFields=['localRelaySetupId','localRelayCode','localRelayPasswordValue','localSensorMac','localRelayTicket','localRelayBundle','localSensorBackup'];
function closeLocalRelay(){for(const id of localRelayFields)$(id).value='';$('localRelayStatus').textContent='';localRelayDialog.close();}
function renderLocalRegistrations(){
 const root=$('localRegisteredRelays');root.replaceChildren();
 for(const mac of load('localSensorBackups',[]).filter(x=>relaySensorAuth.owns(x))){
  const card=el('article',null,'tank');card.append(el('strong','Sensor '+mac),el('p','Ownership saved on this phone'));
  card.append(button('Remove Sensor',async()=>{if(!confirm('Request ownership removal even if the sensor is unavailable?'))return;try{await relaySensorAuth.requestRelease(mac);save('localSensorBackups',load('localSensorBackups',[]).filter(x=>x!==mac));renderLocalRegistrations();$('localRelayStatus').textContent='Removal pending. The next registration will reset the sensor.';}catch(e){$('localRelayStatus').textContent=e.message;}}));root.append(card);
 }
 for(const row of relays.filter(r=>r.localRegistered&&localRegistration.registered(r.id))){
  const card=el('article',null,'tank');card.append(el('strong',row.name??'My Relay'),el('p',row.id+' · '+(row.registrationStatus??'registered')));
  card.append(button('Open Local Readings',()=>window.location.assign(relayLanUrl(row.id))),button('Check registration',async()=>{try{const result=await localRegistration.status(row.id);row.registrationStatus=result.status;save('relays',relays);renderLocalRegistrations();}catch(e){$('localRelayStatus').textContent=e.message;}}),
   button('Remove Relay',async()=>{if(!confirm('Request removal of this relay even if it is unavailable? The next owner will need to reset it and register again.'))return;try{const result=await localRegistration.remove(row.id);relays=relays.filter(r=>r.id!==row.id);save('relays',relays);renderLocalRegistrations();renderRelays();$('localRelayStatus').textContent='Removal pending. The next owner may reset and register the relay.';}catch(e){$('localRelayStatus').textContent=e.message;}}));
  root.append(card);
 }
}
$('localRelayRegister').onclick=async()=>{const b=$('localRelayRegister');if(b.disabled)return;b.disabled=true;
 try{const result=await localRegistration.claim($('localRelaySetupId').value,$('localRelayCode').value);
  const previous=relays.find(r=>r.id===result.relayId);relays=[...relays.filter(r=>r.id!==result.relayId),{...previous,id:result.relayId,name:previous?.name??'My Relay',tankIds:previous?.tankIds??[],localRegistered:true,registrationStatus:result.status}];save('relays',relays);
  renderLocalRegistrations();renderRelays();$('localRelayStatus').textContent=result.status==='registered'?'Relay registered. Connect to its protected Wi-Fi.':'Registration accepted. Wait for the relay to restart in protected local-monitoring mode.';
 }catch(e){$('localRelayStatus').textContent=e.message;}finally{b.disabled=false;}
};
$('localRelayAccess').onclick=()=>{for(const id of localRelayFields)$(id).value='';$('localRelayStatus').textContent='';renderLocalRegistrations();localRelayDialog.showModal();};
$('localRelayClose').onclick=closeLocalRelay;
localRelayDialog.addEventListener('cancel',e=>{e.preventDefault();closeLocalRelay();});
$('localRelayPassword').onclick=async()=>{try{$('localRelayPasswordValue').value=await hotspotPassword($('localRelayCode').value);$('localRelayStatus').textContent='Connect to the protected relay Wi-Fi.';}catch(e){$('localRelayStatus').textContent=e.message;}};
$('localRelayGenerate').onclick=async()=>{try{const credential=await relaySensorAuth.exportLocalCredential($('localSensorMac').value);$('localRelayBundle').value=await buildLocalSensorPackage($('localRelayTicket').value,$('localRelayCode').value,credential);$('localRelayStatus').textContent='Encrypted package ready.';}catch(e){$('localRelayStatus').textContent=e.message;}};
$('localSensorBackupImport').onclick=async()=>{try{
 const {relayId,backup}=await openSensorBackup($('localSensorBackup').value,$('localRelayCode').value);
 if(!localRegistration.registered(relayId))throw Error('Register this relay on this phone before importing a sensor ownership backup.');
 const mac=await relaySensorAuth.importLocalBackup(backup);save('localSensorBackups',[...new Set([...load('localSensorBackups',[]),mac])]);
 $('localSensorBackup').value='';renderLocalRegistrations();$('localRelayStatus').textContent='Sensor ownership saved on this phone. You can remove it later even when the relay is unavailable.';
 }catch(e){$('localRelayStatus').textContent=e.message;}};
 $('localRelayCopy').onclick=async()=>{try{await navigator.clipboard.writeText($('localRelayBundle').value);$('localRelayStatus').textContent='Copied.';}catch{$('localRelayBundle').focus();$('localRelayBundle').select();$('localRelayStatus').textContent='Select and copy the package.';}};
for(const id of ['localRelayCode','localSensorMac','localRelayTicket'])$(id).addEventListener('input',()=>{$('localRelayBundle').value='';if(id==='localRelayCode')$('localRelayPasswordValue').value='';});
$('networkRelayLegacy').onclick=()=>{$('networkRelayDialog').close();openHotspot();};
$('networkRelayClose').onclick=()=>{if(!networkRelayBusy)$('networkRelayDialog').close();};
$('networkRelayCancel').onclick=()=>{networkRelayCancelled=true;pairStatus('Cancelling claim…');};
$('networkRelayDialog').addEventListener('cancel',e=>{if(networkRelayBusy){e.preventDefault();if(!$('networkRelayCancel').hidden)networkRelayCancelled=true;}});
async function networkRelayAction(fn){
 if(networkRelayBusy||relaySetupBusy||cloudAccountBusy)return;
 networkRelayBusy=relaySetupBusy=true;networkRelayCancelled=false;
 const controls=[...$('networkRelayDialog').querySelectorAll('input,button,select')].filter(x=>x.id!=='networkRelayCancel');const previous=controls.map(x=>x.disabled);controls.forEach(x=>x.disabled=true);
 try{await fn();}catch(e){pairStatus(e.message??String(e));}finally{networkRelayBusy=relaySetupBusy=false;controls.forEach((x,i)=>x.disabled=previous[i]);$('networkRelayCancel').hidden=true;}
}
async function ensureNetworkRelayAccount(){
 if(demoCloud.signedIn)return;
 const user=$('networkRelayUser').value.trim(),password=$('networkRelayPassword').value,email=$('networkRelayEmail').value.trim();
 if(!validUsername(user)||!validLoginPassword(password))throw Error('Enter a valid Cloud username and password.');
 if(email&&!validEmail(email))throw Error(EMAIL_RULE);
 if(remoteRefresh)await remoteRefresh;
 await demoCloud.connectRelayAccount(deployment.cloudUrl,user,password,email);
 $('networkRelayPassword').value='';accountConfigSync=null;cloudFormAccount=null;remoteViewer=true;networkRelayAccount();renderCloud();
}
async function findNetworkRelays(){
 pairStatus('Searching for available relays…');
 await ensureNetworkRelayAccount();
 const result=await demoCloud.networkRelays(),select=$('networkRelayList');
 const previous=select.value;select.replaceChildren(new Option('Select a relay',''));
 for(const r of result.relays??[]){if(/^[0-9A-F]{12}$/i.test(r.relayId)){const option=new Option(r.name,r.relayId);option.dataset.claimMode=r.claimMode??'legacy';select.add(option);}}
 if([...select.options].some(o=>o.value===previous&&previous))select.value=previous;
 else if(select.options.length===2)select.selectedIndex=1;
 pairStatus(select.options.length>1?'Select the relay and enter its ownership code.':'No available relay found. If it was removed, check for its TroutSense-Setup Wi-Fi hotspot and reconnect it to your home network first. If already connected, power-cycle the relay and search again. Both devices must be on the same network; the alternative setup link is also available.');
}
$('networkRelayFind').onclick=()=>networkRelayAction(findNetworkRelays);
async function waitForRelayConfirmation(id,code,owner){
 const {requestId}=await demoCloud.requestRelayButton(id,code);let confirmed=false;
 $('networkRelayCancel').hidden=false;pairStatus('Waiting for the relay to receive the claim request…');
 const deadline=Date.now()+120000;
 try{
  while(Date.now()<deadline){
   if(networkRelayCancelled)throw Error('Claim cancelled.');
   if(demoCloud.active!==owner)throw Error('Cloud account changed.');
   const {status}=await demoCloud.relayButtonStatus(requestId);
   if(networkRelayCancelled)throw Error('Claim cancelled.');
   if(status==='confirmed'){confirmed=true;return requestId;}
   if(status==='expired')throw Error('Confirmation timed out. Try again.');
   if(status==='ready')pairStatus('The relay is confirming automatically. Keep it powered on.');
   await new Promise(r=>setTimeout(r,1500));
  }
  throw Error('Confirmation timed out. Try again.');
 }finally{if(!confirmed&&demoCloud.active===owner)try{await demoCloud.cancelRelayButton(requestId);}catch{}}
}
$('networkRelayForm').onsubmit=e=>{e.preventDefault();void networkRelayAction(async()=>{
 const raw=$('networkRelaySetupId').value.trim(),match=raw.match(/^([0-9a-f]{12})-([0-9a-f]{16})$/i);
 if(raw&&!match)throw Error('Invalid Relay Setup ID. Use Find Relays or enter the complete setup ID.');
 const id=match?match[1].toUpperCase():$('networkRelayList').value,code=ownershipCode($('networkRelayCode').value);
 if(!id)throw Error('Find and select a relay first.');
 await ensureNetworkRelayAccount();
 const owner=demoCloud.active,claimStartedAt=Date.now();
 if(match)await demoCloud.networkClaim(id,code,match[2].toLowerCase());
 else{
  if($('networkRelayList').selectedOptions[0]?.dataset.claimMode!=='automatic')throw Error('Update this relay to firmware 0.1.22 or newer for automatic registration, or use its alternative setup link.');
  const buttonClaim=await waitForRelayConfirmation(id,code,owner);
  $('networkRelayCancel').hidden=true;
  if(networkRelayCancelled){try{await demoCloud.cancelRelayButton(buttonClaim);}catch{}throw Error('Claim cancelled.');}
  await demoCloud.networkButtonClaim(id,code,buttonClaim);
 }
 if(owner!==demoCloud.active)throw Error('Cloud account changed.');
 // A successful new claim supersedes legacy removal intents for this ID.
 clearLegacyRelayRelease(owner,id);
 networkRelayPending={id,owner,startedAt:claimStartedAt};$('networkRelayCode').value='';$('networkRelaySetupId').value='';
 if(/^#relay-setup=/i.test(location.hash))history.replaceState(null,'',location.pathname+location.search);
 pairStatus('Relay registered. Waiting for the relay to confirm its Cloud connection.');$('networkRelayCheck').hidden=true;
 remoteViewer=true;void refreshRemoteCloud();
 // Cloud registration can precede the first device health report by a few seconds.
 // Check automatically, retaining a manual retry only if the device is slow.
 const checkUntil=Date.now()+30000;
 while(Date.now()<checkUntil&&networkRelayPending){
  if(await checkNetworkRelayConnection())return;
  await new Promise(r=>setTimeout(r,2000));
 }
 $('networkRelayCheck').hidden=!networkRelayPending;
});};
async function checkNetworkRelayConnection(){
 const pending=networkRelayPending;if(!pending||pending.owner!==demoCloud.active)throw Error('Connect to the same Cloud account first.');
 const registry=await refreshCloudRelayRegistry(pending.owner);const r=registry?.find(row=>row.relayId===pending.id);
 if(r?.releasePending){pairStatus('Cloud reset still pending. Reconnect the relay using its original ownership code; do not remove it again.');return false;}
 if(!r?.health?.wifiConnected||!r.lastSeen||Number(new Date(r.lastSeen))<pending.startedAt-5000||Date.now()-Number(new Date(r.lastSeen))>120000){pairStatus('Waiting for the relay to report. Keep it powered and connected to Wi-Fi.');return false;}
 $('myRelaysPanel').open=true;
 pairStatus('Relay online · Firmware '+r.health.firmwareVersion);networkRelayPending=null;$('networkRelayCheck').hidden=true;
 void refreshAfterPending(()=>remoteRefresh,refreshRemoteCloud);return true;
}
$('networkRelayCheck').onclick=()=>networkRelayAction(checkNetworkRelayConnection);
let discoveryBusy=false,relaySensorTarget=null,relaySensorBusy=false,relayDiscoveryData=null,relaySensorCancelAction=null;
const relaySensorAuth=sensorAuthorization({url:deployment.cloudUrl,account:()=>demoCloud?.active,accountRequest:(action,body)=>demoCloud.sensorOwnership(action,body)});
const sensorBytes=hex=>Uint8Array.from(hex.match(/../g)??[],x=>parseInt(x,16));
const sensorHex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
async function relaySensorSession(relayId,mac,fn,report,cancelled=()=>false,onConnected=()=>{}){
 const session=sensorHex(crypto.getRandomValues(new Uint8Array(16))),owner=demoCloud.active;
 const scope=bluetoothScope();
 const {command,close}=relaySessionCommands({cloud:demoCloud,relayId,mac,session,owner,report,cancelled,onJob:job=>scope?.trackRelayJob(job),confirmRecovery:()=>confirm('A previous relay session finished but did not close. If no other phone is using the relay, select OK to release that session and continue.')} );
 const off=scope?.onCancel(()=>close());
 report('Waiting for the sensor’s Bluetooth announcement…');
 let initial=null,chunks=[];
 try{
  initial=await command('open');onConnected();
  const io={read:async()=>{if(initial){const v=initial;initial=null;return sensorBytes(v);}const batch=chunks;chunks=[];return sensorBytes(await command('exchange',batch));},write:async data=>{if(chunks.length===8){await command('exchange',chunks.splice(0));initial=null;}chunks.push(sensorHex(data));}};
  report('Sensor connected. Verifying ownership…');
  const result=await fn(io);if(chunks.length)await command('exchange',chunks.splice(0));return result;
 }finally{off?.();await close();}
}
function openRelaySensor(relayId,mac){
 if(relaySensorBusy)return;relaySensorTarget={relayId,mac};
 $('relaySensorIdentity').textContent='XM126 - '+mac;
 $('relaySensorCode').value='';$('relaySensorName').value='';$('relaySensorFull').value='1.5';$('relaySensorEmpty').value='';$('relaySensorStatus').textContent='';$('relaySensorElapsed').hidden=true;
 $('relaySensorDialog').showModal();
}
$('relaySensorCancel').onclick=()=>{if(relaySensorBusy)relaySensorCancelAction?.();else $('relaySensorDialog').close();};
$('relaySensorDialog').addEventListener('cancel',e=>{if(relaySensorBusy){e.preventDefault();relaySensorCancelAction?.();}});
// The selected relay is the transport for sensor discovery and authorization;
// the phone never opens a Bluetooth connection in this flow.
const relaySensorMacKey=mac=>String(mac??'').replaceAll(':','').toUpperCase();
const sameRelaySensor=(a,b)=>relaySensorMacKey(a)===relaySensorMacKey(b);
const assertSensorAccount=owner=>{if(!demoCloud?.signedIn||demoCloud.active!==owner)throw Error('Cloud account changed. Reopen sensor setup.');};
async function assignSensorToRelay(owner,relayId,tank){
 assertSensorAccount(owner);
 const config=await demoCloud.readAccountConfiguration();
 const current=(config.tanks??[]).find(t=>t.id===tank.id&&sameRelaySensor(t.sensorMac,tank.sensorMac));
 if(!current)throw Error('The tank is not saved to this account. Refresh and retry.');
 const registry=await refreshCloudRelayRegistry(owner),relay=registry?.find(r=>r.relayId===relayId);
 assertSensorAccount(owner);
 if(!relay||relay.releasePending)throw Error('The relay is not available. The tank is saved; retry assignment when the relay is available.');
 if(!relay.tankIds.includes(current.id)){
  const chosen=(config.tanks??[]).filter(t=>relay.tankIds.includes(t.id)||t.id===current.id);
  await demoCloud.saveRelaySettings(relayId,chosen,relay.name,relay.tankIds,relay.name);
 }
 const confirmed=await refreshCloudRelayRegistry(owner);
 assertSensorAccount(owner);
 if(!confirmed?.some(r=>r.relayId===relayId&&r.tankIds.includes(current.id)))throw Error('Tank saved, but relay assignment is not confirmed. Retry assignment.');
 // Wait out an older poll and fetch again rather than returning stale tank data.
 await refreshAfterPending(()=>remoteRefresh,refreshRemoteCloud);
 assertSensorAccount(owner);
 renderRelayDiscoveryResults();
 $('myTanksPanel').open=true;$('myRelaysPanel').open=true;
}
$('relaySensorForm').onsubmit=e=>{e.preventDefault();void run(async()=>{
 if(relaySensorBusy||!relaySensorTarget)return;
 relaySensorBusy=true;
 const {relayId,mac}=relaySensorTarget,owner=demoCloud.active,controls=[...$('relaySensorDialog').querySelectorAll('input,button')],elapsed=$('relaySensorElapsed');
 controls.forEach(x=>x.disabled=true);
 let cancelled=false,committing=false;
 const checkCancelled=()=>{if(cancelled)throw new DOMException('Sensor connection cancelled.','AbortError');};
 $('relaySensorCancel').disabled=false;
 relaySensorCancelAction=()=>{if(committing)return;cancelled=true;$('relaySensorDialog').close();status('Sensor setup cancelled. The relay may need a moment to close its Bluetooth session.');};
 const progress=createOperationProgress(operationEstimate({operation:'claimSensor',throughRelay:true,connectionSeconds:expectedSensorConnectionSeconds(mac)}));
 const tick=()=>paintOperationProgress(elapsed,progress);
 elapsed.hidden=false;tick();const timer=setInterval(tick,1000);
 const report=s=>{$('relaySensorStatus').textContent=s;if(s.startsWith('Sensor connected'))progress.phase(1);if(/Ownership verified|Tank saved/.test(s))progress.phase(2);tick();};
 let savedTank=null;
 try{
  let code;try{code=ownershipCode($('relaySensorCode').value);}catch{throw Error('Enter the eight-character sensor ownership code from its label.');}
  const name=$('relaySensorName').value.trim(),fullMm=Number($('relaySensorFull').value)*25.4,emptyMm=Number($('relaySensorEmpty').value)*25.4;
  if(!name||!Number.isFinite(fullMm)||!Number.isFinite(emptyMm)||fullMm<0||emptyMm<=fullMm||emptyMm>15000)throw Error('Enter a valid tank name and full and empty distances.');
  assertSensorAccount(owner);if(!demoCloud.owned(relayId))throw Error('Sign in to the relay account.');
  const config=await demoCloud.readAccountConfiguration();
  const existing=(config.tanks??[]).find(t=>sameRelaySensor(t.sensorMac,mac));
  if(existing&&relaySensorTarget.savedTankId!==existing.id)throw Error('This sensor is already set up. Refresh the nearby sensor list to assign its existing tank.');
  if(!existing){
   report('Checking ownership code…');
   await relaySensorAuth.syncAccount([mac]);checkCancelled();
   if(!relaySensorAuth.owns(mac))await relaySensorAuth.check(mac,code);
   checkCancelled();assertSensorAccount(owner);
   await bluetoothAction('Verify Sensor Ownership','sensor',scope=>claimWithTransfer(fn=>relaySensorSession(relayId,mac,fn,m=>{report(m);scope.report(m);},()=>cancelled||scope.signal.aborted,()=>scope.ready()),io=>relaySensorAuth.connect(io,mac,{code,claim:!relaySensorAuth.owns(mac)}),{report:m=>{report(m);scope.report(m);},check:()=>{checkCancelled();scope.check();}}),{operation:'claimSensor',throughRelay:true,expectedSeconds:expectedSensorConnectionSeconds(mac)});
   checkCancelled();assertSensorAccount(owner);
   const linked=await demoCloud.sensorOwnership('link',{sensorMac:mac});
   if(!linked.owned)throw Error('The sensor ownership is not linked to this Cloud account.');
   report('Ownership verified. Saving tank settings…');
   const current=await demoCloud.readAccountConfiguration();checkCancelled();
   if((current.tanks??[]).some(t=>sameRelaySensor(t.sensorMac,mac)))throw Error('This sensor was already set up on another phone. Refresh the nearby sensor list.');
   const tank={id:crypto.randomUUID(),name,sensorMac:mac,color:'blue',fullMm,emptyMm,alert:{...DEFAULT_ALERT}};
   checkCancelled();assertSensorAccount(owner);committing=true;$('relaySensorCancel').disabled=true;
   await demoCloud.saveAccountConfiguration([...(current.tanks??[]),tank],current.revision);
   relaySensorTarget.savedTankId=tank.id;savedTank=tank;
  }else savedTank=existing;
  checkCancelled();committing=true;$('relaySensorCancel').disabled=true;
  report('Tank saved. Confirming relay assignment…');
  await assignSensorToRelay(owner,relayId,savedTank);
  progress.complete();tick();$('relaySensorCode').value='';$('relaySensorDialog').close();status(savedTank.name+' is set up and assigned to the relay.');
  if(relayMode()){const radar=await configureTankRadar(savedTank,mac);status(savedTank.name+' is set up. '+radar);}
 }catch(e){if(!cancelled)report((savedTank?'Tank saved. Retry to finish relay assignment. ':'')+(e.message??String(e)));}finally{clearInterval(timer);relaySensorCancelAction=null;relaySensorBusy=false;controls.forEach(x=>x.disabled=false);}
});};

function registeredDiscoveryRelays(){
 if(demoMode||!realAccountMode)return [];
 return (cloudView?.relays??[]).filter(r=>r.relayId&&!r.releasePending);
}
function renderRelayDiscovery(){
 const panel=$('relaySensorDiscovery'),select=$('relayDiscoveryChoice'),old=select.value;
 const registered=registeredDiscoveryRelays(),signedIn=!!demoCloud?.signedIn,available=signedIn?registered.filter(r=>demoCloud.owned(r.relayId)):[];
 // With a registered relay, Nearby Devices is relay-only, including on iOS.
 // Phone-only tanks can still be monitored via the dashboard if needed.
 $('phoneSensorDiscovery').hidden=relayMode()||registered.length>0;
 panel.hidden=!relayMode()&&!registered.length&&!phoneIsIOS();
 if(phoneIsIOS())$('phoneSensorDiscovery').hidden=true;
 const key=[cloudView?.owner??'',signedIn,available.map(r=>r.relayId+':'+r.name).join('|')].join(';');
 if(select.dataset.key!==key){
  select.dataset.key=key;select.replaceChildren(...available.map(r=>new Option(r.name??relayName(r.relayId),r.relayId)));
  if(available.some(r=>r.relayId===old))select.value=old;
  relayDiscoveryData=null;$('relayDiscoveryResults').replaceChildren();$('relayDiscoverStatus').textContent='';
 }
 $('relayDiscoveryLabel').hidden=available.length<2;
 $('relayDiscoveryHelp').textContent=!signedIn&&relays.some(r=>r.localRegistered)?'Use Local Relay Wi-Fi to view registered sensors.':!signedIn?'Connect to Cloud to find and claim sensors through your relay.':available.length===1?'Using Bluetooth on '+(available[0].name??relayName(available[0].relayId))+'.':available.length?'Choose a relay to find sensors in its Bluetooth range.':phoneIsIOS()&&!registered.length?'Add a relay for sensor discovery on iPhone or iPad.':'Waiting for the registered relay list.';
 $('relayDiscoverSensors').hidden=!available.length;
 $('relayDiscoverSensors').disabled=discoveryBusy||!available.length;
 select.disabled=discoveryBusy;
 if(relayDiscoveryData)renderRelayDiscoveryResults();
}
$('relayDiscoveryChoice').onchange=()=>{relayDiscoveryData=null;$('relayDiscoveryResults').replaceChildren();$('relayDiscoverStatus').textContent='';};
function renderRelayDiscoveryResults(){
 const data=relayDiscoveryData,root=$('relayDiscoveryResults');
 if(!data||data.owner!==demoCloud?.active||data.id!==$('relayDiscoveryChoice').value)return;
 const signature=JSON.stringify([data.sensors,(cloudView?.tanks??[]).map(t=>[t.id,t.sensorMac,t.name]),(cloudView?.relays??[]).map(r=>[r.relayId,r.tankIds]),dashboardTanks().map(t=>[t.id,tankMacs[t.id],t.name])]);
 if(data.signature===signature)return;data.signature=signature;
 root.replaceChildren();
 for(const sensor of data.sensors){
  const card=el('div',null,'tank scan-device');card.append(el('strong','XM126 - '+sensor.sensorMac),el('p',sensor.rssi+' dBm'));
  const assigned=(cloudView?.tanks??[]).find(t=>sameRelaySensor(t.sensorMac,sensor.sensorMac))??dashboardTanks().find(t=>sameRelaySensor(t.sensorMac??tankMacs[t.id],sensor.sensorMac));
  if(assigned){
   card.append(el('p','Already Defined As '+assigned.name,'assigned'));
   const remote=(cloudView?.tanks??[]).find(t=>t.id===assigned.id);
   if(remote&&!cloudView?.relays.some(r=>r.relayId===data.id&&r.tankIds.includes(remote.id)))card.append(button('Assign to Relay',async()=>{
    if(relaySensorBusy)return;relaySensorBusy=true;
    try{assertSensorAccount(data.owner);const linked=await demoCloud.sensorOwnership('link',{sensorMac:remote.sensorMac});if(!linked.owned)throw Error('Sensor ownership is not linked to this account. Claim it before assigning.');
     await assignSensorToRelay(data.owner,data.id,remote);status(remote.name+' assigned to the relay.');
    }finally{relaySensorBusy=false;}
   }));
  }else card.append(button('Set Up Tank',()=>openRelaySensor(data.id,sensor.sensorMac)));
  root.append(card);
 }
}
$('relayDiscoverSensors').onclick=()=>run(async()=>{
 if(discoveryBusy)return;
 const id=$('relayDiscoveryChoice').value,owner=demoCloud?.active;
 if(!id||!owner||!demoCloud.owned(id))throw Error('Connect to Cloud and register a relay first.');
 await bluetoothAction('Discover Nearby Sensors','relay',async scope=>{
  discoveryBusy=true;$('relayDiscoverSensors').disabled=true;$('relayDiscoveryChoice').disabled=true;
  const statusEl=$('relayDiscoverStatus'),root=$('relayDiscoveryResults');
  relayDiscoveryData=null;root.replaceChildren();
  const started=Date.now(),deadline=started+75000;
  let data=null,lastError=null;
  const current=()=>!scope.signal.aborted&&owner===demoCloud?.active&&demoCloud?.signedIn&&$('relayDiscoveryChoice').value===id;
  const tick=()=>{if(current()){const message=relayDiscoveryMessage(data,{elapsed:Math.floor((Date.now()-started)/1000),error:lastError});scope.report(message,{phase:'action'});}};
  tick();const timer=setInterval(tick,1000);
  try{
   // Preserve compatibility with legacy long sensor cycles and cloud refresh cadence.
   do{
    scope.check();assertSensorAccount(owner);if(!current())throw Error('Relay selection changed.');
    const abort=new AbortController(),remove=scope.onCancel(()=>abort.abort()),timeout=setTimeout(()=>abort.abort(),Math.min(8000,Math.max(1,deadline-Date.now())));
    try{data=await demoCloud.nearbySensors(id,{signal:abort.signal});lastError=null;}
    catch(error){scope.check();if(error.status===401||error.status===403)throw error;lastError=error.message??String(error);}
    finally{clearTimeout(timeout);remove();}
    scope.check();assertSensorAccount(owner);if(!current())throw Error('Relay selection changed.');
    if(data?.sensors?.length||Date.now()>=deadline)break;
    tick();await new Promise(r=>setTimeout(r,Math.min(2000,Math.max(0,deadline-Date.now()))));
   }while(Date.now()<deadline);
   if(lastError)throw Error(lastError);
   relayDiscoveryData={id,owner,sensors:data?.sensors??[]};
   renderRelayDiscoveryResults();
   statusEl.textContent=relayDiscoveryMessage(data,{done:true});
  }finally{clearInterval(timer);discoveryBusy=false;renderRelayDiscovery();}
 },{operation:'relayDiscovery',throughRelay:true});
});
$('hotspotFactory').onchange=()=>{hotspotClear();hotspotNotice('');};
$('factoryPassword').onclick=()=>hotspotAction(async()=>{
 $('factoryPasswordValue').value=await factoryHotspotPassword($('factoryId').value);
 $('factoryPasswordLabel').hidden=$('factoryCopyPassword').hidden=false;
});
$('factoryCopyPassword').onclick=()=>copyHotspot('factoryPasswordValue');
$('factoryCopyWifi').onclick=()=>copyHotspot('factoryWifiBundle');
function invalidateFactoryBundle(){ $('factoryWifiBundle').value=$('factoryProof').value='';$('factoryWifiBundleLabel').hidden=$('factoryCopyWifi').hidden=true; }
$('factoryId').oninput=()=>{clearFactorySession();invalidateFactoryBundle();$('factoryTicket').value=$('factorySsid').value=$('factoryWifiPassword').value='';renderFactoryDiscovery('');};
$('factoryTicket').oninput=()=>{
 let same=false;
 try{const t=factoryTicket($('factoryTicket').value);same=!!factorySessionState&&t.id===factorySessionState.id&&t.nonce===factorySessionState.nonce&&t.pub===factorySessionState.pub;}catch{}
 if(!same){clearFactorySession();invalidateFactoryBundle();}
 renderFactoryDiscovery($('factoryTicket').value);
};
$('factorySearch').onclick=()=>{window.open('http://192.168.4.1/search-wifi','_blank','noopener');hotspotNotice('Join the relay hotspot first. After the search completes, copy the setup challenge and network list.');};
$('factoryNetworkChoice').onchange=()=>{const selected=$('factoryNetworkChoice').value;if(selected&&$('factorySsid').value!==selected){$('factorySsid').value=selected;$('factoryWifiPassword').value='';invalidateFactoryBundle();}};
$('factorySsid').oninput=()=>{$('factoryNetworkChoice').value=$('factorySsid').value;invalidateFactoryBundle();};
$('factoryWifiPassword').oninput=invalidateFactoryBundle;
$('factoryResume').onchange=()=>{invalidateFactoryBundle();renderFactoryMode();};
$('factoryBuildWifi').onclick=()=>hotspotAction(async()=>{
 if(!factorySessionState)factorySessionState=await factorySession($('factoryTicket').value,$('factoryId').value);
 $('factoryWifiBundle').value=await factoryWifiPackage(factorySessionState,$('factorySsid').value,$('factoryWifiPassword').value,$('factoryResume').checked);
 $('factoryWifiPassword').value='';$('factoryProof').value='';
 $('factoryWifiBundleLabel').hidden=$('factoryCopyWifi').hidden=false;
 hotspotNotice('Copy the encrypted Wi-Fi package to the relay portal. No ownership code or Cloud registration is needed yet.');
});
$('hotspotPassword').onclick=()=>hotspotAction(async()=>{
 $('hotspotPasswordValue').value=await hotspotPassword($('hotspotLegacyCode').value);
 $('hotspotPasswordLabel').hidden=$('hotspotCopyPassword').hidden=false;
 hotspotNotice('Join the relay setup Wi-Fi using this password.');
});
$('hotspotCopyPassword').onclick=()=>copyHotspot('hotspotPasswordValue');
$('hotspotCopyBundle').onclick=()=>copyHotspot('hotspotBundle');
$('hotspotLegacyCode').oninput=()=>{
 $('hotspotPasswordValue').value=$('hotspotBundle').value='';
 for(const id of ['hotspotPasswordLabel','hotspotCopyPassword','hotspotBundleLabel','hotspotCopyBundle'])$(id).hidden=true;
};
$('hotspotTicket').oninput=()=>{$('hotspotBundle').value='';$('hotspotBundleLabel').hidden=$('hotspotCopyBundle').hidden=true;};
$('hotspotPrepare').onclick=()=>hotspotAction(async()=>{
 const initial=factoryMode(),code=ownershipCode($(initial?'hotspotCode':'hotspotLegacyCode').value),ticket=$('hotspotTicket').value,proof=$('factoryProof').value;
 const {id}=initial?await verifyFactoryWifi(factorySessionState,proof):await verifyHotspotTicket(ticket,code);
 hotspotNotice(initial?'Relay Wi-Fi connection verified. Connecting to Cloud…':'Relay ownership verified. Connecting to Cloud…');
 if(!demoCloud.signedIn){
  const user=$('hotspotUsername').value.trim(),password=$('hotspotAccountPassword').value,email=$('hotspotEmail').value.trim();
  if(!validUsername(user)||!validLoginPassword(password))throw Error('Enter a valid Cloud username and password.');
  if(email&&!validEmail(email))throw Error(EMAIL_RULE);
  if(remoteRefresh)await remoteRefresh;
  await demoCloud.connectRelayAccount(deployment.cloudUrl,user,password,email);
  accountConfigSync=null;cloudFormAccount=null;remoteViewer=true;
  $('hotspotAccountPassword').value='';
  hotspotAccountFields();renderCloud();
 }
 const owner=demoCloud.active;
 await demoCloud.refreshRelays();
 const already=demoCloud.owned(id),prior=already?demoCloud.relayState(id):null;
 if(prior?.lastSeen&&!confirm('This relay has previously reported to Cloud. Reconfiguring its credential will interrupt it until the new hotspot setup finishes. Continue?')){hotspotNotice('Cancelled. Existing relay unchanged.');return;}
 if(!already)await demoCloud.claim(id,code,undefined,false,true);
 if(owner!==demoCloud.active||!demoCloud.owned(id))throw Error('Cloud account changed. Restart setup.');
 const after=Date.now();
 try{
  const token=await demoCloud.physicalCredential(id,code);
  if(owner!==demoCloud.active)throw Error('Cloud account changed. Restart setup.');
  $('hotspotBundle').value=initial?await factoryClaimPackage(factorySessionState,proof,code,deployment.cloudUrl,token):await buildHotspotPackage(ticket,code,deployment.cloudUrl,token);
  writeHotspotPending({id,owner,after});
 }finally{demoCloud.forgetPhysicalCredential(id);}
 $('hotspotBundleLabel').hidden=$('hotspotCopyBundle').hidden=false;
 hotspotNotice('Cloud registration prepared. Copy the encrypted setup package and complete setup on the relay hotspot.');
 remoteViewer=true;void refreshRemoteCloud();
});
$('hotspotCheck').onclick=()=>hotspotAction(async()=>{
 const pending=readHotspotPending();
 if(!pending||!demoCloud?.signedIn||pending.owner!==demoCloud.active)throw Error('Prepare a setup package first and return using the same Cloud account.');
 await demoCloud.refreshRelays();
 const relay=demoCloud.relayState(pending.id),health=relay?.health;
 const last=Number(new Date(health?.lastCloudContact??relay?.lastSeen??0));
 if(!relay||!health||!Number.isFinite(last)||last<pending.after||!['0.1.14','0.1.15','0.1.16','0.1.17','0.1.18'].includes(health.firmwareVersion)){
  hotspotNotice('Waiting for a fresh hotspot-test firmware Cloud health report. Make sure the relay joined your network, then check again.');return;
 }
 writeHotspotPending(null);hotspotClear();
 hotspotNotice('Relay online · Firmware '+health.firmwareVersion+' · Cloud contact '+new Date(last).toLocaleString());
 remoteViewer=true;await refreshRemoteCloud();
});
$('hotspotClose').onclick=()=>{if(!hotspotBusy){hotspotClear();$('relayHotspotDialog').close();}};
$('relayHotspotDialog').addEventListener('cancel',event=>{event.preventDefault();$('hotspotClose').click();});
function openRelay(id,{sample=false}={}){
 if(liveDemo&&demoCloud?.signedIn&&existingVirtualRelayIds().length&&!demoCloud.owned(id)){if(remoteViewer){$('demoSettings').open=true;$('resumeVirtualRelay').closest('details').open=true;updateResumeRelayControls();}throw Error('An existing virtual relay is registered. Resume it in Demo Settings → Cloud API Activity; no ownership code is needed.');}
 remoteRelayEdit=null;const shared=cloudView?.relays.find(r=>r.relayId===id),local=relays.some(r=>r.id===id);if(shared&&!local&&(!demoMode||!nearbyRelays.has(id)))return openCloudRelay(shared);if(!demoMode&&!local&&demoCloud?.account?.relayIds?.includes(id))throw Error('This relay is already registered to your Cloud account. Wait for Cloud settings to load and open My Relays.');$('relayLiveHelp').textContent='Connect to Cloud first. Then choose local 2.4 GHz Wi-Fi.';
 if(demoMode&&!demo.phoneInRange)throw Error('Move the simulated phone into Bluetooth range to configure the relay.');
 if(demoMode&&demo.relay.busy)throw Error('Wait for the relay firmware update to finish before changing setup.');
 const r=relays.find(x=>x.id===id);if(!r&&!nearbyRelays.has(id)&&!sample)throw Error('Discover a relay first.');
 editingRelay=id;relayWifiEditing=false;dialogStatus();clearRelayErrors();resetRelayPasswordVisibility();const f=$('relayForm').elements;$('relayTitle').textContent=r?'Relay Setup':'Add Relay';
 $('relayIdentity').textContent=relayName(id);f.name.value=r?.name??'My Relay';$('removeRelay').hidden=!r;
 $('relayDemoWifi').hidden=!demoMode;$('relayLiveHelp').hidden=demoMode;$('relayLiveWifi').hidden=demoMode;$('relayScanWifi').hidden=!androidMonitor;resetRelayWifiChoices();
 $('relayCurrentSsid').value=r?.wifiIp?r?.network??'':'';$('relayDemoCurrentSsid').value=r?.network??'';$('relayLiveSsid').value=r?.network??'';$('relayWifiPassword').value='';$('relayLocalCode').value='';$('relayWifiStatus').textContent=r?.wifiIp?'Last verified IP: '+r.wifiIp:'';
 const needsCloud=demoMode&&!demoCloud.owned(id);
 if(demoMode){$('relayNetwork').value=r?.network??DEMO_NETWORK;$('relayNetwork').required=needsCloud;}
 updateRelayAccountControls({initial:true});
 const selected=r?.tankIds??shared?.tankIds??tanks.map(t=>t.id);
 const root=$('relayTankChoices');root.replaceChildren();if(!tanks.length)root.append(el('p','No tanks configured yet.','muted'));
 for(const t of tanks){const label=el('label'),input=el('input');input.type='checkbox';input.value=t.id;input.checked=selected.includes(t.id);label.append(input,document.createTextNode(' '+t.name));root.append(label);}
 $('relayDialog').showModal();void loadOwnerRelayCode(id);
}
// Submit only edits. The server resolves defaults and existing preferences
// after it authenticates the account, without public username lookups.
const relayAlertEdits=new Set();
function initRelayNotifications(claiming,account){
 const box=$('relayNotifications'),f=$('relayForm').elements;
 $('relayEnablePhone').hidden=demoMode||!claiming;
 $('relayPhoneStatus').hidden=demoMode||!claiming;
 $('relayPhoneStatus').textContent=localNotificationEnabled?'Phone notifications are enabled on this device.':'Enable device notification permission for phone alerts.';
 relayAlertEdits.clear();box.hidden=!claiming;box.disabled=!claiming;
 f.enablePush.checked=account?.alerts?.enablePush??true;
 f.enableEmail.checked=account?.alerts?.enableEmail??false;
 f.notificationEmail.value=claiming?(account?.alerts?.email||account?.email||f.email.value):'';
 $('relayNotificationHelp').textContent=account?'Changes apply to all relays on this account.':'Existing accounts keep their saved settings unless you change them here.';
}
$('relayAccountEmail').addEventListener('input',e=>{
 if(!relayAlertEdits.has('notificationEmail'))$('relayForm').elements.notificationEmail.value=e.target.value;
});
$('relayNotifications').addEventListener('input',e=>relayAlertEdits.add(e.target.name));
$('relayEnablePhone').onclick=async()=>{
 if(demoMode||relaySetupBusy||cloudAccountBusy||cloudSaveBusy)return;
 const buttons=[...$('relayForm').querySelectorAll('button')];
 relaySetupBusy=true;for(const b of buttons)b.disabled=true;
 try{
  const issue=await enablePhoneNotifications();
  $('relayPhoneStatus').textContent=issue||'Phone notification permission enabled. Cloud push will be registered when you provision.';
 }finally{relaySetupBusy=false;for(const b of buttons)b.disabled=false;}
};
function relayAlertChanges(f){
 const alerts={};
 for(const name of ['enablePush','enableEmail'])if(relayAlertEdits.has(name))alerts[name]=f[name].checked;
 if(relayAlertEdits.has('notificationEmail'))alerts.email=f.notificationEmail.value.trim();
 return alerts;
}
// Owner-only code returned by the authenticated Cloud API; never copy it to local storage.
function cloudOwnedRelayCode(id){
 if(!realAccountMode||!demoCloud?.owned(id))return '';
 return transientRelayCode?.id===id&&transientRelayCode.owner===demoCloud.active?transientRelayCode.code:'';
}
async function loadOwnerRelayCode(id){
 if(!realAccountMode||!demoCloud?.owned(id))return;
 const owner=demoCloud.active;
 try{
  const code=ownershipCode(await demoCloud.readOwnershipCode(id));
  if(demoCloud.active!==owner||!demoCloud.owned(id))return;
  if(!($('relayHealthDialog').open&&healthRelayId===id)&&!($('relayDialog').open&&editingRelay===id))return;
  transientRelayCode={id,owner,code};
  if($('relayHealthDialog').open&&healthRelayId===id)renderRelayHealth();
  if($('relayDialog').open&&editingRelay===id)$('relayLocalCode').closest('label').hidden=true;
 }catch{} // Old/nonrecoverable code: manual input remains available.
}
function relayOperationCode(id,input){return ownershipCode(cloudOwnedRelayCode(id)||input.value);}
function updateRelayAccountControls({initial=false,preserveAlerts=false}={}){
 const id=editingRelay,f=$('relayForm').elements,account=demoCloud?.account;
 if(!demoMode){
  const r=relays.find(x=>x.id===id),ready=!!r?.wifiIp,needsClaim=realAccountMode&&!demoCloud.owned(id);
  const needsAccount=realAccountMode&&!account,showHardware=!needsAccount,needsDevice=realAccountMode&&(needsClaim||!r?.cloudCredentialReady);
  $('relayLiveWifi').hidden=!showHardware;
  $('relayWifiStep').textContent=ready?'Change Wi-Fi':'Connect Wi-Fi';
  if(initial||!ready)$('relayLiveWifi').open=!ready;
  $('relayWifiFields').hidden=false;$('relayChangeWifi').hidden=!ready;
  $('relayLocalCode').closest('label').hidden=!!cloudOwnedRelayCode(id);
  $('relayReconnectCloud').hidden=!showHardware||!realAccountMode||needsDevice;
  $('relayCloud').hidden=!realAccountMode;$('relayCloudLegend').textContent='1. Connect to Cloud';
  $('relayOwnershipFields').hidden=true;f.code.required=false;
  $('relayCloudDetails').hidden=false;$('relayCloudDetails').open=true;
  $('relayCloudFields').hidden=!needsAccount;
  $('relayCloudStatus').textContent=needsAccount?'Sign in or create an account. New accounts require an email address.':'Connected to Cloud as '+(account?.name??'');
  $('relayAccountSummary').textContent=account?'Signed In':'Required · Not Signed In';
  f.account.required=f.password.required=!!needsAccount;
  $('relayAccountEmailLabel').hidden=!needsAccount;$('relayAccountEmail').required=false;
  $('relayEmailStatus').hidden=!needsAccount;$('relayEmailStatus').textContent='Leave email blank for an existing account. Email verification is optional.';
  if(initial){f.account.value='';f.password.value='';f.email.value='';setPasswordVisibility($('relayShowCloudPassword'),false);}
  for(const control of $('relayCloudFields').querySelectorAll('input,button'))control.disabled=!needsAccount;
  if(!preserveAlerts)initRelayNotifications(showHardware&&needsDevice,account);
  $('relayTankField').hidden=!showHardware;
  $('saveRelay').hidden=showHardware&&needsDevice;$('saveRelay').textContent=needsAccount?'Connect to Cloud':ready?'Save':'Connect Wi-Fi';
  $('provisionRelay').hidden=!showHardware||!needsDevice;$('provisionRelay').textContent='Provision Relay';
  $('relayNetwork').required=false;
  return;
 }
 $('relayTankField').hidden=false;
 const needsCloud=demoMode&&!demoCloud.owned(id),claiming=needsCloud&&!demoCloud.registered(id),needsAccount=needsCloud&&(!account||!claiming);
 $('relayCloudLegend').textContent=demoMode?(liveDemo?'Cloud Provisioning · Live '+cloudEnvironment+' API':'Cloud Provisioning · Emulated API'):'Cloud Provisioning';
 $('relayCloud').hidden=false;$('relayCloudFields').hidden=!needsAccount;$('relayOwnershipFields').hidden=!claiming;
 $('relayCloudDetails').hidden=!needsAccount;$('relayCloudDetails').open=!!needsAccount;
 $('relayCloud').hidden=demoMode&&!claiming&&!needsAccount;
 $('relayAccountSummary').textContent=account?'Signed In':demoMode?'Required · Not Signed In':'Not Connected';
 $('relayCloudStatus').textContent=!demoMode?'Cloud provisioning will be available when the live relay service is connected.':needsAccount?(claiming?(liveDemo?'Provision signs in to your existing account or creates a new one and registers the relay.':'Provision creates or signs in to your demo account and registers the relay.'):'Enter the registered owner’s credentials, then tap Provision.'):claiming?'Provision registers the relay to your signed-in account.':'Registered.';
 f.code.required=claiming;f.account.required=f.password.required=!!needsAccount;
 if(initial)f.code.value=claiming&&!liveDemo?DEMO_CLAIM_CODE:'';
 f.password.value=initial&&needsAccount&&!account&&!liveDemo?SAMPLE_PASSWORD:'';f.account.value=needsAccount&&!liveDemo&&!account?SAMPLE_ACCOUNT:'';
 const newRegistration=demoMode&&claiming&&!account;
 $('relayAccountEmailLabel').hidden=!newRegistration;$('relayAccountEmail').required=false;
 f.email.value=newRegistration&&!liveDemo?SAMPLE_EMAIL:'';
 initRelayNotifications(claiming,account);
 $('relayEmailStatus').hidden=!newRegistration;
 if(initial)$('relayEmailStatus').textContent='Leave blank for an existing account. New accounts require an email address. Verification is optional.';
 if(demoMode&&!liveDemo)f.password.autocomplete='new-password';
 setPasswordVisibility($('relayShowCloudPassword'),false);
 for(const control of $('relayCloudFields').querySelectorAll('input,button'))control.disabled=!demoMode;
 $('saveRelay').hidden=needsCloud;$('provisionRelay').hidden=!needsCloud;$('saveRelay').textContent=demoMode?'Save':'Connect Wi-Fi & Save';
 $('provisionRelay').textContent=needsAccount?'Connect to Cloud':'Provision Relay';
 $('relayNetwork').required=needsCloud;
}
function saveDemoRelay(id,name,tankIds,network){
 const previous=relays.find(x=>x.id===id),wasConfigured=!!demoRelayConfigured(),r={id,name,tankIds,network,provisioned:demoNetworkValid(network)};
 relays=[...relays.filter(x=>x.id!==id),r];save('relays',relays);
 demo.relay.setNetwork(network);
 if(r.provisioned&&(!wasConfigured||previous?.network!==network))demo.relayOnline=true;
 deliverDemoRelay();drawDemo();
 return r;
}
if(demoMode)for(const name of DEMO_NETWORKS)if(![...$('relayNetwork').options].some(o=>o.value===name))$('relayNetwork').add(new Option(name,name));
// Keep provisioning errors beside the affected control, not on the dashboard.
function clearRelayError(input){
 input.removeAttribute('aria-invalid');const id='relay-error-'+(input.name||input.id);
 $(id)?.remove();if(input.getAttribute('aria-describedby')===id)input.removeAttribute('aria-describedby');
}
function relaySubmitStatus(message='',error=false){
 const line=$('relaySubmitStatus');line.textContent=message;line.hidden=!message;line.classList.toggle('relay-submit-error',error);
}
function setPasswordVisibility(control,visible){
 const input=$(control.getAttribute('aria-controls')),label=control.id==='relayShowWifiPassword'?'Wi-Fi Password':'Password';
 input.type=visible?'text':'password';const action=(visible?'Hide ':'Show ')+label;
 control.setAttribute('aria-label',action);control.title=action;control.setAttribute('aria-pressed',String(visible));
}
function resetRelayPasswordVisibility(){for(const control of $('relayForm').querySelectorAll('[data-password-eye]'))setPasswordVisibility(control,false);}
for(const control of document.querySelectorAll('[data-password-eye]'))control.onclick=()=>setPasswordVisibility(control,$(control.getAttribute('aria-controls')).type==='password');
function clearRelayErrors(){
 for(const input of $('relayForm').querySelectorAll('[aria-invalid]'))clearRelayError(input);
 $('relayForm').querySelector('.dialog-status').textContent='';relaySubmitStatus();
}
function relayFieldError(input,message){
 if(input.closest('#relayCloudDetails'))$('relayCloudDetails').open=true;
 if(input.closest('#relayLiveWifi'))$('relayLiveWifi').open=true;
 clearRelayError(input);const error=el('span',message,'relay-field-error');error.id='relay-error-'+(input.name||input.id);error.setAttribute('role','alert');
 input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby',error.id);(input.closest('.password-field')??input).insertAdjacentElement('afterend',error);relaySubmitStatus(message,true);input.scrollIntoView({block:'center'});input.focus({preventScroll:true});
}
function showRelayError(e){
 const field=e.field??({INVALID_EMAIL:'email',INVALID_NOTIFICATION_SETTINGS:'notificationEmail',INVALID_CREDENTIALS:'password',INVALID_OWNERSHIP_CODE:demoMode?'code':'relayLocalCode',INVALID_PASSWORD:'password',INVALID_USERNAME:'account'})[e.code];const input=field?($('relayForm').elements.namedItem(field)||$(field)):null;
 if(input instanceof HTMLElement&&!input.closest('[hidden]')){
  const message=e.code==='INVALID_OWNERSHIP_CODE'&&!liveDemo?'Invalid Ownership Code':e.code==='OWNERSHIP_CODE_USED'?'Ownership Code Already Used':e.code==='INVALID_LOGIN'?'Invalid Username or Password':e.message;
  relayFieldError(input,message);
 }else{relaySubmitStatus(e.message??String(e),true);$('relaySubmitStatus').scrollIntoView({block:'nearest'});}
}
$('relayForm').addEventListener('input',e=>{if(e.target.matches('input,select'))clearRelayError(e.target);if(!relaySetupBusy){$('relayForm').querySelector('.dialog-status').textContent='';relaySubmitStatus();}});
function validateRelayForm(f){
 const fail=(input,message)=>{relayFieldError(input,message);return false;};
 if(!f.name.value.trim())return fail(f.name,'Enter a Relay Name');
 if(!f.name.validity.valid)return fail(f.name,'Relay Name is too long');
 if(!demoMode){
  if(realAccountMode&&!demoCloud.signedIn){
   if(!validUsername(f.account.value))return fail(f.account,USERNAME_RULE);
   if(!validNewPassword(f.password.value))return fail(f.password,PASSWORD_RULE);
   if(f.email.value&&!validEmail(f.email.value))return fail(f.email,'Enter a valid email address.');
   return true;
  }
  const needsWifi=relayWifiEditing||!relays.find(r=>r.id===editingRelay)?.wifiIp;
  if(needsWifi&&!$('relayLiveSsid').value.trim())return fail($('relayLiveSsid'),'Scan or enter a Wi-Fi network.');
  if(needsWifi||realAccountMode&&(!demoCloud.owned(editingRelay)||!relays.find(r=>r.id===editingRelay)?.cloudCredentialReady)){
   try{relayOperationCode(editingRelay,$('relayLocalCode'));}catch(e){return fail($('relayLocalCode'),e.message);}
  }
  if(!$('relayNotifications').hidden&&((f.notificationEmail.value&&!validEmail(f.notificationEmail.value))||(!f.notificationEmail.value.trim()&&f.enableEmail.checked)))return fail(f.notificationEmail,'Enter a valid notification email address.');
  return true;
 }
 if($('relayNetwork').required&&!$('relayNetwork').value)return fail($('relayNetwork'),'Select a Wi-Fi Network');
 if(f.code.required&&!f.code.value.trim())return fail(f.code,'Enter the Ownership Code');
 if(!$('relayNotifications').hidden){
  const address=f.notificationEmail.value.trim();
  if(address&&!validEmail(address)||!address&&f.enableEmail.checked&&relayAlertEdits.has('notificationEmail'))return fail(f.notificationEmail,'Enter a valid notification email address.');
 }
 if(f.account.required&&!validUsername(f.account.value))return fail(f.account,USERNAME_RULE);

 if(f.password.required&&(demoCloud.registered(editingRelay)?!validLoginPassword(f.password.value):!validNewPassword(f.password.value)))return fail(f.password,demoCloud.registered(editingRelay)?'Enter your password.':PASSWORD_RULE);
 return true;
}
function showRegistrationNotice(title,message){
 $('registrationNoticeTitle').textContent=title;$('registrationNoticeText').textContent=message;
 if(!$('registrationNotice').open)$('registrationNotice').showModal();
}
$('registrationNoticeOK').onclick=()=>$('registrationNotice').close();
function clearRelaySecrets(){transientRelayCode=null;resetRelayPasswordVisibility();relaySubmitStatus();const f=$('relayForm').elements;f.password.value='';f.code.value='';$('relayWifiPassword').value='';$('relayLocalCode').value='';}
let relayWifiSearchGeneration=0;
function resetRelayWifiChoices(){
 relayWifiSearchGeneration++;
 const choices=$('relayWifiChoices'),notice=$('relayWifiScanStatus');
 choices.replaceChildren();choices.hidden=true;$('relayScanWifi').setAttribute('aria-expanded','false');
 notice.textContent='';notice.hidden=true;
}
$('relayScanWifi').onclick=async()=>{
 if(demoMode||relaySetupBusy||!androidMonitor)return;
 resetRelayWifiChoices();const generation=relayWifiSearchGeneration;
 relaySetupBusy=true;const buttons=[...$('relayForm').querySelectorAll('button')],priorDisabled=buttons.map(b=>b.disabled);
 for(const b of buttons)b.disabled=true;
 const notice=$('relayWifiScanStatus'),choices=$('relayWifiChoices');
 notice.hidden=false;notice.textContent='Searching for 2.4 GHz Wi-Fi networks…';
 try{
  const result=await androidMonitor.scanWifi();
  if(generation!==relayWifiSearchGeneration)return;
  const networks=result.networks??[];
  for(const network of networks){
   const choice=el('button',network.ssid+' · Ch '+network.channel+' · '+network.rssi+' dBm');
   choice.type='button';choice.className='relay-network-choice';
   choice.onclick=()=>{
    $('relayLiveSsid').value=network.ssid;
    resetRelayWifiChoices();$('relayWifiPassword').focus();
   };
   choices.append(choice);
  }
  if(networks.length){
   notice.hidden=true;
   const dialogRect=$('relayDialog').getBoundingClientRect(),fieldRect=$('relayLiveSsid').getBoundingClientRect();
   const below=dialogRect.bottom-fieldRect.bottom-8,above=fieldRect.top-dialogRect.top-8;
   const opensUp=below<220&&above>below;
   choices.classList.toggle('opens-up',opensUp);
   choices.style.maxHeight=Math.max(44,Math.min(220,Math.floor(opensUp?above:below)))+'px';
   choices.hidden=false;$('relayScanWifi').setAttribute('aria-expanded','true');
  }else notice.textContent='No 2.4 GHz networks found. Enter a network name manually.';
 }catch(error){if(generation===relayWifiSearchGeneration)notice.textContent=error.message??String(error);}
 finally{
  relaySetupBusy=false;buttons.forEach((b,i)=>b.disabled=priorDisabled[i]);
  autoAttempted=false;autoMonitor();updateScanButton();
 }
};
// A Wi-Fi search behaves like a dropdown. Scroll inside its result list is allowed.
function wifiDropdownActive(){return !$('relayWifiChoices').hidden||!$('relayWifiScanStatus').hidden;}
document.addEventListener('pointerdown',event=>{
 if(!$('relayDialog').open||!wifiDropdownActive())return;
 if(!$('relayWifiChoices').contains(event.target)&&!$('relayScanWifi').contains(event.target))resetRelayWifiChoices();
});
$('relayDialog').addEventListener('scroll',event=>{
 if(event.target===$('relayDialog')&&wifiDropdownActive())resetRelayWifiChoices();
});
$('relayDialog').addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!$('relayWifiChoices').hidden){
  event.preventDefault();event.stopPropagation();resetRelayWifiChoices();$('relayScanWifi').focus();
 }
});
$('relayReconnectCloud').onclick=()=>{
 if(relaySetupBusy||!realAccountMode||!demoCloud.owned(editingRelay))return;
 const relay=relays.find(x=>x.id===editingRelay);if(!relay)return;
 relay.cloudCredentialReady=false;save('relays',relays);updateRelayAccountControls();
};
$('relayChangeWifi').onclick=()=>{if(relaySetupBusy||cloudAccountBusy)return;relayWifiRequest=true;try{$('relayForm').requestSubmit();}finally{relayWifiRequest=false;}};
$('relayLiveSsid').oninput=()=>resetRelayWifiChoices();
$('relayForm').onsubmit=async e=>{e.preventDefault();if(relaySetupBusy||cloudAccountBusy)return;
 if(!remoteRelayEdit&&captureTransportBusy()){relaySubmitStatus('Bluetooth is finishing a previous operation. Try again shortly.');return;}
 const buttons=[...$('relayForm').querySelectorAll('button')];
 relayWifiEditing=relayWifiRequest;
 relaySetupBusy=true;
 try{
   clearRelayErrors();
   const f=e.currentTarget.elements,name=f.name.value.trim(),id=editingRelay,
    tankIds=assignTanks([...$('relayTankChoices').querySelectorAll('input:checked')].map(x=>x.value),tanks),network=$('relayNetwork').value;
   if(remoteRelayEdit){
    if(!name||name.length>80)throw Error('Enter a relay name.');
    const edit=remoteRelayEdit;if(demoCloud.active!==edit.owner)throw Error('Cloud account changed. Reopen Relay Setup.');
    const ids=[...$('relayTankChoices').querySelectorAll('input:checked')].map(x=>x.value);
    const definitions=edit.tanks.filter(t=>ids.includes(t.id));
    for(const b of buttons)b.disabled=true;
    await demoCloud.saveRelaySettings(id,definitions,name,edit.prior.tankIds,edit.prior.name);
    remoteRelayEdit=null;$('relayDialog').close();await refreshRemoteCloud();status('Relay settings saved to Cloud.');return;
   }
   if(!validateRelayForm(f))return;
   if(!demoMode&&realAccountMode&&!demoCloud.signedIn){
    for(const b of buttons)b.disabled=true;
    relaySubmitStatus('Connecting to Cloud…');
    await demoCloud.connectRelayAccount(deployment.cloudUrl,f.account.value,f.password.value,f.email.value);
    accountConfigSync=null;cloudFormAccount=null;f.password.value='';setPasswordVisibility($('relayShowCloudPassword'),false);
    updateRelayAccountControls();void loadOwnerRelayCode(id);renderCloud();relaySubmitStatus('Cloud connected. Select Wi-Fi.');
    $('relayLiveWifi').scrollIntoView({block:'nearest'});return;
   }
   if(demoMode&&!demo.phoneInRange)throw Error('Move the simulated phone into Bluetooth range to save relay configuration.');
   for(const b of buttons)b.disabled=true;
   relaySubmitStatus(demoMode&&!demoCloud.owned(id)?'Provisioning Relay…':'Saving Relay…');
   if(demoMode){
    if(liveDemo&&liveDelivery)await liveDelivery;
    if(demo.relay.busy)throw Error('Wait for the relay firmware update to finish.');
    const prior=relays.find(r=>r.id===id);
    const simulateFailure=$('demoWifiFailure').checked&&network!==prior?.network&&!!network;
    if(simulateFailure)$('demoWifiFailure').checked=false;
    checkDemoWiFi(network,prior?.network??'',simulateFailure);
    const claiming=!demoCloud.registered(id);
    if(!demoCloud.owned(id)){
     if(!demoNetworkValid(network))throw Object.assign(Error('Select a Wi-Fi network to provision the relay.'),{field:'relayNetwork'});
     if(claiming){
      const alerts=relayAlertChanges(f);
      if(demoCloud.signedIn)await demoCloud.claim(id,f.code.value,alerts,liveDemo);else {
       await demoCloud.provision(selectedCloudUrl,f.account.value,f.password.value,id,f.code.value,f.email.value,alerts,liveDemo);
       accountConfigSync=null;
      }
      demo.delivered.clear();cloudFormAccount=null;
     }
     else{await demoCloud.authenticate(selectedCloudUrl,f.account.value,f.password.value,false,id);accountConfigSync=null;}
    }
    // Do not create an incomplete new relay on cancel or failed registration.
    if(liveDemo){if(!claiming&&remoteViewer)throw Error('This relay is already managed by another installation. View its cloud readings without provisioning it again.');remoteViewer=false;cloudView=null;rememberInstaller(id);await demoCloud.ensureDemoCredential(id);}
    if(liveDemo)await commitLiveRelaySetup(id,name,tankIds,network);else saveDemoRelay(id,name,tankIds,network);if(demoCloud.account){const login=$('cloud').elements;login.account.value=demoCloud.account.name;login.url.value=demoCloud.account.url;}clearRelaySecrets();$('relayDialog').close();
    if(claiming&&demoCloud.account.alerts.enablePush){
     const phoneIssue=!localNotificationEnabled?await enablePhoneNotifications():'';
     if(liveDemo&&!phoneIssue){try{await enableCloudPush(demoCloud);}catch(error){cloudSaveResult('Cloud preferences saved. '+error.message+' Use Send Cloud Push Test in Cloud Notifications to enable push on this device.',true);}}
     else if(phoneIssue)cloudSaveResult('Cloud push is saved. '+phoneIssue,true);
    }
    if(liveDemo){$('cloudDetails').open=false;status('Live Demo account and relay registered. Check Cloud API Activity for upload results.');if(claiming){
      const verification=demoCloud.emailVerification;
      const detail=verification==='sent'?' A verification email was sent. You can verify it later; your relay is already working.':verification==='unavailable'?' A verification email could not be sent. You can request another from Cloud Account Settings later.':verification==='simulated'?' Email delivery is simulated for this demo.':'';
      showRegistrationNotice('Provisioning Complete','Your Cloud account is signed in and the relay is registered.'+detail);
      if(demoCloud.account.alerts.enableEmail){
       renderCloud();loadAlertFields(demoCloud.account.alerts,false);
       const notice=await initiateAlertEmail();
       if(notice){$('cloudDetails').open=true;cloudSaveResult('Alert settings saved.'+notice);}
      }
    }}
    else if(claiming){$('cloudDetails').open=false;status(tankIds.length?'Demo relay provisioned. Cloud notification settings saved.':'Demo relay registered. Assign tanks to enable cloud readings and alerts.');}
    else status('Relay settings saved.');
   }else{
    const prior=relays.find(x=>x.id===id),ssid=relayWifiEditing||!prior?.wifiIp?$('relayLiveSsid').value:prior.network??'',wifiPassword=$('relayWifiPassword').value;
    let wifiIp=prior?.wifiIp,verifiedNow=false;
    if(relayWifiEditing||!wifiIp){
     if(!wifiPassword&&!confirm('Connect to an open Wi-Fi network with no password?'))return;
     const code=relayOperationCode(id,$('relayLocalCode'));
     relaySubmitStatus('Authenticating relay ownership code…');
     const result=await realBle.relayWifiConnect(id,nearbyRelays.get(id)?.transportId,code,ssid,wifiPassword,message=>relaySubmitStatus(message));
     wifiIp=result.ip;verifiedNow=true;
     relays=[...relays.filter(x=>x.id!==id),{...prior,id,name,tankIds,network:ssid,wifiIp}];save('relays',relays);
     relayWifiEditing=false;resetRelayWifiChoices();$('relayCurrentSsid').value=ssid;$('relayWifiPassword').value='';resetRelayPasswordVisibility();
     $('relayWifiStatus').textContent='Wi-Fi Verified · '+wifiIp;
     $('removeRelay').hidden=false;updateRelayAccountControls({preserveAlerts:true});renderRelays();renderTanks();
    }
    if(realAccountMode){
     const selected=new Set(tankIds.map(t=>tankMacs[t]).filter(Boolean).map(mac=>mac.toUpperCase()));
     const needsDevice=!prior?.cloudCredentialReady||!demoCloud.owned(id);
     if(needsDevice){
      const code=relayOperationCode(id,$('relayLocalCode')),alerts=relayAlertChanges(f);
      if(!verifiedNow){
       relaySubmitStatus('Verifying relay Wi-Fi and ownership…');
       const verified=await realBle.relayWifiVerify(id,nearbyRelays.get(id)?.transportId,code);
       wifiIp=verified.ip;
       relays=[...relays.filter(x=>x.id!==id),{...prior,id,name,tankIds,network:ssid||prior?.network,wifiIp}];save('relays',relays);
       $('relayWifiStatus').textContent='Wi-Fi Verified · '+wifiIp;
      }
      if(!demoCloud.owned(id)){
       relaySubmitStatus('Registering relay with Cloud…');await demoCloud.claim(id,code,alerts,false,true);
      }else if(Object.keys(alerts).length){await demoCloud.saveAlerts({...demoCloud.account.alerts,...alerts});}
     }
     // No simulated readings or virtual relay credentials are used for physical relays.
     const config=await synchronizeRealTanks(await demoCloud.readAccountConfiguration(),demoCloud.active);
     const chosen=(config.tanks??[]).filter(t=>selected.has(t.sensorMac.toUpperCase()));
     if(chosen.length!==selected.size)throw Error('Selected tanks could not be synchronized. Retry Provision Relay.');
     await demoCloud.refreshRelays();const existing=demoCloud.relayState(id);
     if(!existing)throw Error('Cloud registration is pending. Retry Setup.');
     await demoCloud.saveRelaySettings(id,chosen,name,existing.tankIds,existing.name);
     if(needsDevice){
      relaySubmitStatus('Installing relay-only Cloud credential over authenticated Bluetooth…');
      const code=relayOperationCode(id,$('relayLocalCode'));
      const owner=demoCloud.active;
      try{
       await new Promise(resolve=>setTimeout(resolve,1600));
       await realBle.relayCloudInstall(id,nearbyRelays.get(id)?.transportId,code,deployment.cloudUrl,async()=>{
        if(demoCloud.active!==owner||!demoCloud.owned(id))throw Error('Cloud account changed. Reopen Relay Setup.');
        return demoCloud.physicalCredential(id,code);
       });
      }finally{demoCloud.forgetPhysicalCredential(id);}
     }
     relays=[...relays.filter(x=>x.id!==id),{id,name,tankIds:chosen.map(t=>t.id),network:ssid||prior?.network,wifiIp,cloudRegistered:true,cloudCredentialReady:true}];save('relays',relays);
     clearRelaySecrets();$('relayDialog').close();remoteViewer=true;await refreshRemoteCloud();
     // Registration is already committed; notification delivery setup is
     // retriable independently and must never make provisioning appear failed.
     let notificationNotice='';
     renderCloud();loadAlertFields(demoCloud.account.alerts,false);
     try{
      if(installationEnabled&&demoCloud.account.alerts.enablePush){
       const phoneIssue=localNotificationEnabled?'':await enablePhoneNotifications();
       if(phoneIssue)notificationNotice=' '+phoneIssue;
       else await enableCloudPush(demoCloud);
      }
     }catch(error){notificationNotice=' Cloud Push needs attention: '+error.message;}
     if(demoCloud.account.alerts.enableEmail){
      try{notificationNotice+=await initiateAlertEmail();}
      catch(error){notificationNotice+=' Alert email verification needs attention: '+error.message;}
     }
     if(notificationNotice){$('cloudDetails').open=true;cloudSaveResult('Cloud notification preferences saved.'+notificationNotice,true);}
     status('Relay registered with Cloud. Phone monitoring continues until relay readings are received.');
     showRegistrationNotice('Provisioning Complete','Wi-Fi verified and Cloud credential installed. Phone monitoring continues until the first relay reading arrives.'+notificationNotice);
    }else{
     relays=[...relays.filter(x=>x.id!==id),{id,name,tankIds,network:ssid||prior?.network,wifiIp}];save('relays',relays);
     clearRelaySecrets();$('relayDialog').close();renderRelays();renderTanks();status('Relay Wi-Fi verified at '+wifiIp+'. Cloud provisioning unavailable in this deployment.');
    }
   }
  }catch(e){showRelayError(e);if((liveDemo||realAccountMode)&&demoCloud?.owned(editingRelay))updateRelayAccountControls();}finally{relayWifiEditing=false;relaySetupBusy=false;for(const b of buttons)b.disabled=false;if(liveDemo)void deliverDemoRelay();if(!demoMode){autoAttempted=false;autoMonitor();updateScanButton();}}
};
$('cancelRelay').onclick=()=>{if(relaySetupBusy)return;clearRelaySecrets();$('relayDialog').close();};
$('relayDialog').addEventListener('cancel',e=>{e.preventDefault();$('cancelRelay').click();});
$('removeRelay').onclick=()=>run(async()=>{
 const registered=remoteRelayEdit?.prior??cloudView?.relays.find(r=>r.relayId===editingRelay);
 if(registered||(realAccountMode&&demoCloud?.owned(editingRelay))){
  if(relaySetupBusy)return;
  if(remoteRelayEdit&&remoteRelayEdit.owner!==demoCloud.active)throw Error('Cloud account changed. Reopen Relay Setup.');
  if(!demoCloud?.signedIn)throw Error('Sign in to release the relay and make its ownership code reusable.');
  if(!confirm('Remove and release this relay from the Cloud account? Its ownership code can be reused on this relay. Tank settings will be retained.'))return;
  relaySetupBusy=true;
  try{
   await demoCloud.refreshRelays();
   const id=registered?.relayId??editingRelay,prior=demoCloud.relayState(id);
   if(!prior||!Number.isSafeInteger(prior.claimedAt))throw Error('Refresh Cloud settings before releasing this relay.');
   if(registered&&registered.claimedAt!==prior.claimedAt)throw Error('Relay ownership changed. Reopen Relay Setup.');
   const release=await demoCloud.releaseRelay(id,prior.claimedAt);
   if(release.pending){clearRelaySecrets();$('relayDialog').close();await refreshRemoteCloud();status('Relay factory reset pending. Leave the relay powered and connected until the reset is confirmed.');return;}
   relays=relays.filter(r=>r.id!==id);save('relays',relays);
   clearRelaySecrets();$('relayDialog').close();await refreshRemoteCloud();renderRelays();renderTanks();
   status('Relay removed from your Cloud account. If still configured, keep it powered so it can clear its settings. To add it again, connect to its setup hotspot and use its original ownership code.');
  }finally{relaySetupBusy=false;}
  return;
 }
 if(!demoMode&&localRegistration.registered(editingRelay)){
  if(relaySetupBusy||!confirm('Request removal of this registered relay? It can be reset and registered by its next owner.'))return;
  await localRegistration.remove(editingRelay);relays=relays.filter(r=>r.id!==editingRelay);save('relays',relays);clearRelaySecrets();$('relayDialog').close();renderRelays();renderTanks();status('Relay removal pending.');return;
 }
 if(realAccountMode&&relays.find(r=>r.id===editingRelay)?.cloudCredentialReady)throw Error('Sign in to the relay’s Cloud account before removing it, so its ownership code can be released.');
 if(liveDemo&&demoCloud.owned(editingRelay)){
 if(relaySetupBusy||!confirm('Release this virtual relay from the Cloud account? Its original ownership code can be reused for the same relay. Tank settings will be retained.'))return;
 const id=editingRelay;relaySetupBusy=true;
 try{
  if(liveDelivery)await liveDelivery;
  await demoCloud.refreshRelays();
  const r=demoCloud.relayState(id);if(!r||!Number.isSafeInteger(r.claimedAt))throw Error('Refresh Cloud settings before releasing this relay.');
  await demoCloud.releaseRelay(id,r.claimedAt);
  relays=relays.filter(r=>r.id!==id);save('relays',relays);
  demo.relayOnline=false;demo.queue.clear();demo.delivered.clear();liveAssignmentBaseline.delete(id);
  await demoCloud.refreshRelays();
  clearRelaySecrets();$('relayDialog').close();drawDemo();status('Relay released. Reuse the original ownership code for this same virtual relay.');
 }finally{relaySetupBusy=false;void deliverDemoRelay();}
 return;
 }if(relaySetupBusy||!confirm('Remove this relay from this phone? Tank settings will be retained.'))return;relays=relays.filter(r=>r.id!==editingRelay);save('relays',relays);if(demoMode){deliverDemoRelay();drawDemo();}clearRelaySecrets();$('relayDialog').close();renderRelays();renderTanks();});
function tankGraphic(t,p){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 110 84');svg.setAttribute('role','img');svg.setAttribute('aria-label',p===null?'Level unknown':p.toFixed(1)+' percent full');svg.classList.add('tank-graphic');
 const shape=(tag,attrs)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);svg.append(e);return e;};
 const color=tankColor(t);shape('rect',{x:5,y:7,width:100,height:70,rx:7,fill:'#e7eef0'});
 if(p!==null&&p>0)shape('rect',{x:8,y:74-64*p/100,width:94,height:64*p/100,rx:Math.min(3,32*p/100),fill:color});
 shape('rect',{x:5,y:7,width:100,height:70,rx:7,fill:'none',stroke:color,'stroke-width':2});
 for(const y of [24.5,42,59.5])shape('path',{d:'M 7 '+y+' H 18',stroke:'#16343a',opacity:.45});
 if(t.alert.enabled){const y=77-70*t.alert.threshold/100;shape('path',{d:'M 5 '+y+' H 105',stroke:'#b85a15','stroke-width':1.8,'stroke-dasharray':'4 3'});}return svg;}
function dashboardTanks(){return realAccountMode&&demoCloud?.signedIn?tanks:[...(cloudView?.tanks??[]),...tanks.filter(t=>(!realAccountMode||aliases[t.id]||!tankCloudOwners[t.id])&&!cloudView?.tanks.some(c=>c.id===t.id||c.sensorMac===tankMacs[t.id]))];}
function renderTanks(){updateDashboardPanels();const root=$('tanks'),list=dashboardTanks(),values=Object.fromEntries([...new Set([...Object.keys(readings),...Object.keys(cloudView?.readings??{})])].map(id=>[id,(realAccountMode||readings[id]?.onDemand?newestReading(readings[id],cloudView?.readings[id],realAccountMode):cloudView?.readings[id]??readings[id])])),alertStates=realAccountMode?{...cloudView?.states,...states}:{...states,...cloudView?.states};root.replaceChildren();if(!list.length)root.append(el('p','No tanks configured. Start Bluetooth scan below to discover and set up a sensor.'));
 for(const t of list){const remote=cloudView?.tanks.includes(t),r=values[t.id],p=level(t,r),isFresh=fresh(r,demoMode?demo.now:Date.now(),freshnessMinutes(t.radarMinutes)),active=(realAccountMode&&relayOwnsAlert(t)?cloudView?.states[t.id]:alertStates[t.id])?.active,card=el('article',null,'tank');card.dataset.tankId=t.id;if(active)card.classList.add('alert-active');
 const head=el('div',null,'tank-head');head.append(el('strong',t.name));card.append(head);
 const layout=el('div',null,'tank-layout'),info=el('div',null,'tank-info');layout.append(tankGraphic(t,p),info);
 const levelRow=el('div',null,'level-row');levelRow.append(el('span',p===null?'—':p.toFixed(1)+'%','level'),el('small',p===null?'No Valid Level':isFresh?'Fill Height':'Last Known • Stale',isFresh?'muted':'warn'));info.append(levelRow);if(r?.batteryPct!=null)info.append(el('div','Battery: '+r.batteryPct+'%'+(r.onDemand&&!r.telemetryFresh?' (last reported)':''),'battery tank-detail'+(r.batteryPct<=10?' battery-critical':r.batteryPct<=20?' battery-low':'')));
 if(r?.temperatureC!=null)info.append(el('div','Sensor Temperature: '+(r.temperatureC*9/5+32).toFixed(1)+' °F'+(r.onDemand&&!r.telemetryFresh?' (last reported)':''),'tank-detail'));
 if(t.alert.enabled){
  info.append(el('div',(active?'⚠ Alert active · ':'Alert: ')+(t.alert.direction==='over'?'Over ':'Under ')+t.alert.threshold+'%',active?'demo-alert':'tank-detail'));
  const remaining=alertCooldownRemaining(t,realAccountMode&&relayOwnsAlert(t)?cloudView?.states[t.id]:alertStates[t.id],demoMode?demo.now:Date.now());
  if(remaining>0)info.append(el('div','Next Alert Eligible In: '+Math.ceil(remaining/60000)+' min','tank-detail alert-cooldown'));
 }else info.append(el('div','Alerts Off','tank-detail'));card.append(layout);
 if(r)card.append(el('small',[(r.distanceMm!=null?(r.distanceMm/25.4).toFixed(2)+' in to surface':'Invalid distance'),r.voltageV!=null?r.voltageV.toFixed(3)+' V'+(r.onDemand&&!r.telemetryFresh?' (last reported)':''):'',r.rssi!=null&&!r.onDemand?r.rssi+' dBm':'',r.source??'Local'].filter(Boolean).join(' · '),'tank-meta'));
 {const cloudAssigned=(cloudView?.relays??[]).filter(r=>r.tankIds.includes(t.id)),assigned=cloudAssigned.length?cloudAssigned:relays.filter(r=>r.tankIds.includes(t.id));if(assigned.length)card.append(el('small','Relay Assignment: '+assigned.map(r=>r.name??'My Relay').join(', ')+(cloudAssigned.length?(fresh(cloudView.readings[t.id],demoMode?demo.now:Date.now(),freshnessMinutes(t.radarMinutes))?' · Cloud':' · Cloud: Awaiting Fresh Reading'):demoMode?assigned.some(r=>r.provisioned&&demoCloud.registered(r.id))?(demo.relayOnline?' · Online (Simulated)':' · Offline (Simulated)'):' · Provisioning Incomplete':!realAccountMode?' · Cloud Unavailable':!demoCloud?.signedIn?(cloudMonitor?.available?' · Awaiting Cloud Refresh':' · Connect to Cloud Once'):assigned.some(r=>demoCloud.owned(r.id))?' · Awaiting Cloud Refresh':' · Check Cloud Registration'),'tank-meta'));else if(demoMode)card.append(el('small','No Relay Assigned','tank-meta'));}{const id=aliases[t.id],sensor=tankSensorLabel(remote?t.sensorMac:tankMacs[t.id],id,sensorNames,displaySensorName(id));if(sensor)card.append(el('small','Bluetooth: '+sensor,'tank-meta'));}const actions=el('div',null,'actions tank-actions');actions.append(button('Setup',()=>openEditor(t)),button('Alerts',()=>openAlerts(t)));if(t.sensorMac||tankMacs[t.id]){const read=button('Read Now',()=>readTankNow(t));read.className='text-action';read.disabled=captureTransportBusy();actions.append(read);const key=readNowKey(t),record=readNowRecords[key];if(record){const diagnostic=button('Saved Diagnostic Data',()=>{if(readNowKey(t)===key)showReadNowResult(key,readNowRecords[key]);});diagnostic.className='text-action';diagnostic.disabled=captureTransportBusy();actions.append(diagnostic);}}if(r){const last=el('div',null,'last-reading');last.append(el('small','Last Reading'),el('small',demoMode&&!liveDemo?'Demo +'+Math.round((r.observedAt-demo.start)/60000)+' min':new Date(r.observedAt).toLocaleDateString()+' '+new Date(r.observedAt).toLocaleTimeString()));actions.append(last);}card.append(actions);root.append(card);}}
// Cloud refresh is independent of the direct sensor request. A relay can
// provide its last uploaded reading, but cannot initiate a fresh radar burst.
async function refreshReadNowCloud(){
 if(remoteViewer&&(demoCloud?.signedIn||cloudMonitor?.available)){
  return !!(await refreshAfterPending(()=>remoteRefresh,refreshRemoteCloud));
 }
 if(demoMode&&demoCloud?.signedIn){
  if(liveDemo)await deliverDemoRelay();else{deliverDemoRelay();drawDemo();}
  return !!demoCloud.online;
 }
 return false;
}
// Connect directly to the assigned sensor and request a single fresh radar
// snapshot. Firmware diagnostic samples are not advertised through the relay.
async function readTankNow(t){
 if(!installationEnabled&&!relayMode()){status(await refreshReadNowCloud().catch(()=>false)?'Cloud readings refreshed. Bluetooth monitoring is disabled on this installation.':'Bluetooth monitoring is disabled. No Cloud reading available.');return;}
 if(bluetoothBusy()||manualReadBusy||diagBusy||powerBusy||fwBusy||relaySetupBusy||scanStarting)throw Error('Wait for the current Bluetooth operation to finish, then retry.');
 const mac=tankMacs[t.id]||t.sensorMac;
 if(!mac)throw Error('Discover and assign this sensor first.');
 manualReadBusy=true;renderTanks();
 const refreshCloud=!!(demoCloud?.signedIn||cloudMonitor?.available);
 const throughRelay=relayMode();
 const cloudTask=refreshCloud&&!throughRelay?refreshReadNowCloud().catch(()=>false):Promise.resolve(false);
 const report=message=>status(message);
 let diagnostic=null,diagnosticKey=null;const scopeAtStart=diagnosticScope();
 try{
  let id;
  if(relayMode())id=relayHandle(mac);
  else if(ble.native){
   id=[...devices.keys()].find(key=>knownMac(key,sensorNames)===mac)||((knownMac(aliases[t.id],sensorNames)===mac)?aliases[t.id]:null)||(demoMode?cloudSensorHandle({sensorMac:mac}):mac);
   if(!id)throw Error('Discover the assigned sensor nearby, then retry.');
  }else{
   const selected=await ble.pairDiagnostics();
   if(sensorMac(selected.name)!==mac)throw Error('Select the assigned sensor. Nothing was changed.');
   id=selected.id;onDevice({...selected,paired:true,reading:null});
  }
  let batch=null;diagnosticKey=readNowKey(t,mac);
  diagnostic={id:crypto.randomUUID(),requested:READ_NOW_BATCHES,records:[]};
  const priorReading=newestReading(readings[t.id],cloudView?.readings[t.id],realAccountMode);
  const selectedReadRelay=throughRelay?selectSensorRelay(mac):null;
  await ble.capture(id,{count:READ_NOW_BATCHES,includeTelemetry:true,includeCurve:true,allCurves:true,publish:throughRelay,readNowId:diagnostic.id,appVersion:__TANK_APP_VERSION__,onStatus:report,onBatch:async(b,n)=>{
   if(readNowKey(t,mac)!==diagnosticKey||diagnosticScope()!==scopeAtStart)throw Error('Tank assignment or account changed. Completed batches retained.');
   batch=b;const current=tanks.find(x=>x.id===t.id)??cloudView?.tanks.find(x=>x.id===t.id);
   if(!current||(tankMacs[current.id]||current.sensorMac)!==mac)throw Error('Tank assignment changed.');
   const last=diagnostic.records.at(-1),previous=last?{observedAt:last.batches[0].ts,distanceMm:last.batches[0].filteredMm}:priorReading;
   const raw={...b};delete raw.cloudCaptureId;delete raw.cloudCurveCount;delete raw.cloudCompleteCurves;
   const record=readNowDiagnostic(current,mac,raw,{readNowId:diagnostic.id,batchIndex:n,batchTotal:READ_NOW_BATCHES,transport:throughRelay?'relay':'bluetooth',simulated:demoMode,previous,sensorFirmwareVersion:current.firmwareVersion??sensorVersions[mac]?.version??null,appVersion:__TANK_APP_VERSION__,relayFirmwareVersion:throughRelay?registeredDiscoveryRelays().find(r=>r.relayId===selectedReadRelay)?.health?.firmwareVersion??null:null});
   if(b.cloudCaptureId&&!demoMode){record.captureId=b.cloudCaptureId;record.cloudStored=true;record.cloudCurveCount=b.cloudCurveCount;record.cloudCompleteCurves=b.cloudCompleteCurves;}
   // The relay uploads each batch itself. Direct Bluetooth captures are cached
   // in the durable outbox before the next measurement is acknowledged.
   diagnostic={...diagnostic,records:[...diagnostic.records,record]};
   if(scopeAtStart&&!record.cloudStored&&!record.simulated){try{await diagnosticOutbox.enqueue(scopeAtStart,record);}catch(e){if(diagnosticScope()!==scopeAtStart)throw e;await demoCloud.saveDiagnostic(record);}void flushDiagnosticOutbox().catch(()=>{});}
   await retainReadNow(diagnosticKey,diagnostic);
   status('Captured '+n+' of '+READ_NOW_BATCHES+' radar batches.');
  },onAfter:async result=>{
   bluetoothScope()?.report('Finishing: refreshing tank status…',{phase:'post'});
   if(!batch)throw Error('No fresh radar response before timeout.');
   if(result.timedOut||result.count!==READ_NOW_BATCHES)throw Error('Read Now stopped before all '+READ_NOW_BATCHES+' batches were captured.');
   const current=tanks.find(x=>x.id===t.id)??cloudView?.tanks.find(x=>x.id===t.id);
   if(!current||(tankMacs[current.id]||current.sensorMac)!==mac||readNowKey(current,mac)!==diagnosticKey)throw Error('Tank assignment or account changed. Reopen the tank.');
  if(throughRelay){
   // The authenticated relay result is returned only after Cloud publication.
   // Update from its authoritative observedAt, then release the UI. Do not
   // hold the Bluetooth dialog open for registry/tank/notification refreshes.
   if(Number.isFinite(batch.relayObservedAt)){
    const previous=newestReading(readings[t.id],cloudView?.readings[t.id],realAccountMode);
    const reading=onDemandReading(batch,previous,Date.now());
    if(reading!==previous){readings[t.id]={...reading,source:'Relay (Read Now)'};save('readings',readings);renderTanks();}
   }
   status('Fresh radar reading received through the relay for '+t.name+'.');
   void refreshReadNowCloud().catch(()=>false);return;
  }
  const previous=newestReading(readings[t.id],cloudView?.readings[t.id],realAccountMode);
  const reading=onDemandReading(batch,previous,demoMode?demo.now:Date.now(),demoMode);
  if(reading!==previous){
   if(!demoMode&&!phoneReadingOwner(current))acceptReading(current,{...reading,fingerprint:'read-now-'+reading.observedAt+'-'+reading.distanceMm},reading.source);
   else{readings[t.id]=reading;save('readings',readings);}
  }
  const uploadStarted=reading!==previous&&phoneReadingOwner(current)?queuePhoneReading(current,reading):null;
  const cloudUpdated=await cloudTask;
  let uploadMessage='';
  if(reading!==previous&&phoneReadingOwner(current)){
   await (uploadStarted??queuePhoneReading(current,reading));
   const pending=phoneReadingQueue.some(x=>x.owner===phoneReadingOwner(current)&&x.tankId===t.id&&x.reading.observedAt===reading.observedAt);
   uploadMessage=pending?' Saved locally. Cloud reading sync pending.':' Reading synced to Cloud.';
   if(!pending)await refreshReadNowCloud().catch(()=>false);
  }
  status('Fresh radar reading received for '+t.name+'. Regular reporting schedule unchanged.'+(uploadMessage||(refreshCloud?(cloudUpdated?' Cloud readings refreshed.':' Cloud readings could not be refreshed.') :'')));
  }});
 }catch(error){
  if(error.name==='AbortError'){status('Read Now Bluetooth request cancelled.');}
  else if(throughRelay){status((error.message??String(error))+' Check My Relays → Health.');if(refreshCloud)void refreshReadNowCloud().catch(()=>false);}
  else{const cloudUpdated=await cloudTask;status((error.message??String(error))+' A fresh radar reading needs a direct Bluetooth connection.'+(refreshCloud?(cloudUpdated?' Cloud readings refreshed.':' Cloud readings could not be refreshed.') :''));}
 }finally{
  manualReadBusy=false;renderTanks();if(diagnostic?.records.length&&readNowKey(t,mac)===diagnosticKey)showReadNowResult(diagnosticKey,diagnostic);void flushDiagnosticOutbox().catch(()=>{});scanActive=ble.isScanning();autoAttempted=false;updateScanButton();void autoMonitor();
 }
}
function displaySensorName(id){const m=sensorNames[id]??{};return [m.pairName,m.advertisedName,devices.get(id)?.name].find(n=>/^XM126 (?:- )?[0-9A-F]{2}(?::[0-9A-F]{2}){5}$/i.test(n??''))||m.pairName||m.advertisedName||devices.get(id)?.name||'XM126';}
// Display one physical identity; transport IDs are a fallback only when no MAC is known.
function sensorIdentityLabel(id,storedMac){
 const mac=/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(storedMac??'')?storedMac:knownMac(id,sensorNames);
 return mac?'XM126 - '+mac.toUpperCase():id?displaySensorName(id):'No sensor assigned';
}
function sensorOptions(){if(relayMode())return (cloudView?.tanks??[]).filter(t=>t.sensorMac).map(t=>({id:relayHandle(t.sensorMac),name:'XM126 - '+t.sensorMac,tank:t.name,reading:cloudView?.readings?.[t.id],label:'XM126 - '+t.sensorMac+' — '+t.name}));const ids=new Set([...Object.values(aliases).filter(Boolean),...devices.keys()]),seen=new Set();return [...ids].filter(id=>{const key=knownMac(id,sensorNames)||id;if(seen.has(key))return false;seen.add(key);return true;}).map(id=>{const d=devices.get(id),t=assignedTank(id);const name=sensorIdentityLabel(id,t?.sensorMac||tankMacs[t?.id]);return {id,name,tank:t?.name||'Unassigned',reading:d?.reading??(t?readings[t.id]:null),label:name+' — '+(t?.name||'Unassigned')};});}
function renderDevices(){renderRelays();renderRelayDiscovery();const root=$('devices');root.replaceChildren();for(const [id,d] of devices){const assigned=assignedTank(id),conflict=assignedTanks(id).length>1,div=el('div',null,'tank scan-device');const title=el('div',null,'scan-title');const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M7 7l10 10-5 5V2l5 5L7 17');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2');icon.append(path);title.append(icon,el('strong',sensorIdentityLabel(id,assigned?.sensorMac||tankMacs[assigned?.id])));if(demoMode)title.append(el('small','Virtual','muted'));div.append(title,el('p',d.reading?(d.reading.distanceMm===null?'No valid distance':(d.reading.distanceMm/25.4).toFixed(2)+' in')+' • '+(d.reading.rssi??'—')+' dBm':'Connectable advertisement; waiting for telemetry'));if(conflict)div.append(el('p','Multiple tanks claim this sensor. Resolve the duplicate assignments before monitoring.','warn'));else if(assigned)div.append(el('p','Already Defined As '+assigned.name,'assigned'));else div.append(button('Set Up Tank',()=>openEditor(null,id)));root.append(div);}}
function renderTankRelayChoices(tankId,force=false){
 const box=$('tankRelaySetup'),root=$('tankRelayChoices');
 const available=remoteTankEdit?(cloudView?.relays??[]).map(r=>({...r,id:r.relayId})):relays.filter(r=>!demoMode||r.provisioned&&demoCloud.registered(r.id));
 const key=JSON.stringify([tankId,demoCloud?.active,available.map(r=>r.id)]);
 if(!force&&box.dataset.key===key)return;
 box.dataset.key=key;box.hidden=!available.length;root.replaceChildren();
 if(!available.length)return;
 const editable=remoteTankEdit?[]:available.filter(r=>!demoMode||demoCloud.owned(r.id));
 for(const r of available){
  const label=el('label'),input=el('input');
  input.type='checkbox';input.value=r.id;input.disabled=!editable.includes(r);
  input.checked=tankId?r.tankIds.includes(tankId):!input.disabled&&editable.length===1;
  label.append(input,document.createTextNode(' '+r.name));root.append(label);
 }
 $('tankRelayHelp').textContent=remoteTankEdit?'Change assignments in Relay Setup.':!demoMode?'Save the assignment on this phone. Phone monitoring continues until hardware provisioning is available.':
  !editable.length?'Sign in to the relay’s Cloud Account below to assign this sensor.':
  'Select a relay to monitor this tank when your phone is away. Leave all unchecked for phone-only monitoring. Your alert settings still apply.';
}
function saveTankRelayChoices(id){
 const choices=new Map([...$('tankRelayChoices').querySelectorAll('input:enabled')].map(input=>[input.value,input.checked]));
 const next=assignSensor(relays,id,choices);
 if(!next.some((r,i)=>r!==relays[i]))return false;
 save('relays',next);relays=next;
 if(demoMode){demo.delivered.delete(id);demo.queue.delete(id);}
 return true;
}
function captureEmptyDistance(){
 const r=devices.get(editingSensor)?.reading,at=demoMode?demo.now:Date.now();
 if(!r||!Number.isFinite(r.distanceMm)||r.distanceMm<=0||!Number.isFinite(r.observedAt)||at-r.observedAt>60000||r.observedAt>at+5000){
  $('emptyCaptureStatus').textContent='No recent valid reading. Select Use Latest Sensor Reading to request a fresh measurement, or measure manually.';return false;
 }
 $('tankForm').elements.empty.value=String(+(r.distanceMm/25.4).toFixed(4));
 $('emptyCaptureStatus').textContent='Latest sensor reading captured. Confirm the tank is empty before saving.';return true;
}
$('captureEmptyDistance').onclick=()=>run(async()=>{
 requireCaptureTransportIdle();if(powerBusy||fwBusy||captureEmptyDistance())return;
 const expected=powerMac||knownMac(editingSensor,sensorNames);if(!expected){$('emptyCaptureStatus').textContent='Discover this sensor nearby or measure manually.';return;}
 powerBusy=true;powerControls();let id=editingSensor;
 try{
  if(relayMode())id=relayHandle(expected);else if(!ble.native){const selected=await ble.pairDiagnostics();if(sensorMac(selected.name)!==expected)throw Error('Select the assigned sensor.');id=selected.id;onDevice({...selected,paired:true,reading:null});}
  if(!id)throw Error('Discover this sensor nearby or measure manually.');
  let batch=null;const target=$('emptyCaptureStatus');target.textContent='Connecting for a fresh radar measurement…';
  await ble.capture(id,{count:1,onStatus:s=>target.textContent=s,onBatch:b=>{batch=b;}});
  if(!batch||!Number.isFinite(batch.filteredMm)||batch.filteredMm<=0)throw Error('No valid fresh radar reading. Check placement or measure manually.');
  $('tankForm').elements.empty.value=String(+(batch.filteredMm/25.4).toFixed(4));target.textContent='Fresh radar reading captured. Confirm the tank is empty before saving.';
 }catch(e){$('emptyCaptureStatus').textContent=e.message??String(e);}
 finally{powerBusy=false;powerControls();scanActive=ble.isScanning();autoAttempted=false;updateScanButton();void autoMonitor();}
});
function powerMessage(s){$('powerStatus').textContent=s;}
function savedDetector(mac){return load('sensorDetectorSettings',{})[mac]??null;}
function rememberDetector(mac,config){if(!mac||!/^([0-9a-f]{48})$/i.test(config??''))return;const all=load('sensorDetectorSettings',{});all[mac]=config;save('sensorDetectorSettings',all);}
function savedPower(mac){const p=load('sensorPowerSettings',{})[mac];return validPower(p)?p:null;}
function rememberObservedPower(mac,p){if(!mac||!validPower(p))return;const all=load('sensorObservedPower',{});all[mac]={...p};save('sensorObservedPower',all);}
function expectedSensorConnectionSeconds(id){const mac=knownMac(id,sensorNames)||id;const observed=load('sensorObservedPower',{})[mac];const local=sensorVersions[mac],remote=cloudView?.tanks.find(t=>t.sensorMac===mac),version=validFirmwareVersion(remote?.firmwareVersion)&&(remote.firmwareObservedAt??0)>=(local?.observedAt??0)?remote.firmwareVersion:local?.version;const p=validFirmwareVersion(version)&&!newer('0.1.23',version)?DEFAULT_BURST_POWER:validFirmwareVersion(version)&&!newer('0.1.22',version)?DEFAULT_FIXED_POWER:validPower(observed)?observed:version&&!newer('0.1.21',version)?DEFAULT_ADVERTISEMENT_POWER:savedPower(mac)??DEFAULT_POWER;return expectedConnectionSeconds(p);}
function rememberPower(mac,p){if(!mac||!validPower(p))return;rememberObservedPower(mac,p);const all=load('sensorPowerSettings',{});all[mac]={...p};save('sensorPowerSettings',all);}
// Store the observed cadence independently of the previous-power-settings backup.
async function recordRadarForMac(mac,minutes){
 if(!mac||!validRadarMinutes(minutes))return;
 const matching=tanks.find(t=>tankMacs[t.id]===mac);
 if(matching&&matching.radarMinutes!==minutes){
  const updated={...matching,radarMinutes:minutes};tanks=tanks.map(t=>t.id===matching.id?updated:t);persist();queueTankSync(updated.id,definition(updated));renderTanks();
  if(demoMode){if(liveDemo&&liveDelivery)liveDelivery.then(()=>deliverDemoRelay());else deliverDemoRelay();}
 }
 if(!matching){
  const remote=cloudView?.tanks.find(t=>t.sensorMac===mac);
  if(remote&&remote.radarMinutes!==minutes){
   await saveCloudTankEdit(cloudEditSnapshot(remote.id),{...remote,radarMinutes:minutes});
   if(remoteTankEdit?.id===remote.id)remoteTankEdit=cloudEditSnapshot(remote.id);
  }
 }
}
function showPower(p){powerDesired=p;$('powerRadar').value=p.radarMinutes;}
function powerControls(){
 $('captureEmptyDistance').disabled=powerBusy;
 $('powerRadar').disabled=powerBusy||!powerMac;
 $('powerRead').disabled=powerBusy||!powerMac;
 $('powerApply').disabled=powerBusy||!powerMac;
 for(const o of $('powerRadar').options)o.disabled=!powerExpanded&&![5,15,30].includes(Number(o.value));
 for(const id of ['cancel','removeTank','tankDiagnostics','tankFirmware'])$(id).disabled=powerBusy;
 $('tankForm').querySelector('button:not([type])').disabled=powerBusy;
}
function resetPowerEditor(t){
 powerExpanded=true;powerCurrentRadar=null;powerMac=t?.sensorMac||tankMacs[t?.id]||knownMac(editingSensor,sensorNames)||'';
 $('tankPowerSettings').open=false;
 const prior=savedPower(powerMac)??DEFAULT_POWER;
 showPower(withRadarInterval(prior,validRadarMinutes(t?.radarMinutes)?t.radarMinutes:prior.radarMinutes));
 powerMessage(powerMac?'Choose the radar interval. Apply/Restore Settings verifies authorization and restores the saved radar calibration.':'Discover this sensor nearby to read or restore settings.');
 powerControls();
}
async function powerOperation(action){
 requireCaptureTransportIdle();if(powerBusy||fwBusy||!powerMac)return;
 powerActionTitle='Apply/Restore Settings';
 powerBusy=true;powerControls();let id=editingSensor;
 try{
  if(ble.native&&!relayMode())id=[...devices.keys()].find(key=>knownMac(key,sensorNames)===powerMac)||id;
  if(relayMode())id=relayHandle(powerMac);else if(!ble.native){const chosen=await ble.pairDiagnostics();if(sensorMac(chosen.name)!==powerMac)throw Error('Select the assigned sensor. Nothing was changed.');id=chosen.id;onDevice({...chosen,paired:true,reading:null});}
  if(!id||ble.native&&!relayMode()&&knownMac(id,sensorNames)!==powerMac)throw Error('Discover this sensor nearby, then try again.');
  powerMessage('Connecting to sensor…');
  const tank=(remoteTankEdit?.tanks??tanks).find(t=>t.id===$('tankForm').elements.id.value);
  if(action==='read'){
   const current=await ble.readPowerSettings(id,powerMessage);
   if(!current){powerMessage('Power settings require sensor firmware 0.1.15 or later.');return;}
   rememberObservedPower(powerMac,current);powerExpanded=current.expanded===true;powerCurrentRadar=current.radarMinutes;
   // Do not replace the desired backup with the sensor's factory defaults
   // after a battery replacement. Show observed cadence separately.
   const prior=validRadarMinutes(tank?.radarMinutes)?tank.radarMinutes:savedPower(powerMac)?.radarMinutes;
   const desired=validRadarMinutes(prior)?prior:current.radarMinutes;
   const base=savedPower(powerMac)??current;
   showPower(withRadarInterval(base,desired));
   if(!savedPower(powerMac)){rememberPower(powerMac,withRadarInterval(current,desired));rememberObservedPower(powerMac,current);}
   powerMessage('Current sensor interval: '+current.radarMinutes+' min.'+(desired!==current.radarMinutes?' Saved interval: '+desired+' min. Use Apply/Restore Settings to restore it.':' Settings read.')+(!powerExpanded?' Install sensor firmware 0.1.16 or later for more radar intervals.':''));return;
  }
  const desired=withRadarInterval(powerDesired,Number($('powerRadar').value));
  const savedRange=tank?.emptyMm, enteredRange=Number($('tankForm').elements.empty.value)*25.4;
  const range=Number.isFinite(savedRange)&&savedRange>0?savedRange:Number.isFinite(enteredRange)&&enteredRange>0?enteredRange:undefined;
  // Existing assignments always use the saved calibration; editing the tank
  // geometry itself remains a Tank Setup Save operation.
  const restored=await ble.restoreSensor(id,powerMac,desired,range,powerMessage,savedDetector(powerMac));
  if(restored.radar?.activeConfig)rememberDetector(powerMac,restored.radar.activeConfig);
  if(restored.settings){showPower(restored.settings);rememberPower(powerMac,restored.settings);powerExpanded=restored.settings.expanded===true;powerCurrentRadar=restored.settings.radarMinutes;await recordRadarForMac(powerMac,powerCurrentRadar);}
  powerMessage([restored.settings?'Radar reading interval applied and verified.':'Power settings not supported by sensor firmware.',restored.radar?'Saved radar calibration restored and verified.':'No saved radar calibration restored.',restored.authorized?'Sensor authorization verified.':'Sensor authorization not restored.'].join(' '));
 }catch(e){powerMessage(e.message??String(e));}
 finally{powerBusy=false;powerControls();scanActive=ble.isScanning();autoAttempted=false;updateScanButton();void autoMonitor();}
}
$('powerRead').onclick=()=>powerOperation('read');$('powerApply').onclick=()=>powerOperation('apply');
$('editor').addEventListener('cancel',e=>{if(powerBusy)e.preventDefault();});
// Keep ordinary tank geometry usable even when the phone is away from the sensor.
// Range is verified in a single BLE session; a failed update never claims success.
async function configureTankRadar(t,expected,{restore=false}={}){
 if(demoMode)return '';
 if(!expected)return 'Radar range not updated: discover the assigned sensor nearby, then use Apply/Restore Settings in Tank Setup.';
 if(powerBusy||fwBusy||relaySetupBusy||scanStarting||captureTransportBusy())return 'Radar range not updated: Bluetooth is busy. Use Apply/Restore Settings in Tank Setup.';
 radarActionTitle=restore?'Restore Radar Range':'Configure Radar Range';
 powerBusy=true;powerControls();let id=editingSensor;
 const report=s=>{if(typeof s==='string')status(s);};
 try{
  if(relayMode())id=relayHandle(expected);else if(!ble.native){const chosen=await ble.pairDiagnostics();if(sensorMac(chosen.name)!==expected)throw Error('Select the assigned sensor. Nothing was changed.');id=chosen.id;onDevice({...chosen,paired:true,reading:null});}
  else{id=[...devices.keys()].find(key=>knownMac(key,sensorNames)===expected)||id;if(!id||knownMac(id,sensorNames)!==expected)throw Error('Discover the assigned sensor nearby.');}
  report('Connecting to sensor to '+(restore?'restore':'configure')+' radar range…');
  const r=await ble.applyTankRange(id,t.emptyMm,report);rememberDetector(expected,r.activeConfig);
  return 'Radar range verified: '+(decodeDetector(r.activeConfig).end/25.4).toFixed(1)+' inches.';
 }catch(e){return 'Radar range not verified: '+(e.message??String(e))+' Use Apply/Restore Settings in Tank Setup to retry.';}
 finally{powerBusy=false;powerControls();scanActive=ble.isScanning();autoAttempted=false;updateScanButton();void autoMonitor();}
}
function openEditor(t=null,id='',{restoring=false}={}){remoteTankEdit=t&&cloudView?.tanks.includes(t)?cloudEditSnapshot(t.id):null;if(!t&&!id)throw Error('Scan for a sensor first');editingSensor=remoteTankEdit?cloudSensorHandle(t):t?aliases[t.id]??'':id;const f=$('tankForm');dialogStatus();f.elements.id.value=t?.id??'';f.elements.name.value=t?.name??'';colorEdited=!!t;setColorChoice(tankColorKey(t));f.elements.full.value=t?String(+(t.fullMm/25.4).toFixed(4)):'1.5';f.elements.empty.value=t?String(+(t.emptyMm/25.4).toFixed(4)):demoMode?'10':'';$('emptyCaptureStatus').textContent='';$('setupSensor').textContent=(remoteTankEdit?'Cloud tank · ':demoMode?'Virtual · ':'')+sensorIdentityLabel(editingSensor,t?.sensorMac||tankMacs[t?.id]);$('removeTank').hidden=!t;$('removeTankCloudOnly').hidden=!(t&&!demoMode&&(cloudTankRemovalEdit(t.id)||relaySensorAuth.owns(t.sensorMac||tankMacs[t.id])));$('sensorOwnershipCode').value='';$('sensorOwnershipField').hidden=demoMode||realBle.sensorOwned(t?.sensorMac||tankMacs[t?.id]||knownMac(editingSensor,sensorNames));$('tankDiagnostics').hidden=!t;$('tankFirmware').hidden=!t||demoMode;$('tankCloudAccount').open=false;$('tankInitialCalibration').open=!t;$('tankRelaySetup').open=false;resetPowerEditor(t);renderAccountPanels();renderTankRelayChoices(t?.id??'',true);$('editor').showModal();if(!t&&!demoMode&&!restoring)captureEmptyDistance();}
$('tankForm').onsubmit=async e=>{e.preventDefault();try{const f=e.currentTarget.elements,list=remoteTankEdit?.tanks??tanks,old=list.find(x=>x.id===f.id.value),id=old?.id??crypto.randomUUID();
 const color=$('tankColorValue').value;if(!Object.hasOwn(TANK_COLORS,color)){status('Choose a Tank Color.');return;}
 const t={...old,...(validRadarMinutes(powerCurrentRadar)?{radarMinutes:powerCurrentRadar}:{}),id,name:f.name.value.trim(),color,fullMm:+f.full.value*25.4,emptyMm:+f.empty.value*25.4,alert:old?.alert??{...DEFAULT_ALERT}};
 if(!validTank(t)){status('Invalid calibration: empty distance must exceed full distance.');return;}if(powerBusy||fwBusy||captureTransportBusy()){status('Wait for the current Bluetooth operation to finish.');return;}if(!old&&(!editingSensor||!devices.has(editingSensor)||assignedTanks(editingSensor).some(t=>t.id!==id))){status('Choose an unassigned discovered sensor.');return;}
 if(cloudAccountBusy||relaySetupBusy){status('Wait for account setup to finish.');return;}
 if(!demoMode){
  const mac=old?.sensorMac||tankMacs[old?.id]||knownMac(editingSensor,sensorNames),code=$('sensorOwnershipCode').value.trim();
  if(!realBle.sensorOwned(mac)&&(!old||code)){
   if(!code)throw Error('Enter the Ownership Code.');
   if(!editingSensor)throw Error('Discover the sensor nearby first.');
   powerBusy=true;powerControls();
   try{
    let transport=editingSensor;
    if(relayMode()){await relaySensorAuth.syncAccount([mac]);await claimWithTransfer(fn=>relaySensorSession(selectSensorRelay(mac),mac,fn,status),io=>relaySensorAuth.connect(io,mac,{code,claim:!relaySensorAuth.owns(mac)}),{report:status});}
    else if(!ble.native){const chosen=await ble.pairDiagnostics();if(sensorMac(chosen.name)!==mac)throw Error('Select the assigned sensor. Nothing was changed.');transport=chosen.id;onDevice({...chosen,paired:true,reading:null});}
    if(!relayMode()){status('Verifying sensor ownership…');await realBle.claimSensor(transport,mac,code,status);}
    editingSensor=transport;$('sensorOwnershipCode').value='';$('sensorOwnershipField').hidden=true;
   }finally{powerBusy=false;powerControls();}
  }
 }

 if(remoteTankEdit){const expected=t.sensorMac||powerMac;const nearby=!!editingSensor;await saveCloudTankEdit(remoteTankEdit,t);const result=nearby?await configureTankRadar(t,expected):demoMode?'':'Tank saved. Apply/Restore Settings in Tank Setup when near the sensor.';remoteTankEdit=null;$('editor').close();if(result)status(result);return;}
 const updatedRelay=saveTankRelayChoices(id);
 if(!old||old.fullMm!==t.fullMm||old.emptyMm!==t.emptyMm)states[id]=resetAlertState(states[id]);if(!old){aliases[id]=editingSensor;const mac=knownMac(editingSensor,sensorNames);if(mac)tankMacs[id]=mac;const r=devices.get(editingSensor)?.reading;if(r)readings[id]={...r,source:demoMode?'Bluetooth (Simulated)':'Bluetooth'};tanks.push(t);}else tanks=tanks.map(x=>x.id===id?t:x);
 persist();queueTankSync(id,definition(t));renderTanks();renderDevices();
 if(demoMode){
  if(liveDemo&&liveDelivery)liveDelivery.then(()=>deliverDemoRelay());else deliverDemoRelay();
  drawDemo();
 }
 const rangeResult=await configureTankRadar(t,tankMacs[id]||powerMac);$('editor').close();if(rangeResult)status(rangeResult);
 if(updatedRelay&&demoMode&&(!demoCloud.online||accountConfigSync?.blocked))status('Relay assignment saved locally. Cloud sync is pending.');}catch(error){status('Could not save tank: '+(error.message??String(error)));}};
$('cancel').onclick=()=>$('editor').close();
async function releaseTankOwnership(t,finish=async()=>{},removeTank=false){
 if(demoMode)return finish();
 const mac=t.sensorMac||tankMacs[t.id];
 const attached=relayMode()?{relayId:selectSensorRelay(mac)}:realAccountMode&&cloudView?.relays.find(r=>r.tankIds.includes(t.id));
 if(attached){
  if(!demoCloud?.signedIn||!demoCloud.owned(attached.relayId))throw Error('Sign in to your Cloud account to reset the sensor.');
  return bluetoothAction('Remove Tank','sensor',scope=>removeRelaySensor({
   scope,auth:relaySensorAuth,mac,finish,removeTank,
   withSession:(fn,verifying=false)=>relaySensorSession(attached.relayId,mac,fn,message=>scope.report(verifying?'Verifying reset: '+message:message),()=>scope.signal.aborted,()=>scope.ready())
  }),{operation:'releaseSensor',throughRelay:true,expectedSeconds:expectedSensorConnectionSeconds(mac)});
 }
 if(!realBle.sensorOwned(mac)){const version=sensorVersions[mac]?.version;if(version&&validFirmwareVersion(version)&&!newer('0.1.17',version))throw Error('This phone does not hold the sensor ownership credential. Release the sensor using the phone that registered it.');return finish();}
 let transport=[...devices.keys()].find(key=>knownMac(key,sensorNames)===mac)||editingSensor;
 if(!ble.native){const chosen=await ble.pairDiagnostics();if(sensorMac(chosen.name)!==mac)throw Error('Select the assigned sensor. Nothing was changed.');transport=chosen.id;onDevice({...chosen,paired:true,reading:null});}
 if(!transport)throw Error('Bring the phone near the sensor to release its ownership code.');
 status('Releasing sensor ownership…');await realBle.releaseSensor(transport,mac,status);await finish();
}
let tankRemovalBusy=false;
// The real dashboard normally renders local mirrors even for Cloud tanks.
// Resolve the actual account configuration instead of relying on object
// identity (remoteTankEdit distinguishes Cloud-only editing, not ownership).
function cloudTankRemovalEdit(id){
 if(!realAccountMode||!demoCloud?.signedIn||!relayMode()||cloudView?.owner!==demoCloud.active||cloudView?.revision==null)return null;
 return cloudView.tanks.some(t=>t.id===id)?cloudEditSnapshot(id):null;
}
async function finishRemoteTankRemoval(edit,receipt){
 if(!receipt?.tankRemoved)return saveCloudTankEdit(edit,null); // older Cloud API
 // The Cloud committed ownership + configuration together. Discard only the
 // removed tank's cached data and edit queue, never re-upload a stale definition.
 if(edit.owner!==demoCloud.active)throw Error('Cloud account changed. Refresh before continuing.');
 const id=edit.id;tankSyncQueues[edit.owner]=(tankSyncQueues[edit.owner]??[]).filter(op=>op.id!==id);
 tanks=tanks.filter(t=>t.id!==id);delete aliases[id];delete tankMacs[id];delete readings[id];delete states[id];delete tankCloudOwners[id];history.delete(id);
 relays=relays.map(r=>({...r,tankIds:r.tankIds.filter(x=>x!==id)}));save('relays',relays);syncStorage();persist();
 await refreshAfterPending(()=>remoteRefresh,refreshRemoteCloud);
 if(cloudView?.tanks.some(t=>t.id===id))await refreshAfterPending(()=>remoteRefresh,refreshRemoteCloud);
}
$('removeTankCloudOnly').onclick=()=>run(async()=>{
 if(tankRemovalBusy||demoMode)return;
 requireCaptureTransportIdle();
 const id=$('tankForm').elements.id.value,edit=cloudTankRemovalEdit(id);
 const t=edit?.tanks.find(t=>t.id===id)??tanks.find(x=>x.id===id);
 const mac=t?.sensorMac||tankMacs[id];if(!mac)throw Error('Sensor identity is missing.');
 if(!confirm('Request removal of '+t.name+' without connecting to the sensor? The registration service will reserve the ownership code until the next owner resets the sensor. Your local credential will be deleted.'))return;
 tankRemovalBusy=true;$('removeTank').disabled=true;$('removeTankCloudOnly').disabled=true;
 try{
  status('Requesting device removal…');
  const result=await relaySensorAuth.requestRelease(mac);
  if(edit&&result.tankRemoved)await finishRemoteTankRemoval(edit,result);
  else{
   // The registration service already removed account settings when linked.
   // Do not send a stale configuration write for a newly registered owner.
   const owner=tankCloudOwners[id]??demoCloud?.active;
   if(owner)tankSyncQueues[owner]=(tankSyncQueues[owner]??[]).filter(op=>op.id!==id);
   tanks=tanks.filter(x=>x.id!==id);delete aliases[id];delete tankMacs[id];delete readings[id];delete states[id];delete tankCloudOwners[id];history.delete(id);
   relays=relays.map(r=>({...r,tankIds:r.tankIds.filter(x=>x!==id)}));save('relays',relays);syncStorage();persist();renderTanks();renderDevices();
  }
  remoteTankEdit=null;$('editor').close();status(result.removalPending?'Removal pending. The next owner can complete reset and registration.':'Tank removed.');
 }finally{tankRemovalBusy=false;$('removeTank').disabled=false;$('removeTankCloudOnly').disabled=false;}
});
$('removeTank').onclick=()=>run(async()=>{
 if(tankRemovalBusy)return;
 requireCaptureTransportIdle();
 tankRemovalBusy=true;$('removeTank').disabled=true;$('removeTankCloudOnly').disabled=true;
 try{
  if(remoteTankEdit){
   const edit=remoteTankEdit;
   if(!confirm('Remove this tank from the shared Cloud account and all its relays?'))return;
   await releaseTankOwnership(edit.tanks.find(t=>t.id===edit.id),receipt=>finishRemoteTankRemoval(edit,receipt),realAccountMode);
   remoteTankEdit=null;$('editor').close();status('Tank removed from Cloud.');return;
  }
  const id=$('tankForm').elements.id.value,t=tanks.find(x=>x.id===id);
  if(!t||!confirm(demoMode?'Remove virtual tank '+t.name+'?':realAccountMode&&demoCloud?.signedIn?'Remove '+t.name+' from this phone and Cloud account?':'Remove '+t.name+' locally?'))return;
  const cloudEdit=cloudTankRemovalEdit(id);
  if(cloudEdit){await releaseTankOwnership(cloudEdit.tanks.find(x=>x.id===id),receipt=>finishRemoteTankRemoval(cloudEdit,receipt),true);$('editor').close();status('Tank removed from Cloud.');return;}
  await releaseTankOwnership(t,async()=>{
   queueTankSync(id,null);tanks=tanks.filter(x=>x.id!==id);delete aliases[id];delete tankMacs[id];delete readings[id];delete states[id];
   relays=relays.map(r=>({...r,tankIds:r.tankIds.filter(x=>x!==id)}));save('relays',relays);history.delete(id);persist();
   if(demoMode){deliverDemoRelay();drawDemo();}renderTanks();renderDevices();
  });
  $('editor').close();status('Tank removed.');
 }finally{tankRemovalBusy=false;$('removeTank').disabled=false;$('removeTankCloudOnly').disabled=false;}
});
function openAlerts(t){remoteAlertEdit=cloudView?.tanks.includes(t)?cloudEditSnapshot(t.id):null;dialogStatus();const f=$('alertForm'),v=t.alert;f.elements.id.value=t.id;$('alertTitle').textContent=t.name+' alerts';f.elements.enabled.checked=v.enabled;f.elements.direction.value=v.direction;f.elements.threshold.value=v.threshold;f.elements.confirm.value=v.confirm;f.elements.repeat.value=v.repeatMinutes;$('alertsDialog').showModal();}
$('alertForm').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget.elements,list=remoteAlertEdit?.tanks??tanks,t=list.find(x=>x.id===f.id.value);if(!t)return;const updated={...t,alert:{enabled:f.enabled.checked,direction:f.direction.value,threshold:+f.threshold.value,confirm:+f.confirm.value,repeatMinutes:+f.repeat.value,hysteresis:DEFAULT_ALERT.hysteresis}};if(!validTank(updated)){status('Invalid alert settings');return;}if(remoteAlertEdit){try{await saveCloudTankEdit(remoteAlertEdit,updated);remoteAlertEdit=null;$('alertsDialog').close();}catch(error){status(error.message);}return;}tanks=tanks.map(x=>x.id===t.id?updated:x);if(Object.keys(updated.alert).some(k=>updated.alert[k]!==t.alert[k]))states[t.id]=resetAlertState(states[t.id]);persist();queueTankSync(t.id,definition(updated));if(demoMode){deliverDemoRelay();drawDemo();}else renderTanks();$('alertsDialog').close();};
$('alertsDialog').addEventListener('close',()=>{remoteAlertEdit=null;});
$('relayDialog').addEventListener('close',()=>{remoteRelayEdit=null;});
$('cancelAlerts').onclick=()=>$('alertsDialog').close();
function onDevice(d){
 if(!d.id||demoMode!==!!d.simulated||relayMode()&&!d.paired)return;
 if(d.kind==='relay'){
  if(!d.paired&&(scanStarting||ble.isScanning())){qualifiedSeen.add('relay:'+d.id);renderScanStatus();}
  const old=nearbyRelays.get(d.id);nearbyRelays.set(d.id,d);if(!old||Math.abs((old.rssi??0)-(d.rssi??0))>=5)renderRelays();return;
 }
 const id=d.id,previousMac=knownMac(id,sensorNames),advertisedMac=sensorMac(d.name);
 if(previousMac&&advertisedMac&&previousMac!==advertisedMac){status('Sensor identity changed for an existing Bluetooth ID. Reading ignored.');return;}
 if(d.name){const old=sensorNames[id]??{},next={...old};if(d.paired)next.pairName=d.name;else if(!old.advertisedName||d.name!=='XM126')next.advertisedName=d.name;
 if(JSON.stringify(next)!==JSON.stringify(old)){sensorNames[id]=next;save('sensorNames',sensorNames);}}
 if(d.paired){renderDevices();return;}
 const mac=knownMac(id,sensorNames);
 if(d.firmwareVersion)rememberSensorVersion(mac,d.firmwareVersion);
 if(scanStarting||ble.isScanning()){
  if(mac)qualifiedSeen.delete('sensor:'+id);
  qualifiedSeen.add('sensor:'+(mac||id));renderScanStatus();
 }
 const result=reconcile(id,aliases,sensorNames,tankMacs);
 if(result.changed)persist();
 const prev=devices.get(id),r=d.reading;
 // Remove stale scan handles for the same physical device; keep the tank record.
 for(const other of devices.keys())if(other!==id&&sameSensor(other,id,sensorNames))devices.delete(other);
 if(r){lastTelemetryAt=Date.now();renderScanStatus();}
 if(r&&sameBurst(prev?.reading,r)){if(result.changed){renderDevices();renderTanks();}return;}
 devices.set(id,{...prev,...d,name:(d.name&&d.name!=='XM126'?d.name:prev?.name||d.name),reading:r??prev?.reading});
 if(!demoMode&&r&&editingSensor===id&&$('editor').open&&!$('tankForm').elements.id.value&&!$('tankForm').elements.empty.value)captureEmptyDistance();
 renderDevices();if(result.changed)renderTanks();
 if(result.conflict||!r)return;
 const t=tanks.find(t=>t.id===result.tankId);if(!t)return;
 acceptReading(t,r,demoMode?'Bluetooth (Simulated)':'Bluetooth');}
// A provisioned relay owns alert delivery even during cloud/Wi-Fi outages or
// when the phone signs out. Local Bluetooth can still update the display.
function relayOwnsAlert(t){return realAccountMode?!!cloudView?.relays.some(r=>r.tankIds.includes(t.id)):demoMode&&relays.some(r=>r.provisioned&&demoNetworkValid(r.network)&&demoCloud.registered(r.id)&&r.tankIds.includes(t.id)&&DEMO_SENSORS.some(s=>s.mac===tankMacs[t.id]));}
function acceptReading(t,r,source){
 if(!installationEnabled)return;
 const old=readings[t.id];if(sameBurst(old,r)||(old&&r.observedAt<old.observedAt))return;
 readings[t.id]={...r,source};if(!demoMode)void queuePhoneReading(t,r);if(relayOwnsAlert(t)){persist();if(!demoCatchingUp)renderTanks();return;}const prior=states[t.id],x=evaluate(t,r,prior,demoMode?demo.now:Date.now(),true),nativeDelivery=!!(androidMonitor&&localNotificationEnabled&&monitoringWanted!==false&&t.alert.enabled);states[t.id]=nativeDelivery?{...x.state,lastSent:prior?.lastSent??null}:x.state;persist();if(!demoCatchingUp)renderTanks();
 if(demoMode){
  if(x.event||prior?.active&&!x.state.active){const kind=x.event??'cleared',message=kind==='cleared'?t.name+': alert cleared':alertText(t,x.percent);demo.events.unshift({kind,minute:demo.step*DEMO_MINUTES_PER_STEP,text:message,source});demo.events=demo.events.slice(0,30);if(x.event&&!document.hidden&&!demoCatchingUp)sendLocalAlert(message,kind);}
  return;
 }
 if(nativeDelivery){
  // Do not suppress real alerts merely because startForegroundService was
  // requested. Send every distinct foreground sample to the same native
  // evaluator used by background scanning. Native owns the delivery cooldown.
  void androidMonitor.ingest({tank:t,reading:{distanceMm:r.distanceMm,fingerprint:r.fingerprint}}).then(result=>{
   if(result.delivered)phoneNotificationResult('Last phone notification submitted.');
   else if(result.blocked){const message='Tank alert not sent. Check Android notification settings for Tank level alerts.';phoneNotificationResult(message);status(message);}
   const current=readings[t.id];
   if(!localNotificationEnabled||tanks.find(v=>v.id===t.id)!==t||relayOwnsAlert(t)||current?.observedAt!==r.observedAt||current?.fingerprint!==r.fingerprint)return;
   if(Number.isFinite(result.lastSent)){states[t.id]={...states[t.id],lastSent:result.lastSent>0?result.lastSent:null,active:result.active,count:result.count,pendingInitial:false};save('alerts',states);renderTanks();}
  }).catch(error=>{
   const message='Tank notification could not be delivered: '+(error.message??String(error));phoneNotificationResult(message);status(message);
  });
 }else if(x.event)sendLocalAlert(alertText(t,x.percent),x.event);
}
const flagAddress=(/Edg/i.test(navigator.userAgent)?'edge':'chrome')+'://flags/#enable-experimental-web-platform-features';
function bluetoothUI(){const c=ble.capabilities();$('scan').disabled=$('resumeScan').disabled=!c.native&&!c.direct;$('browserHelp').hidden=c.native;$('addBluetooth').hidden=c.native||c.direct;
 $('platform').textContent=demoMode?'Simulated Bluetooth: three virtual XM126 sensors and one relay. No real Bluetooth access.':c.native?'':!c.secure?'Bluetooth requires HTTPS.':!c.bluetooth?'This browser does not expose Web Bluetooth. Use a supported Chrome/Edge browser, native app, or gateway.':c.direct?'Bluetooth scan available. Keep the browser open.':'Enable browser Bluetooth advertisement scanning before monitoring.';
 $('platform').hidden=!$('platform').textContent;
 $('btCapabilities').textContent=c.native?'':('Web Bluetooth: '+(c.bluetooth?'available':'unavailable')+' · Advertisement scan: '+(c.direct?'available':'unavailable')+' · Diagnostic pairing: '+(c.pair?'available':'unavailable'));
 $('flagAddress').textContent=flagAddress;}
bluetoothUI();
async function copyFlag(){ $('browserHelp').open=true;try{await navigator.clipboard.writeText(flagAddress);status('Browser settings address copied. Paste into the browser address bar, enable the flag, and relaunch.');}catch{const range=document.createRange();range.selectNodeContents($('flagAddress'));const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);status('Copy the selected address and paste it into your browser address bar.');}}
$('addBluetooth').onclick=()=>run(copyFlag);$('copyFlags').onclick=()=>run(copyFlag);
// Full authenticated relay coverage removes the need for automatic Bluetooth monitoring.
// A temporary relay/cloud outage does not require the phone to restart Bluetooth.
function relayCoversAllTanks(){if(relayMode())return true;if(realAccountMode){const list=dashboardTanks();return list.length>0&&list.every(relayOwnsAlert);}return demoMode&&tanks.length>0&&tanks.every(t=>relays.some(r=>r.provisioned&&demoNetworkValid(r.network)&&demoCloud.owned(r.id)&&r.tankIds.includes(t.id)&&DEMO_SENSORS.some(s=>s.mac===tankMacs[t.id])));}
function wantsMonitoring(){return installationEnabled&&!initialCoveragePending&&!relayCoversAllTanks()&&(monitoringWanted??(tanks.length>0||relays.length>0));}
function canMonitor(){return !document.hidden&&!bluetoothBusy()&&!relaySetupBusy&&!diagBusy&&!powerBusy&&!manualReadBusy&&!fwBusy&&!$('diagDialog').open&&!$('fwDialog').open&&(ble.native||ble.capabilities().direct);}
function renderScanStatus(){
 const relayCovered=relayCoversAllTanks(),hideDirect=relayCovered||initialCoveragePending;
 $('dashboardBluetoothControls').hidden=!demoMode&&hideDirect;
 $('dashboardScanState').hidden=hideDirect;$('directMonitoringNotice').hidden=hideDirect;
 const active=ble.isScanning(),s=scanStatus({active,starting:scanStarting,startedAt:scanStartedAt,rawCount:rawSeen.size,qualifiedCount:qualifiedSeen.size});
 if(!active&&!scanStarting&&relayCovered&&!scanError){s.title='Bluetooth Discovery Not Active';s.detail='Optional for adding nearby sensors and relays.';}
 else if(scanError&&!active&&!scanStarting){s.title=relayCovered?'Bluetooth Discovery Needs Attention':'Enable Bluetooth Monitoring';s.detail=scanError;}
 $('permissions').hidden=demoMode||!ble.native||!scanError||active||scanStarting||!/permission|denied|not allowed/i.test(scanError);
 if($('scanResultTitle').textContent!==s.title)$('scanResultTitle').textContent=s.title;
 if($('scanResultDetail').textContent!==s.detail)$('scanResultDetail').textContent=s.detail;
 const age=lastTelemetryAt?Math.floor((Date.now()-lastTelemetryAt)/1000):null;
 if(demoMode){
  $('dashboardScanState').textContent=demoBrowserInterrupted?'Bluetooth Simulation Paused · Browser Inactive':demo.phonePaused?'Bluetooth Simulation Paused':!active?'Bluetooth Simulation Active · Bluetooth Scan Stopped':!demo.phoneInRange?'Bluetooth Simulation Active · Phone Out of Range':'Bluetooth Simulation Active';
  $('dashboardScanState').classList.toggle('warn',demoBrowserInterrupted||demo.phonePaused||!active||!demo.phoneInRange);
  $('demoPause').textContent=demoBrowserInterrupted||demo.phonePaused||!active?'Restart Bluetooth Readings':'Pause';
  $('browserReadingHelp').hidden=relayCovered||!demoBrowserInterrupted;$('resumeScan').hidden=true;
  // Keep Next Reading on the dashboard, but move optional Bluetooth controls
  // into Demo Settings when remote monitoring covers every tank.
  $('demoOptionalBluetooth').hidden=!relayCovered;
  const target=$(relayCovered?'demoOptionalBluetoothAction':'demoDashboardBluetoothAction');
  if($('demoPause').parentElement!==target)target.append($('demoPause'));
  $('demoOptionalBluetoothStatus').textContent=$('dashboardScanState').textContent+' · Optional';
  $('scanState').textContent='● Virtual Device Discovery Active';
  return;
 }
 const monitoring=liveMonitoringStatus({active,starting:scanStarting,age,error:scanError,wanted:wantsMonitoring()});
 $('dashboardScanState').textContent=monitoring.label;
 $('dashboardScanState').classList.toggle('warn',monitoring.warn);
 $('browserReadingHelp').hidden=hideDirect||ble.native||!ble.capabilities().direct||active||scanStarting||monitoringWanted===false;
 $('resumeScan').hidden=hideDirect||!installationEnabled||scanStarting||(active&&age!==null&&age<=20);
 $('resumeScan').textContent=active?'Restart Bluetooth Readings':'Start Bluetooth Readings';
 $('resumeScan').disabled=!ble.native&&!ble.capabilities().direct;
}
function updateScanButton(){scanActive=ble.isScanning();
 const relayCovered=relayCoversAllTanks();
 if(!demoMode&&relayCovered&&scanPurpose==='monitoring'&&!scanStarting)scanError='';
 if(!demoMode&&relayCovered&&scanActive&&(relayMode()||scanPurpose==='monitoring')&&!coverageStopPending&&!scanStarting){
  coverageStopPending=true;void ble.stop().catch(error=>console.debug('Stop automatic Bluetooth scan',error.message)).finally(()=>{coverageStopPending=false;scanError='';renderScanStatus();});
 }
 $('scan').textContent=relayCovered?'Discover Nearby Devices':'Start Bluetooth Scan';
 $('scanState').textContent=relayCovered?'● Bluetooth Discovery Active':'● Bluetooth Monitoring Active';
 $('monitorSetupHelp').textContent=relayCovered?'Bluetooth discovery is optional for adding nearby hardware.':'Use Start Bluetooth Scan for discovery and local readings.';
 $('scan').hidden=!installationEnabled||scanActive;$('scanState').hidden=!installationEnabled||!scanActive;$('scan').disabled=scanStarting||!ble.native&&!ble.capabilities().direct;
 if(demoMode){$('stopMonitoring').disabled=!scanActive||scanStarting;}
 else{$('stopMonitoring').hidden=!relayCovered||!scanActive;$('stopMonitoring').disabled=scanStarting||coverageStopPending;$('stopMonitoring').textContent='Stop Bluetooth Discovery';const checkbox=$('enableAppCommunications');checkbox.checked=installationEnabled;checkbox.disabled=installationToggleBusy||scanStarting||cloudSaveBusy||cloudAccountBusy||relaySetupBusy||bluetoothBusy();}
 renderScanStatus();}
 if(!demoMode){$('installationMonitoring').hidden=false;$('stopMonitoring').hidden=true;$('appUpdatesSection').hidden=false;$('checkAppUpdate').hidden=Capacitor.getPlatform()!=='android';}

async function startMonitoring({manual=false,restart=false,discovery=false}={}){
 if(relayMode()||phoneIsIOS()||!installationEnabled||scanStarting||!canMonitor()||(!restart&&ble.isScanning())||(demoMode&&demoBrowserInterrupted&&!manual))return;
 if(demoMode&&manual)demoBrowserInterrupted=false;
 scanPurpose=discovery?'discovery':'monitoring';
 if(manual){monitoringWanted=true;save('monitoringWanted',true);}
 scanStarting=true;scanError='';scanStartedAt=0;lastTelemetryAt=0;rawSeen.clear();qualifiedSeen.clear();devices.clear();nearbyRelays.clear();renderDevices();updateScanButton();
 try{
  // Browser stop() clears its scan synchronously, retaining the click's user activation.
  if(restart){const stopping=ble.stop();if(ble.native)await stopping;else void stopping.catch(()=>{});}
  await ble.scan(onDevice,id=>{if(id&&!rawSeen.has(id)){rawSeen.add(id);renderScanStatus();}});
  if(ble.isScanning()){scanStartedAt=Date.now();autoAttempted=false;status('');void syncNativeMonitor();}
  else scanError=discovery?'Discovery did not stay active. Tap Discover Nearby Devices to retry.':'Scanning did not stay active. Tap Start Bluetooth Scan to resume.';
 }catch(e){scanError=discovery?'Tap Discover Nearby Devices, then Allow if prompted.':'Tap Start Bluetooth Readings or Start Bluetooth Scan, then Allow if prompted.';if(['NotAllowedError','SecurityError'].includes(e.name))scanError+=' Check app permissions if access was denied.';else scanError+=' '+(e.message??String(e));}
 finally{scanStarting=false;updateScanButton();}
}
function autoMonitor(){if(demoMode&&demoBrowserInterrupted)return;if(!wantsMonitoring()||!canMonitor()||scanStarting||autoAttempted||ble.isScanning())return;autoAttempted=true;void startMonitoring();}
function foregroundMonitoring(){if(document.hidden)return;restoreLiveBtPresentation();restoreFirmwareDialog();if(realCloud&&remoteViewer){
 if(initialCoveragePending){if(!initialCoverageCheck)initialCoverageCheck=Promise.allSettled([refreshRemoteCloud(),restoreCloudAccount()]).finally(()=>{initialCoveragePending=false;initialCoverageCheck=null;if(!demoCloud?.signedIn&&!cloudMonitor?.available)localWifiFallback(false);restoreFirmwareDialog();restoreRelayDiagnosticDialog();void restoreSavedDialog();void syncNativeMonitor();autoAttempted=false;autoMonitor();updateScanButton();});}
 else {void refreshRemoteCloud().then(()=>{restoreFirmwareDialog();restoreRelayDiagnosticDialog();void restoreSavedDialog();});if(!demoCloud?.signedIn)void restoreCloudAccount().then(()=>{restoreFirmwareDialog();restoreRelayDiagnosticDialog();void restoreSavedDialog();});}
 }else void restoreSavedDialog();syncFirmwareChecks(true);void notifyRelayUpdates();void refreshNativeReadings(true);if(scanStarting)return;void syncNativeMonitor();foregroundAt=Date.now();foregroundRetry=false;autoAttempted=false;autoMonitor();updateScanButton();}
$('scan').onclick=()=>startMonitoring({manual:true,discovery:!demoMode&&relayCoversAllTanks()});
$('resumeScan').onclick=()=>startMonitoring({manual:true,restart:ble.isScanning()});
$('stopMonitoring').onclick=()=>run(async()=>{
 if(scanStarting||!ble.isScanning())return;
 if(!demoMode){if(!relayCoversAllTanks()||bluetoothBusy())return;await ble.stop();scanError='';updateScanButton();return;}
 if(!confirm('Stop receiving simulated Bluetooth readings?'))return;
 monitoringWanted=false;await ble.stop();scanError='';updateScanButton();
});
$('enableAppCommunications').onchange=()=>run(async()=>{
 if(demoMode||installationToggleBusy||cloudSaveBusy||cloudAccountBusy||relaySetupBusy||scanStarting||bluetoothBusy()){updateScanButton();return;}
 const enabled=$('enableAppCommunications').checked;
 if(enabled===installationEnabled)return;
 installationToggleBusy=true;installationEnabled=enabled;save('installationMonitoringEnabled',installationEnabled);
 monitoringWanted=installationEnabled;save('monitoringWanted',monitoringWanted);scanError='';updateScanButton();renderPhoneNotification();renderCloud();syncFirmwareChecks(true);
 try{
  if(!installationEnabled){
   // Stop the local receiver and only this installation's push subscription.
   // Account-wide preferences, email alerts and relay credentials are not changed.
   const results=await Promise.allSettled([ble.stop(),syncNativeMonitor(),realCloud?disableCloudPush(demoCloud):Promise.resolve(),setInstallationPushPaused(true)]);
   const failure=results.find(r=>r.status==='rejected');if(failure)throw failure.reason;if(results[1].value===false)throw Error('Android background Bluetooth service did not confirm the change.');
   status('Monitoring disabled on this installation. Cloud readings remain available.');
  }else{
   const push=realCloud&&demoCloud?.signedIn&&demoCloud.account.alerts.enablePush?enableCloudPush(demoCloud):Promise.resolve();
   const scan=wantsMonitoring()?startMonitoring({manual:true}):Promise.resolve();const results=await Promise.allSettled([scan,syncNativeMonitor(),push,setInstallationPushPaused(false)]);
   const failure=results.find(r=>r.status==='rejected');if(failure)throw failure.reason;if(results[1].value===false)throw Error('Android background Bluetooth service did not confirm the change.');
   status('Monitoring enabled on this installation.'+(realCloud&&!demoCloud?.signedIn?' Sign in to Cloud to enable Cloud Push.':''));
  }
 }catch(error){status((installationEnabled?'Monitoring enabled, but needs attention: ':'Bluetooth monitoring disabled; notification opt-out needs attention: ')+(error.message??String(error)));}
 finally{installationToggleBusy=false;updateScanButton();renderCloud();}
});
document.addEventListener('visibilitychange',()=>{if(demoMode){if(document.hidden)backgroundDemo();else resumeDemo();}if(!document.hidden)foregroundMonitoring();else updateScanButton();});
window.addEventListener('focus',foregroundMonitoring);
window.addEventListener('pageshow',()=>{if(!document.hidden){if(demoMode)resumeDemo();foregroundMonitoring();}});
setInterval(()=>{
 void refreshNativeReadings();updateScanButton();
 if(!wantsMonitoring()||!canMonitor()||scanStarting)return;
 if(!ble.isScanning()){autoMonitor();return;}
 // One recovery attempt only after two discovery windows without fresh telemetry.
 if(!demoMode&&scanPurpose!=='discovery'&&foregroundAt&&!foregroundRetry&&tanks.length&&Date.now()-Math.max(foregroundAt,scanStartedAt)>=2*DISCOVERY_WAIT_MS&&lastTelemetryAt<foregroundAt){foregroundRetry=true;autoAttempted=true;void startMonitoring({restart:true});}
},2000);
updateScanButton();
window.addEventListener('pagehide',()=>{if(demoMode)backgroundDemo();else if(!fwInstalling&&!bluetoothBusy())void ble.stop().catch(()=>{});});
$('permissions').hidden=true;$('permissions').onclick=()=>run(ble.settings);
const DEMO_NOTIFICATION_PREF='mytanks.demo.phoneNotifications';
function readDemoNotificationPref(){try{return localStorage.getItem(DEMO_NOTIFICATION_PREF)==='true';}catch{return false;}}
function savePhoneNotificationPref(){if(demoMode){try{localStorage.setItem(DEMO_NOTIFICATION_PREF,String(localNotificationEnabled));}catch{}}else save('localNotifications',localNotificationEnabled);}
localNotificationEnabled=demoMode?readDemoNotificationPref():load('localNotifications',false);
function phoneNotificationResult(message){$('phoneNotificationResult').textContent=message;}
function sendLocalAlert(message,kind,cloudPush=false){
 if(!installationEnabled)return;
 if(!localNotificationEnabled){showAlertNotice(message,demoMode,kind);return;}
 const title=(demoMode?'DEMO · ':'')+(cloudPush?'Cloud ':'')+(kind==='repeat'?'Repeat Tank Alert':'Tank Alert');
 // A device notification is the only popup when enabled. The tank card and
 // simulated event log still show alert status without duplicating the notification.
 void realBle.notify(message,title).then(delivered=>{
  if(!delivered)phoneNotificationResult('Phone notification not sent. Check browser and Android notification permissions.');
  else phoneNotificationResult('Last phone notification submitted.');
 }).catch(()=>phoneNotificationResult('Phone notification failed. Check browser and Android notification permissions.'));
}
function renderPhoneNotification(){
 syncFirmwareChecks(true);
 if(androidMonitor)$('directMonitoringNotice').textContent='Direct Bluetooth Monitoring: This app monitors nearby sensors in the background while Bluetooth monitoring is enabled. Phone notifications are optional. A provisioned Cloud relay provides remote monitoring when the phone is out of range or unavailable.';
 void syncNativeMonitor();
 if(localNotificationEnabled||!installationEnabled){clearNotices();if(demoMode)$('demoAlertHistory').open=false;}
 $('demoEvents').setAttribute('aria-live',localNotificationEnabled?'off':'polite');
 $('notification').hidden=!installationEnabled;$('notification').textContent=localNotificationEnabled?'Disable Phone Notifications':'Enable Phone Notifications';
 $('phoneNotificationStatus').textContent=!installationEnabled?'Monitoring disabled on this installation.':localNotificationEnabled?(demoMode?'Enabled on this phone · Real phone notifications for directly monitored tanks. Relay-assigned tanks use Cloud Notifications.':'Enabled for all tanks on this phone; device permission is also required.'):'Not enabled.';
}
// Both the tank notification control and Cloud Notifications use the same
// phone-level permission and readiness check. This must start on the user tap.
async function enablePhoneNotifications(){
 if(!installationEnabled)return 'Monitoring is disabled on this installation.';
 let issue='';
 try{
  localNotificationEnabled=await realBle.notificationsPermission();
  if(!localNotificationEnabled)issue='Notifications not allowed or supported. Check site and device permissions.';
  else if(!await realBle.notificationsReady()){localNotificationEnabled=false;issue='Phone notifications are not ready. Reload the app and try again.';}
 }catch(error){localNotificationEnabled=false;issue='Phone notifications could not be enabled. '+(error.message??String(error));}
 finally{savePhoneNotificationPref();renderPhoneNotification();}
 phoneNotificationResult(issue||'Ready. Send a test notification and swipe down from the top of your phone.');
 return issue;
}
function disablePhoneNotifications(){
 localNotificationEnabled=false;savePhoneNotificationPref();renderPhoneNotification();phoneNotificationResult('');
}
$('notification').onclick=()=>run(async()=>{
 const b=$('notification');if(!installationEnabled||b.disabled||cloudSaveBusy||cloudAccountBusy||relaySetupBusy)return;
 const enabled=!localNotificationEnabled,account=demoCloud?.active;
 b.disabled=true;cloudSaveBusy=true;
 try{
  if(enabled){const issue=await enablePhoneNotifications();if(issue){status(issue);return;}}
  else disablePhoneNotifications();
  const message='Phone notifications '+(enabled?'enabled':'disabled')+'.';
  if(demoMode&&demoCloud.covered(relays)){
   try{
    if(demoCloud.active!==account)throw Error('Cloud account changed. Sign in to the relay account and review alert settings.');
    // Use persisted email settings, not an unfinished draft in the cloud form.
    const savedAlerts=liveDemo?await demoCloud.refreshAlerts():demoCloud.account.alerts;
    if(!savedAlerts||demoCloud.active!==account)throw Error('Cloud account changed. Review alert settings.');
    const settings={...savedAlerts,enablePush:enabled};
    await demoCloud.saveAlerts(settings);
    if(liveDemo){if(enabled)await enableCloudPush(demoCloud);else await disableCloudPush(demoCloud);}
    $('cloudAlerts').elements.enablePush.checked=demoCloud.account.alerts.enablePush;
    const saved='Cloud Push: '+(enabled?'On':'Off')+' · Email: '+(settings.enableEmail?'On':'Off');
    cloudSaveResult('Alert settings saved. '+saved+'. '+message+(liveDemo?' Cloud push setting saved.':' Cloud delivery is simulated in Demo Mode.'));
    status(message+' Cloud push notifications '+(enabled?'enabled':'disabled')+'.');
   }catch(error){
    const warning=message+' Cloud push setting not saved: '+(error.message??String(error))+'. Retry in Cloud Notifications.';
    cloudSaveResult(warning,true);status(warning);
   }
  }else if(demoMode&&relays.some(r=>r.provisioned&&r.tankIds.length&&demoCloud.registered(r.id))){
   status(message+' Sign in to the relay cloud account to change its push settings.');
  }else status(message);
 }finally{cloudSaveBusy=false;b.disabled=false;}
});
renderPhoneNotification();
const optionalAccountPanels=[...document.querySelectorAll('#cloudAccountSettings,#tankCloudAccount')];
function resetAccountFields(panel,account){
 panel.querySelector('[data-account-name]').value=account?.name??'';
 panel.querySelector('[data-account-url]').value=realCloud?deployment.cloudUrl:(account?.url??selectedCloudUrl);
 panel.querySelector('[data-account-password]').value='';
 panel.querySelector('[data-account-email]').value='';
 panel.querySelector('[data-account-error]').textContent='';
 setPasswordVisibility(panel.querySelector('[data-password-eye]'),false);
}
function renderAccountPanels(){
 if($('editor').open)renderTankRelayChoices($('tankForm').elements.id.value);
 const account=demoCloud?.account,identity=account?.id??'';
 for(const panel of optionalAccountPanels){
  
  const summary=panel.querySelector('[data-account-summary]');summary.textContent=account?account.name:'Not Signed In';summary.title=summary.textContent;
  panel.querySelector('[data-account-help]').textContent=realAccountMode||remoteViewer?(account?'Signed in. Manage this account’s tanks, relays and Cloud Notifications.':(realAccountMode&&cloudMonitor.available?'Cloud monitoring remains connected. Sign in to manage settings.':'Connect to your existing Cloud account once to authorize this phone.')):!demoMode?'Bluetooth monitoring works without an account. This deployment has no live Cloud service yet.':account?(!demoCloud.online?'Signed in. Cloud API unavailable; local settings are retained.':accountConfigSync?.blocked?'Signed in. Tank configuration sync paused; sign out and back in to review cloud settings.':'Signed in. Enter credentials below to switch accounts. Tank settings are synchronized with your demo account.'):'Connect to Cloud to sign in. For a new demo account, also enter an email address.';
  if(realCloud)panel.querySelector('[data-account-url]').readOnly=true;
  panel.querySelector('[data-account-create]').hidden=true;
  panel.querySelector('[data-account-signin]').textContent='Connect to Cloud';
  panel.querySelector('[data-account-email-label]').hidden=!emulatedAccountActions;
  if(panel.dataset.identity!==identity){panel.dataset.identity=identity;resetAccountFields(panel,account);}
  for(const control of panel.querySelector('[data-account-fields]').querySelectorAll('input,button'))control.disabled=!cloudAccountAvailable||cloudAccountBusy;
  const signOut=panel.querySelector('[data-account-signout]');signOut.hidden=!account;signOut.disabled=cloudAccountBusy||relaySetupBusy;
  const remove=panel.querySelector('[data-account-delete]');remove.hidden=!account&&!emulatedAccountActions;remove.disabled=cloudAccountBusy||relaySetupBusy||cloudSaveBusy||remoteWriteBusy;
 }
}
function clearCloudCredentials(){
 for(const panel of optionalAccountPanels)resetAccountFields(panel,demoCloud?.account);
 $('cloud').elements.password.value='';setPasswordVisibility($('cloudAccountShowPassword'),false);
 $('relayCloudPassword').value='';setPasswordVisibility($('relayShowCloudPassword'),false);
}
async function authenticateCloud(fields){
 if(!cloudAccountAvailable||cloudAccountBusy||relaySetupBusy||cloudSaveBusy||remoteWriteBusy)return false;
 const {url,account,password,email}=fields;
 if(!validUsername(account))throw Error(USERNAME_RULE);
 if(!validLoginPassword(password))throw Error('Enter your Password');
 const old=demoCloud.active;
 cloudAccountBusy=true;renderAccountPanels();
 const relayButtons=[...$('relayCloudFields').querySelectorAll('button'),$('saveRelay'),$('provisionRelay')];
 const dialogButtons=[...$('cloud').querySelectorAll('button')];
 const priorDisabled=new Map([...relayButtons,...dialogButtons].map(b=>[b,b.disabled]));
 for(const b of priorDisabled.keys())b.disabled=true;
 try{
  if(liveDemo&&liveDelivery)await liveDelivery;
  if(remoteRefresh)await remoteRefresh;
  if(realCloud&&old&&demoCloud.account.name.toLowerCase()!==account.toLowerCase())await disableCloudPush(demoCloud);
  try{await demoCloud.authenticate(url,account,password,false);}
  catch(error){
   // An optional address permits account creation only in the emulated demo.
   // Never turn an invalid Live login into a registration attempt.
   if(!emulatedAccountActions||error.code!=='INVALID_LOGIN'||!email.trim())throw error;
   if(!validEmail(email))throw Error(EMAIL_RULE);
   if(!validNewPassword(password))throw Error(PASSWORD_RULE);
   try{await demoCloud.authenticate(url,account,password,true,null,email);}
   catch(createError){if(createError.code==='ACCOUNT_EXISTS')throw error;throw createError;}
  }
  if(old&&old!==demoCloud.active)dropCloudOnlyTanks(old);if(realAccountMode&&cloudMonitor.owner&&cloudMonitor.owner!==demoCloud.active){dropCloudOnlyTanks(cloudMonitor.owner);try{await cloudMonitor.clear(true);}catch(error){await cloudMonitor.clear(false);console.debug('Previous monitoring credential revocation pending',error.message);}}accountConfigSync=null;liveAssignmentBaseline.clear();cloudFormAccount=null;
  cloudView=null;
  const installer=installerRelay();
  remoteViewer=realAccountMode||!!(liveDemo&&demoCloud.account.relayIds.length&&!(installer?.account===demoCloud.active&&demoCloud.account.relayIds.includes(installer.id)));
  if(liveDemo&&!remoteViewer){
   const id=installer?.account===demoCloud.active?installer.id:demoCloud.account.relayIds[0];
   if(id){
    await resumeVirtualRelay(id);
   }
  }
  const login=$('cloud').elements;login.account.value=demoCloud.account.name;login.url.value=demoCloud.account.url;
  clearCloudCredentials();
  if(remoteViewer)await refreshRemoteCloud();
  else {deliverDemoRelay();drawDemo();}
  if(realCloud)try{if(!installationEnabled)await disableCloudPush(demoCloud);else {await reconcileCloudPushOwner(demoCloud);if(demoCloud.account.alerts.enablePush&&await cloudPushPermissionGranted())await enableCloudPush(demoCloud);}}catch(error){cloudSaveResult(error.message,true);}

  $('cloudAccountSettings').open=false;$('tankCloudAccount').open=false;
  if($('relayDialog').open)updateRelayAccountControls();
  if(demoCloud.signedIn&&(!remoteViewer||cloudView))status(old&&old!==demoCloud.active?'Switched Cloud account.':'Signed in to Cloud account.');
  return true;
 }finally{
  cloudAccountBusy=false;if(liveDemo)void deliverDemoRelay();for(const [b,disabled] of priorDisabled)b.disabled=disabled;
  renderAccountPanels();
 }
}
for(const panel of optionalAccountPanels){
 const error=panel.querySelector('[data-account-error]');
 const submit=async()=>{
  error.textContent='';
  try{await authenticateCloud({url:panel.querySelector('[data-account-url]').value,account:panel.querySelector('[data-account-name]').value,password:panel.querySelector('[data-account-password]').value,email:panel.querySelector('[data-account-email]').value});}
  catch(e){error.textContent=e.message??String(e);}
 };
 panel.querySelector('[data-account-signin]').onclick=()=>submit();
 panel.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('input')){e.preventDefault();void submit();}});
 panel.addEventListener('toggle',()=>{if(!panel.open)resetAccountFields(panel,demoCloud?.account);});
}
$('editor').addEventListener('close',()=>{remoteTankEdit=null;$('tankCloudAccount').open=false;resetAccountFields($('tankCloudAccount'),demoCloud?.account);});
for(const panel of optionalAccountPanels)panel.querySelector('[data-account-delete]').onclick=()=>{
 if(emulatedAccountActions){showDemoAccountAction('delete-account');return;}
 if(!demoCloud?.signedIn||cloudAccountBusy||relaySetupBusy||cloudSaveBusy||remoteWriteBusy)return;
 const f=$('deleteAccountForm');f.reset();$('deleteAccountError').textContent='';$('deleteAccountName').textContent=demoCloud.account.name;$('deleteAccountDialog').showModal();
};
$('demoAccountActionClose').onclick=()=>$('demoAccountActionDialog').close();
$('cancelDeleteAccount').onclick=()=>$('deleteAccountDialog').close();
$('deleteAccountDialog').addEventListener('cancel',e=>{if(accountDeletionBusy)e.preventDefault();});
$('deleteAccountForm').onsubmit=async e=>{
 e.preventDefault();if(emulatedAccountActions||!demoCloud?.signedIn||cloudAccountBusy||relaySetupBusy||cloudSaveBusy||remoteWriteBusy)return;
 const f=e.currentTarget,owner=demoCloud.active,relayIds=new Set(demoCloud.account.relayIds);
 accountDeletionBusy=cloudAccountBusy=true;renderAccountPanels();$('deleteAccountError').textContent='';
 const controls=[...f.querySelectorAll('button,input')];for(const x of controls)x.disabled=true;
 try{
  if(liveDelivery)await liveDelivery;if(remoteRefresh)await remoteRefresh;
  await demoCloud.deleteAccount(f.elements.password.value);if(realAccountMode)await cloudMonitor.clear(false);
  dropCloudOnlyTanks(owner);
  for(const [id,account] of Object.entries(tankCloudOwners))if(account===owner)delete tankCloudOwners[id];
  delete tankCloudBases[owner];delete tankSyncQueues[owner];delete relayReleaseQueues[owner];syncStorage();save('relayReleaseQueues',relayReleaseQueues);
  relays=relays.filter(r=>!relayIds.has(r.id));save('relays',relays);
  if(installerRelay()?.account===owner){sessionStorage.removeItem(installerKey);localStorage.removeItem(installerKey);}
  accountConfigSync=null;cloudView=null;healthRelayId='';cloudFormAccount=null;liveAssignmentBaseline.clear();remoteViewer=realAccountMode;
  clearCloudCredentials();persist();$('deleteAccountDialog').close();f.reset();if(demoMode)drawDemo();else{renderTanks();renderRelays();renderCloud();}
  status('Cloud account permanently deleted. Local Bluetooth tanks are retained.');
 }catch(error){$('deleteAccountError').textContent=error.message??String(error);}
 finally{accountDeletionBusy=cloudAccountBusy=false;for(const x of controls)x.disabled=false;renderAccountPanels();}
};
for(const panel of optionalAccountPanels)panel.querySelector('[data-account-signout]').onclick=e=>{e.preventDefault();e.stopPropagation();signOutCloud();};
$('relayCloudDetails').addEventListener('toggle',()=>{if(!$('relayCloudDetails').open){const f=$('relayForm').elements;if(!f.password.required)f.password.value='';setPasswordVisibility($('relayShowCloudPassword'),false);}});
function renderCloud(){
 renderAccountPanels();
 const account=demoCloud?.account,covered=(demoCloud?.covered(relays)??false)||!!cloudView?.relays.length;
 $('cloudSetup').hidden=!cloudAccountAvailable;$('cloudSignIn').hidden=!!account;
 $('cloudStatus').textContent=!account?(realAccountMode&&cloudMonitor.available?'Cloud monitoring connected. Sign in only to manage notification settings.':'Connect to Cloud to authorize this phone and manage notification settings.'):account.name+(covered?' · Relay registered':' · No registered relay with assigned tanks')+(demoCloud?.online?'':' · Cloud API unavailable');
 $('cloudAlerts').hidden=!account;$('realCloudPush').hidden=!realCloud||!account;$('liveDemoNotice').hidden=!liveDemo;$('enableThisPhonePush').hidden=!demoMode||!remoteViewer||!account?.alerts.enablePush;$('testCloudPush').disabled=!installationEnabled;$('emulatedCloudNotice').hidden=!demoMode||liveDemo||!account;
 if(cloudFormAccount!==demoCloud?.active){
  cloudSaveResult('');cloudFormAccount=demoCloud?.active;
  loadAlertFields(account?.alerts);
 }
}
function loadAlertFields(a,checkEmail=true){
 const f=$('cloudAlerts').elements;
 f.enableEmail.checked=!!a?.enableEmail;f.email.value=a?.email||demoCloud?.account?.email||'';
 f.enablePush.checked=a?.enablePush??true;f.email.required=f.enableEmail.checked;
 alertDraft=false;
 resetEmailControls();
 if(checkEmail&&realCloud&&a?.enableEmail)void refreshEmailDeliveryStatus();
}
$('cloudAlerts').addEventListener('input',e=>{if(['enableEmail','enablePush','email'].includes(e.target.name)){alertDraft=true;resetEmailControls('Save Alert Settings to check email confirmation.');}});
let cloudSettingsRefreshing=false;
async function refreshCloudSettings(){
 if(!demoCloud?.signedIn||cloudSaveBusy||cloudSettingsRefreshing||alertDraft)return;
 const account=demoCloud.active;
 cloudSettingsRefreshing=true;
 const form=$('cloudAlerts');
 let edited=false;
 const changed=()=>{edited=true;};
 form.addEventListener('input',changed);
 try{
  const alerts=await demoCloud.refreshAlerts();
  if(alerts&&account===demoCloud.active&&!edited&&!cloudSaveBusy){
   loadAlertFields(alerts);
   cloudSaveResult('Cloud settings refreshed.');
  }
 }catch{
  if(account===demoCloud.active&&!edited)cloudSaveResult('Unable to refresh Cloud Notifications. Your displayed settings are unchanged.',true);
 }finally{form.removeEventListener('input',changed);cloudSettingsRefreshing=false;}
}
$('cloudDetails').addEventListener('toggle',()=>{
 if($('cloudDetails').open)void refreshCloudSettings();
});
$('cloud').onsubmit=async e=>{
 e.preventDefault();const f=e.currentTarget.elements;
 try{if(await authenticateCloud({url:f.url.value,account:f.account.value,password:f.password.value,email:f.email.value}))$('cloudAccountDialog').close();}
 catch(error){status(error.message??String(error));}
};
async function signOutCloud(){
 if(!cloudAccountAvailable||cloudAccountBusy||relaySetupBusy||cloudSaveBusy||remoteWriteBusy||!demoCloud.signedIn)return;
 if(liveDemo){cloudAccountBusy=true;try{if(liveDelivery)await liveDelivery;}finally{cloudAccountBusy=false;}}
 if(realCloud&&!realAccountMode)try{await disableCloudPush(demoCloud);}catch(error){status(error.message);return;}
 const priorOwner=demoCloud.active;transientRelayCode=null;
 if(realAccountMode){if(remoteRefresh)await remoteRefresh;try{await cloudMonitor.ensure(demoCloud,appInstallationId);}catch(error){if(cloudMonitor.owner!==demoCloud.active)await cloudMonitor.clear(false);status('Unable to establish independent Cloud monitoring: '+error.message);}}
 demoCloud.signOut();if(!realAccountMode||!cloudMonitor.available){dropCloudOnlyTanks(priorOwner);cloudView=null;}accountConfigSync=null;healthRelayId='';remoteViewer=realAccountMode;clearCloudCredentials();if(demoMode)drawDemo();else{renderTanks();renderRelays();}
 if($('relayDialog').open)updateRelayAccountControls();
 status(realAccountMode&&cloudMonitor.available?'Signed out of account management. Cloud readings and existing notifications continue.':'Signed out. Local Bluetooth monitoring continues; registered relays continue uploading.');if(realAccountMode)void refreshRemoteCloud();
}
function showCloudAccount(){
 if(!cloudAccountAvailable)return;const f=$('cloud').elements;f.password.value='';f.email.value='';setPasswordVisibility($('cloudAccountShowPassword'),false);
 if(demoCloud.account){f.account.value=demoCloud.account.name;f.url.value=demoCloud.account.url;}
 else {f.url.value=selectedCloudUrl;if(!f.account.value)f.account.value=realCloud?'':SAMPLE_ACCOUNT;}
 if(realCloud){f.url.value=selectedCloudUrl;f.url.readOnly=true;$('createCloudAccount').hidden=true;}
 $('createCloudAccount').hidden=true;
 $('cloudDialogEmailLabel').hidden=!emulatedAccountActions;
 dialogStatus();$('cloudAccountDialog').showModal();
}
$('cloudSignIn').onclick=()=>showCloudAccount();
$('cancelCloudAccount').onclick=()=>{if(cloudAccountBusy)return;$('cloudAccountDialog').close();$('cloud').elements.password.value='';setPasswordVisibility($('cloudAccountShowPassword'),false);};
$('cloudAccountDialog').addEventListener('cancel',e=>{e.preventDefault();$('cancelCloudAccount').click();});
function cloudSaveResult(message='',warning=false){
 const line=$('cloudSaveResult');line.textContent=message;line.hidden=!message;line.classList.toggle('warn',warning);
}
$('cloudAlerts').elements.enableEmail.onchange=e=>{$('cloudAlerts').elements.email.required=e.target.checked;cloudSaveResult();};
$('cloudAlerts').elements.enablePush.onchange=()=>cloudSaveResult();
$('cloudAlerts').elements.email.oninput=()=>cloudSaveResult();
$('cloudAlerts').onsubmit=async e=>{
 e.preventDefault();
 if(!cloudAccountAvailable||cloudSaveBusy||cloudAccountBusy||relaySetupBusy)return;
 const form=e.currentTarget,f=form.elements,account=demoCloud.active;
 const settings={enableEmail:f.enableEmail.checked,email:f.email.value.trim(),enablePush:f.enablePush.checked};
 if((settings.enableEmail||settings.email)&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.email)){cloudSaveResult('Enter a valid alert email address.',true);f.email.focus();return;}
 const controls=[...form.querySelectorAll('input,button')],phoneButton=$('notification'),phoneWasDisabled=phoneButton.disabled;
 if(phoneWasDisabled){cloudSaveResult('Wait for the phone notification operation to finish, then save again.',true);return;}
 cloudSaveBusy=true;
 for(const control of controls)control.disabled=true;
 phoneButton.disabled=true;$('saveCloudAlerts').textContent='Saving…';cloudSaveResult();
 let phoneIssue='';
 try{
  // Start the permission request immediately from Save, before any cloud I/O.
  // A saved push opt-out also disables app-level phone alerts on this device.
  if(settings.enablePush&&installationEnabled)phoneIssue=await enablePhoneNotifications();
  if(demoCloud.active!==account)throw Error('Cloud account changed. Review alert settings and try again.');
  // Register before enabling cloud push so an alert cannot be queued in the gap before the device exists.
  if(realCloud&&installationEnabled&&settings.enablePush&&!phoneIssue){try{await enableCloudPush(demoCloud);}catch(error){phoneIssue=error.message;}}
  if(demoCloud.active!==account)throw Error('Cloud account changed. Review alert settings and try again.');
  await demoCloud.saveAlerts(settings);
  if(realCloud&&!settings.enablePush){try{await disableCloudPush(demoCloud);}catch(error){phoneIssue=error.message;}}
  if(!settings.enablePush)disablePhoneNotifications();
  loadAlertFields(demoCloud.account.alerts,false);
  const channels='Cloud Push: '+(settings.enablePush?'On':'Off')+' · Email: '+(settings.enableEmail?'On':'Off');
  const phone=settings.enablePush?(!installationEnabled?' Monitoring disabled on this installation.':phoneIssue?' '+phoneIssue:' Phone notifications enabled on this device.'):' Phone notifications disabled on this device.';
  // Cloud preference is account-wide; a denied device permission must not
  // switch off the saved push setting for another phone on the same account.
  let emailNotice='';
  if(realCloud&&settings.enableEmail)emailNotice=await initiateAlertEmail();
  $('cloudDetails').open=!!emailNotice;
  cloudSaveResult('Alert settings saved. '+channels+'.'+phone+(realCloud?' '+(phoneIssue?'Cloud push registration needs attention.':settings.enablePush?(installationEnabled?'Cloud push enabled on this device.':'Cloud push enabled for the account, not this installation.'):'Cloud push disabled.'):' Cloud delivery is simulated in Demo Mode.')+emailNotice,!!phoneIssue||!!emailNotice);
 }catch(error){
  $('cloudDetails').open=true;
  cloudSaveResult('Alert settings not saved: '+(error.message??String(error))+(settings.enablePush&&!phoneIssue?' Phone notifications are enabled on this device.':''),true);
 }finally{
  cloudSaveBusy=false;
  for(const control of controls)control.disabled=false;
  phoneButton.disabled=phoneWasDisabled;$('saveCloudAlerts').textContent='Save Alert Settings';
 }
};
$('enableThisPhonePush').onclick=async()=>{
 if(!installationEnabled||!realCloud||!demoCloud?.signedIn||cloudSaveBusy||!demoCloud.account.alerts.enablePush)return;
 cloudSaveBusy=true;const button=$('enableThisPhonePush');button.disabled=true;
 try{await enableCloudPush(demoCloud);cloudSaveResult('Cloud Push enabled on this phone. Other phones are unchanged.');}
 catch(error){cloudSaveResult(error.message,true);}
 finally{button.disabled=false;cloudSaveBusy=false;}
};
$('testCloudPush').onclick=async()=>{
 if(!installationEnabled||!realCloud||!demoCloud?.signedIn||cloudSaveBusy||cloudAccountBusy||relaySetupBusy)return;
 const button=$('testCloudPush');button.disabled=true;cloudSaveBusy=true;
 try{
  if(!demoCloud.account.alerts.enablePush)throw Error('Enable Phone Push Notifications and save first.');
  await testCloudPush(demoCloud);cloudSaveResult('Cloud test accepted by the push service. Check your phone notifications.');
 }catch(error){cloudSaveResult('Cloud test failed: '+error.message,true);}
 finally{button.disabled=false;cloudSaveBusy=false;}
};
function pullDemoCloud(){
 if(!demoCloud?.account)return;
 const events=demoCloud.refreshEvents();
 for(const [id,r] of Object.entries(demoCloud.pull())){
  const t=tanks.find(x=>x.id===id);
  if(t&&relayOwnsAlert(t)&&relays.some(x=>demoCloud.owned(x.id)&&x.tankIds.includes(id))){
   const cloudState=demoCloud.alertState(id);if(cloudState)states[id]=cloudState;
   acceptReading(t,r,'Gateway/cloud (Simulated)');
  }
 }
 persist();
 // Emulate delivery of a newly generated cloud push, not a second alert
 // evaluation by the phone. Background history and sign-in never replay pushes.
 if(localNotificationEnabled&&!document.hidden&&!demoCatchingUp)for(const event of events)if(event.push)sendLocalAlert(event.text,event.kind,true);
}
let captureStop=false,cfgLoaded=false;
function graph(id,series,{xMin,xMax,yMin,yMax,xLabel,yLabel,pointsOnly=false}){
 const c=$(id),ctx=c.getContext('2d'),w=c.width,h=c.height,L=58,R=w-20,T=14,B=h-45;ctx.clearRect(0,0,w,h);const px=x=>L+(x-xMin)/Math.max(.001,xMax-xMin)*(R-L),py=y=>B-(y-yMin)/Math.max(.001,yMax-yMin)*(B-T);
 ctx.font='14px sans-serif';ctx.fillStyle='#16343a';ctx.strokeStyle='#d5e1e3';for(let i=0;i<=4;i++){const y=yMin+(yMax-yMin)*i/4,x=xMin+(xMax-xMin)*i/4;ctx.beginPath();ctx.moveTo(L,py(y));ctx.lineTo(R,py(y));ctx.stroke();ctx.fillText(y.toFixed(1),4,py(y)+4);ctx.fillText(x.toFixed(1),px(x)-12,B+17);}
 ctx.fillText(xLabel,(L+R)/2-40,h-5);ctx.save();ctx.translate(12,(T+B)/2);ctx.rotate(-Math.PI/2);ctx.fillText(yLabel,-30,0);ctx.restore();
 for(const s of series){ctx.strokeStyle=s.color;ctx.fillStyle=s.color;let prev=null;for(const p of s.points){if(p.y==null||!Number.isFinite(p.y)||!Number.isFinite(p.x)){prev=null;continue;}const x=px(p.x),y=py(p.y);if(prev&&!pointsOnly){ctx.beginPath();ctx.moveTo(prev[0],prev[1]);ctx.lineTo(x,y);ctx.stroke();}ctx.beginPath();ctx.arc(x,y,pointsOnly?3:4,0,Math.PI*2);ctx.fill();prev=[x,y];}}}
function renderCapture(){const list=history.get(diagTank?.id)??[],valid=list.filter(b=>b.filteredMm!==null),ys=valid.map(b=>b.filteredMm/25.4);$('historyCount').textContent=list.length+' of 10 readings';
 const lo=ys.length?Math.min(...ys):0,hi=ys.length?Math.max(...ys):1;graph('plot',[{color:'#147b83',points:list.map((b,i)=>({x:i+1,y:b.filteredMm==null?null:b.filteredMm/25.4}))}],{xMin:1,xMax:10,yMin:Math.max(0,lo-.25),yMax:hi+.25,xLabel:'Reading',yLabel:'Inches'});
 const peaks=list.flatMap(b=>b.frames.flatMap(f=>f.peaks)).filter(p=>p.mm!=null&&p.db!=null),db=peaks.map(p=>p.db),mx=Math.max(1,...peaks.map(p=>p.mm/25.4));graph('peakPlot',[{color:'#9aa8ad',points:peaks.filter(p=>!p.selected).map(p=>({x:p.mm/25.4,y:p.db}))},{color:'#168447',points:peaks.filter(p=>p.selected).map(p=>({x:p.mm/25.4,y:p.db}))}],{xMin:0,xMax:mx,yMin:Math.min(0,...db)-1,yMax:Math.max(1,...db)+1,xLabel:'Distance (in)',yLabel:'Strength dB',pointsOnly:true});
 const curve=[...list].reverse().find(b=>b.curve)?.curve;$('curvePlot').hidden=!curve;if(curve){const pts=curve.points,subs=[...new Set(pts.map(p=>p.subsweep))];graph('curvePlot',subs.map((s,i)=>({color:['#2563eb','#9333ea','#ea580c','#0891b2'][i%4],points:pts.filter(p=>p.subsweep===s).map(p=>({x:p.mm/25.4,y:p.magnitude}))})),{xMin:Math.min(0,...pts.map(p=>p.mm/25.4)),xMax:Math.max(1,...pts.map(p=>p.mm/25.4)),yMin:0,yMax:Math.max(1,...pts.map(p=>p.magnitude)),xLabel:'Distance (in)',yLabel:'Raw magnitude'});}
 $('download').disabled=!list.length||diagBusy;
}
function updateCfgInches(){for(const [k,id] of [['start','cfgStartIn'],['end','cfgEndIn']])$(id).textContent=(Number($('cfg_'+k).value)/25.4).toFixed(2)+' in';}
function showConfig(c){for(const k of fields)$('cfg_'+k).value=c[k];updateCfgInches();}
function cfgStatus(r){$('cfgStatus').textContent=({0:'Ready',1:'Waiting for calibration',2:'Calibrating',3:'Rejected; previous or default settings restored'})[r.state]+' · revision '+r.revision;}
function controls(){const unavailable=diagSim||!diagSensor;for(const id of ['diag','cfgRead','cfgDefaults','includeCurve'])$(id).disabled=unavailable||diagBusy;$('cfgApply').disabled=unavailable||diagBusy||!cfgLoaded;$('diagStop').disabled=!diagBusy||!captureRunning||captureStop;$('download').disabled=diagBusy||!(history.get(diagTank?.id)?.length);}
let captureRunning=false;
function openDiagnostics(id,selectedTank=null,{restoring=false}={}){if(relayMode()&&captureRunning&&diagSensor===id&&diagTank?.id==='sensor:'+demoCloud.active+':'+id){if(!$('diagDialog').open)$('diagDialog').showModal();rememberRelayDiagnostic();return;}requireCaptureTransportIdle();const t=selectedTank??assignedTank(id);if(!id)return;if(demoMode){const sensor=demo.sensor(id);sensorNames[id]={...sensorNames[id],pairName:'XM126 - '+sensor.mac};}diagSensor=id;diagTank={id:'sensor:'+(relayMode()?demoCloud.active+':':'')+id,name:t?.name||'Unassigned XM126'};diagSim=false;cfgLoaded=false;dialogStatus();$('diagTitle').textContent=diagTank.name+' · Sensor Diagnostics';$('diagCaptureHelp').textContent=relayMode()?'Capture 10 fresh radar readings through your relay, approximately 2–3 seconds apart when the sensor and network permit. The capture continues if you switch apps.':'Capture 10 distinct radar readings. Each reading contains six raw frames and a filtered distance. Keep the phone near the sensor.';$('diagIdentity').textContent='Sensor: '+sensorIdentityLabel(id,t?.sensorMac||tankMacs[t?.id]);$('cfgStatus').textContent='Read Current Settings before applying.';showConfig(defaults);renderCapture();controls();$('diagDialog').showModal();if(relayMode()){rememberRelayDiagnostic();void run(()=>captureRelayDiagnostics(true,!restoring));}else if(!restoring)void run(capture);else status('Previous capture may have been interrupted. Select Capture Readings to start again.');}
function stopDiagnosticCapture(){
 if(!captureRunning)return;
 captureStop=true;
 $('diagStop').disabled=true;
 status(relayMode()?'Stopping relay capture…':'Capture cancelled. Partial data retained.');
}
function closeDiagnostic(){
 if(relayMode()&&captureRunning){forgetRelayDiagnostic();$('diagDialog').close();return;}
 if(relayMode())forgetRelayDiagnostic();
 if(diagBusy&&!captureRunning){status('Finish the current settings operation first.');return;}
 if(captureRunning)stopDiagnosticCapture();
 $('diagDialog').close();
}
$('closeDiag').onclick=closeDiagnostic;
$('diagDialog').addEventListener('cancel',e=>{e.preventDefault();closeDiagnostic();});
async function capture(){
 if(diagBusy||manualReadBusy||diagSim||!diagSensor)return;
 const id=diagSensor,t=diagTank;
 diagBusy=true;captureRunning=true;captureStop=false;history.set(t.id,[]);renderCapture();controls();renderTanks();status('Connecting to '+t.name+'…');
 try{
  const result=await ble.capture(id,{count:10,includeCurve:$('includeCurve').checked,cancelled:()=>captureStop,onStatus:message=>{if(!captureStop)status(message);},onBatch:(b,n)=>{if(captureStop)return;history.get(t.id).push({...b,id,name:t.name});renderCapture();const message='Captured '+n+' of 10 distinct readings.';status(message);bluetoothScope()?.report(message);}});
  if(!captureStop)status(result.stopped?'Capture stopped. Partial data retained.':result.timedOut?'No fresh radar response before timeout. Partial data retained. Check the sensor and retry.':'Capture complete.');
 }catch(error){if(error.name==='AbortError'){captureStop=true;status('Capture cancelled. Partial data retained.');}else if(!captureStop)throw error;}
 finally{captureRunning=false;diagBusy=false;scanActive=ble.isScanning();autoAttempted=false;updateScanButton();renderCapture();controls();renderTanks();void autoMonitor();}
}
const relayDiagnosticKey='troutsense.relay-diagnostic-dialog';
function rememberRelayDiagnostic(startedAt=null){try{const prior=JSON.parse(sessionStorage.getItem(relayDiagnosticKey)??'null');const same=prior?.owner===demoCloud.active&&prior?.id===diagSensor;sessionStorage.setItem(relayDiagnosticKey,JSON.stringify({owner:demoCloud.active,id:diagSensor,startedAt:startedAt??(same?prior.startedAt:null)}));}catch{}}
function forgetRelayDiagnostic(){try{sessionStorage.removeItem(relayDiagnosticKey);}catch{}}
function restoreRelayDiagnosticDialog(){
 if(!relayMode()||!demoCloud?.signedIn||document.hidden||$('diagDialog').open||captureRunning||captureTransportBusy()||document.querySelector('dialog[open]'))return;
 try{const saved=JSON.parse(sessionStorage.getItem(relayDiagnosticKey)??'null');if(saved?.owner!==demoCloud.active)return;
 const t=cloudView?.tanks?.find(t=>sameRelaySensor(t.sensorMac,saved.id));if(t)openDiagnostics(relayHandle(t.sensorMac),t,{restoring:true});
 }catch{}
}
async function captureRelayDiagnostics(resume=false,startIfMissing=true){
 if(diagBusy||manualReadBusy||diagSim||!diagSensor)return;
 const id=diagSensor,t=diagTank;
 const cacheKey='troutsense.relay-diagnostic-results:'+demoCloud.active+':'+id;
 if(!resume){history.set(t.id,[]);try{sessionStorage.removeItem(cacheKey);}catch{}}
 if(!history.has(t.id)){try{history.set(t.id,JSON.parse(sessionStorage.getItem(cacheKey)??'[]'));}catch{history.set(t.id,[]);}}

 diagBusy=true;captureRunning=true;captureStop=false;renderCapture();controls();renderTanks();
 let startedAt=Date.now();if(resume){try{const prior=JSON.parse(sessionStorage.getItem(relayDiagnosticKey)??'null');if(prior?.owner===demoCloud.active&&prior?.id===id&&Number.isFinite(prior.startedAt)&&startedAt-prior.startedAt>=0&&startedAt-prior.startedAt<45*60000)startedAt=prior.startedAt;}catch{}}rememberRelayDiagnostic(startedAt);
 const root=$('captureProgress'),progress=createOperationProgress(operationEstimate({operation:'capture',throughRelay:true,connectionSeconds:expectedSensorConnectionSeconds(id),count:10,curve:$('includeCurve').checked}),{startedAt});
 if(resume&&history.get(t.id).length){progress.phase(1);progress.fraction(history.get(t.id).length/10);}
 root.hidden=false;paintOperationProgress(root,progress);const timer=setInterval(()=>paintOperationProgress(root,progress),250);
 const update=(message,timing)=>{if(timing?.phase==='action')progress.phase(1);if(timing?.phase==='post')progress.phase(2);if($('diagDialog').open&&diagSensor===id)$('diagDialog').querySelector('.dialog-status').textContent=message;};
 update('Retrieving relay diagnostic capture…');
 try{
  let received=false;
  const result=await relayBle.diagnosticCapture(id,{count:10,includeCurve:$('includeCurve').checked,resume,startIfMissing:startIfMissing&&!history.get(t.id).length,cancelled:()=>captureStop,onStatus:update,onBatch:(b,n)=>{
   progress.phase(1);progress.fraction(n/10);if(!received){history.set(t.id,[]);received=true;}history.get(t.id)[n-1]={...b,id,name:t.name};try{sessionStorage.setItem(cacheKey,JSON.stringify(history.get(t.id)));}catch{}renderCapture();
  }});
  if(!result.notFound&&!result.stopped&&!result.timedOut)progress.complete();else progress.stop(result.stopped?'Cancelled':result.timedOut?'Expired':'Interrupted');
  update(result.notFound?'Previous capture retained. Select Capture Readings to start again.':result.stopped?'Capture stopped. Partial data retained.':result.timedOut?'Capture expired. Partial data retained. Check relay health.':'Capture complete.');
 }catch(error){progress.stop('Failed');if(error.code==='RELAY_UPDATE_REQUIRED'){update('The Cloud has not received a compatible relay firmware report. If you already updated the relay, open My Relays → Health → Refresh Relay Health, then retry. Do not factory reset.');}else update(error.message);}
 finally{clearInterval(timer);paintOperationProgress(root,progress);captureRunning=false;diagBusy=false;renderCapture();controls();renderTanks();}
}
$('diag').onclick=()=>run(()=>relayMode()?captureRelayDiagnostics():capture());$('diagStop').onclick=stopDiagnosticCapture;
$('cfg_start').oninput=updateCfgInches;$('cfg_end').oninput=updateCfgInches;
$('cfgDefaults').onclick=()=>{showConfig(defaults);$('cfgStatus').textContent='Defaults loaded into form only. Read current settings before applying.';};
$('cfgRead').onclick=()=>run(async()=>{if(diagBusy)return;diagBusy=true;controls();try{const r=await ble.readDetector(diagSensor);showConfig(decodeDetector(r.activeConfig));cfgStatus(r);cfgLoaded=true;}finally{diagBusy=false;scanActive=false;updateScanButton();controls();}});
$('cfgForm').onsubmit=e=>{e.preventDefault();run(async()=>{if(diagBusy||!cfgLoaded)return;const c=Object.fromEntries(fields.map(k=>[k,Number($('cfg_'+k).value)])),s=encodeDetector(c);if((c.method===2||c.leak)&&!confirm('This setting may require calibration with the target removed. Apply now?'))return;diagBusy=true;controls();$('cfgStatus').textContent='Applying settings; waiting for confirmation…';try{const r=await ble.applyDetector(diagSensor,s,cfgStatus);if(!demoMode)rememberDetector(knownMac(diagSensor,sensorNames),r.activeConfig);showConfig(decodeDetector(r.activeConfig));$('cfgStatus').textContent='Settings applied and verified · revision '+r.revision;}catch(e){cfgLoaded=false;$('cfgStatus').textContent=e.message;throw e;}finally{diagBusy=false;scanActive=false;updateScanButton();controls();}});};
$('download').onclick=()=>run(()=>{const batches=history.get(diagTank?.id)??[];if(!batches.length)throw Error('Capture readings first');const data={format:'xm126-diagnostic-capture',version:1,tank:diagTank.name,sensorId:diagSensor,requestedReadings:10,capturedReadings:batches.length,batches:batches.map(b=>({...b,filteredIn:b.filteredMm==null?null:b.filteredMm/25.4,detectorSettings:decodeDetector(b.config),frames:b.frames.map(f=>({...f,peaks:f.peaks.map(p=>({...p,inches:p.mm==null?null:p.mm/25.4}))}))}))};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='xm126-diagnostics-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
setInterval(renderTanks,60000);
if(!realBle.native&&import.meta.env.PROD&&'serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(e=>status(e.message));
renderTanks();renderDevices();
function showAlertNotice(message,sim,kind){if(localNotificationEnabled)return;const root=$('alertNotices'),item=el('div',null,'alert-notice');const content=el('div');content.append(el('strong',(sim?'DEMO · ':'')+(kind==='repeat'?'Repeat Alert':'Tank Alert')),el('div',message));if(sim)content.append(el('small','Simulated time: +'+demo.step*DEMO_MINUTES_PER_STEP+' min','tank-meta'));const close=button('Dismiss',()=>{item.remove();root.hidden=!root.children.length;});close.className='text-action';item.append(content,close);root.prepend(item);root.hidden=false;while(root.children.length>4)root.lastElementChild.remove();}
function clearNotices(){$('alertNotices').replaceChildren();$('alertNotices').hidden=true;}

function demoAge(ts){if(ts==null)return 'Never';const age=Math.max(0,Math.floor(((demoMode?demo.now:Date.now())-ts)/60000));return age===0?'Just now':age+' min ago';}
function localRelayAvailable(){return demoMode&&!remoteViewer&&demoPhoneLAN&&demo.relayOnline&&!demo.relay.restarting;}
function relayLocalHealthAvailable(){return demoMode&&!remoteViewer&&(demo.phoneInRange||localRelayAvailable());}
function localPhysicalRelay(id){return !demoMode&&(relays.some(r=>r.id===id)||nearbyRelays.has(id));}
function canViewRelayHealth(id){return localPhysicalRelay(id)||(demoMode&&!remoteViewer&&(relays.some(r=>r.id===id)||nearbyRelays.has(id)))||!!demoCloud?.owned(id)||!!cloudView?.relays.some(r=>r.relayId===id);}
function relayHealthSnapshot(id){
 const remote=cloudView?.relays.find(r=>r.relayId===id)??(demoCloud?.owned(id)?demoCloud.relayState(id):null),local=relayLocalHealthAvailable();
 return {source:local?'Local Relay (Simulated)':remote?.health?'Cloud · Last Relay Report':remote||demoCloud?.owned(id)?'Cloud · No Relay Report Yet':'Local Bluetooth Diagnostics',health:local?demo.relay.health(demo.now,demo.relayOnline,demo.queue.size):remote?.health??null,job:remote?.job??null,lastSeen:remote?.lastSeen??null,local};
}
function showNoUpdates(device,installed,latest,local=false,reason=''){
 const summary=(device==='Relay'?'Relay last reported firmware ':'Sensor installed firmware ')+installed+'. ';
 $('noUpdatesMessage').textContent=summary+(reason||(local?'The selected firmware is not newer.':latest?'No newer approved firmware is available.':'No approved firmware update has been published yet.'))+(latest?' Available version: '+latest+'.':'');
 if(!$('noUpdatesDialog').open)$('noUpdatesDialog').showModal();
}
$('noUpdatesOK').onclick=()=>$('noUpdatesDialog').close();
function openRelayHealth(id){
 if(!canViewRelayHealth(id))throw Error('Discover the relay nearby or sign in to view its Cloud health.');
 healthRelayId=id;relayManifest=null;localRelayDiagnostic=null;dialogStatus();$('relayHealthFirmware').open=false;
 $('relayHealthLocal').hidden=false;$('relayHealthAuth').open=false;$('relayHealthCode').value='';$('relayLocalDiagnosticResult').textContent='';
 $('relayHealthTitle').textContent='Relay Health';$('relayHealthIdentity').textContent=(cloudView?.relays.find(r=>r.relayId===id)?.name??relays.find(r=>r.id===id)?.name??relayName(id));
 if(remoteViewer&&(demoCloud?.owned(id)||cloudView?.relays.some(r=>r.relayId===id)))void refreshRemoteCloud();else if(demoMode)deliverDemoRelay();renderRelayHealth();$('relayHealthDialog').showModal();
}
function relayFirmwareCompleted(update){return update?.progress===100&&['installed','confirmed'].includes(update.state);}
function renderRelayHealth(){
 if(!healthRelayId)return;
 const cloudOwner=!!demoCloud?.owned(healthRelayId),physical=!demoMode;
 const snap=relayHealthSnapshot(healthRelayId),h=snap.health,root=$('relayHealthStats'),sensors=$('relayHealthSensors');
 const logWasOpen=!!root.querySelector('#relayOperationLog')?.open;
 root.replaceChildren();sensors.replaceChildren();$('relayHealthReception').hidden=true;
 $('relayHealthCode').closest('label').hidden=!!cloudOwnedRelayCode(healthRelayId);
 $('relayRepairCloud').hidden=demoMode||!realAccountMode||!cloudOwner;$('relayRepairCloud').disabled=relaySetupBusy||!demoCloud?.online||!cloudOwner;
 $('relayReadLocalDiagnostics').disabled=relaySetupBusy;$('relayReadLocalDiagnostics').textContent='Refresh Relay Health';$('relayHealthAuth').hidden=relayMode();
 $('relayHealthLocal').hidden=false;
 $('relayReadLegacyDiagnostics').disabled=relaySetupBusy;
 const row=(label,value)=>root.append(el('p',label+': '+value,'relay-health-row'));
 const assigned=remoteViewer&&(cloudOwner||cloudView?.relays.some(r=>r.relayId===healthRelayId))?(cloudView?.tanks??[]).filter(t=>cloudView?.relays.find(r=>r.relayId===healthRelayId)?.tankIds.includes(t.id)):tanks.filter(t=>relays.find(r=>r.id===healthRelayId)?.tankIds.includes(t.id));
 const pendingRelease=cloudView?.relays.find(r=>r.relayId===healthRelayId)?.releasePending;
 if(pendingRelease)root.append(el('p','Factory reset pending. If the relay has already been reset, close Health and select Reconnect Relay. Do not reset it again.','warn'));
 if(h){
  const stale=!snap.local&&Date.now()-h.observedAt>15*60000;if(stale)root.append(el('p','Relay offline or not reporting. The values below are from its last report, not its current state.','warn'));
  row(snap.local?'Firmware':'Last Reported Firmware',h.firmwareVersion);row('Uptime',Math.floor(h.uptimeSeconds/60)+' min');row('Wi-Fi Network',h.network||(!snap.local?'Not included in cloud report':'Not configured'));
  row(stale?'Last Reported Wi-Fi':'Wi-Fi',h.wifiConnected?'Connected · '+h.wifiRssi+' dBm':'Disconnected');
  row('Last Cloud Contact',demoAge(h.lastCloudContact??snap.lastSeen));row('Last Reading Upload',demoAge(h.lastUpload));row('Queued Readings',String(h.queuedReadings));
  row('Health Report',demoAge(h.observedAt)+((demoMode?demo.now:Date.now())-h.observedAt>(demoMode?35:15)*60000?' · Stale':''));
  if(h.lastHttpStatus!==undefined)row('Last HTTP Status',h.lastHttpStatus);
  if(h.ipAddress)row('Relay IP Address',h.ipAddress);
  if(h.resetReason!==undefined)row('Reset Reason',({1:'Power on',2:'External reset',3:'Software reset',4:'Panic',5:'Interrupt watchdog',6:'Task watchdog',7:'Other watchdog',8:'Deep sleep',9:'Brownout',10:'SDIO'})[h.resetReason]??String(h.resetReason));
  if(h.freeHeap!==undefined)row('Free Memory',Math.round(h.freeHeap/1024)+' KB');
  if(h.droppedReadings!==undefined)row('Superseded or Rejected Readings',h.droppedReadings);
  if(relayMode()){
   const log=el('details');log.id='relayOperationLog';log.open=logWasOpen;log.append(el('summary','Relay Operation Log'));
   if(h.operationLog?.length){
    const copy=button('Copy Operation Log',async()=>{
     const text=['Relay firmware: '+h.firmwareVersion,'Last HTTP status: '+(h.lastHttpStatus??'Unknown'),...h.operationLog.map(e=>[e.at?new Date(e.at).toISOString():'At boot',e.action,e.sensorMac??'',e.code,e.message??relayStatusMeaning(e.code)].filter(Boolean).join(' · '))].join('\n');
     try{await navigator.clipboard.writeText(text);copy.textContent='Copied';}
     catch{const fallback=el('textarea');fallback.value=text;fallback.readOnly=true;fallback.rows=8;log.append(fallback);fallback.select();}
    });log.append(copy);
   }
   if(!h.operationLog?.length)log.append(el('p','No operation log reported. Relay firmware 0.1.26 or later is required.','muted'));
   else for(const event of [...h.operationLog].reverse()){const r=el('p',event.code+' · '+(event.message||relayStatusMeaning(event.code)),'relay-health-row');r.append(el('small',' '+event.action+(event.sensorMac?' · '+event.sensorMac:'')+' · '+(event.at?new Date(event.at).toLocaleTimeString():'At boot'),'tank-meta'));log.append(r);}
   root.append(log);
  }
  for(const t of assigned){
   const reception=h.sensors?.[t.sensorMac??tankMacs[t.id]];if(!reception)continue;
   const r=el('div',null,'diag-known-row');r.append(el('strong',t.name),el('small',demoAge(reception.observedAt)+' · '+(reception.rssi??'—')+' dBm'+((demoMode?demo.now:Date.now())-reception.observedAt>freshnessMinutes(t.radarMinutes)*60000?' · No Recent Reception':''),'tank-meta'));sensors.append(r);$('relayHealthReception').hidden=false;
  }
 }
 const u=h?.update,job=snap.job,update=realAccountMode?job:job&&relayUpdateBusy(job.state)?job:u,staleJob=realAccountMode&&job?.updatedAt&&Date.now()-job.updatedAt>30*60000,busy=(!staleJob&&relayUpdateBusy(update?.state))||(snap.local&&(demo.relay.busy||demo.relay.restarting));
 const installedVersion=localRelayDiagnostic?.firmwareVersion??h?.firmwareVersion??null;
 const completed=relayFirmwareCompleted(update),completedVersion=update?.version??update?.target??installedVersion;
 const otaCapable=!realAccountMode||!!h&&(!newer('0.1.10',h.firmwareVersion));
 $('relayFirmwareVersions').textContent='Installed: '+(installedVersion??'Unknown')+(relayManifest?' · Available: '+relayManifest.version:'');
 $('relayFirmwareStatus').textContent=!completed&&update?.state!=='idle'&&update?.message?update.message:relayManifest?(!installedVersion?'Installed firmware unknown. Refresh Relay Health to identify it.':!newer(relayManifest.version,installedVersion)?'No newer firmware is available.':'Update available.'):remoteViewer?'Relay firmware commands require the working relay firmware and connection.':'Check for Updates.';
 if(completed&&(!relayManifest||!installedVersion||!newer(relayManifest.version,installedVersion)))$('relayFirmwareStatus').textContent='Firmware '+(completedVersion??'update')+' installed successfully.';
 else if(physical&&!cloudOwner){if(!relayManifest)$('relayFirmwareStatus').textContent='Check for updates without signing in. Cloud installation requires the relay owner to sign in.';else if(installedVersion&&newer(relayManifest.version,installedVersion))$('relayFirmwareStatus').textContent+=' Sign in as the relay owner to install via Cloud.';}
 else if(realAccountMode&&!h&&(!installedVersion||relayManifest&&newer(relayManifest.version,installedVersion)))$('relayFirmwareStatus').textContent=localRelayDiagnostic?.cloudConfigured===false?'Cloud credential missing. Use Repair Cloud Connection first.':'Waiting for the relay to report its firmware to Cloud before installation.';
 else if(realAccountMode&&h&&!otaCapable)$('relayFirmwareStatus').textContent='This relay firmware does not support Cloud updates.';
 else if(staleJob&&relayUpdateBusy(update?.state))$('relayFirmwareStatus').textContent='Update has not reported progress for 30 minutes. Check relay health, then retry.';
 $('relayFirmwareProgress').hidden=!update||update.state==='idle'||completed;$('relayFirmwareBar').value=update?.progress??0;$('relayFirmwarePercent').textContent=(update?.progress??0)+'%';
 const available=!!relayManifest&&!!h&&newer(relayManifest.version,h.firmwareVersion)&&!busy&&cloudOwner;
 $('relayCheckFirmware').disabled=relayCatalogChecking||relaySetupBusy||busy||(physical?false:(remoteViewer&&!realAccountMode)||(liveDemo&&!localRelayAvailable())||!cloudOwner||(!demoCloud?.online&&!localRelayAvailable()));
 $('relayCloudInstall').disabled=(remoteViewer&&!realAccountMode)||liveDemo||!available||!demoCloud?.online||!otaCapable;
 $('relayLocalInstall').hidden=physical;$('relayLocalInstall').disabled=!available||!localRelayAvailable();
 $('relayRestart').disabled=relaySetupBusy||busy||(physical?!canViewRelayHealth(healthRelayId):!relayLocalHealthAvailable()||!cloudOwner);
 $('relayHealthFirmware').hidden=false;$('relayFirmwareHelp').textContent=realAccountMode?'Keep the relay powered during firmware updates.':'The demo simulates download, verification, reboot and rollback. No real firmware is flashed.';
}
$('relayHealthClose').onclick=()=>{if(relaySetupBusy)return;transientRelayCode=null;$('relayHealthCode').value='';$('relayHealthDialog').close();healthRelayId='';relayManifest=null;localRelayDiagnostic=null;};
$('relayHealthDialog').addEventListener('cancel',e=>{e.preventDefault();$('relayHealthClose').click();});
$('relayCheckFirmware').onclick=()=>run(async()=>{
 const id=healthRelayId;
 if(!demoMode){
  if(!localRelayDiagnostic&&!relayHealthSnapshot(id).health&&localPhysicalRelay(id))await localRelayHealthCommand();
  if(id!==healthRelayId)return;
  relayCatalogChecking=true;$('relayCheckFirmware').disabled=true;$('relayFirmwareStatus').textContent='Checking approved firmware…';
  try{const catalog=await fetchRelayCatalog(deployment.cloudUrl);if(id!==healthRelayId)return;relayManifest=catalog;}
  catch(e){if(id===healthRelayId){relayManifest=null;renderRelayHealth();$('relayFirmwareStatus').textContent=e.message;}return;}
  finally{relayCatalogChecking=false;if(id===healthRelayId)$('relayCheckFirmware').disabled=false;}
 }else{
  if(!demoCloud.owned(id))throw Error('Sign in as the relay owner.');
  relayManifest=demoCloud.online&&!liveDemo?await demoCloud.checkRelayFirmware():localRelayAvailable()?RELAY_MANIFEST:null;
 }
 const installed=localRelayDiagnostic?.firmwareVersion??relayHealthSnapshot(id).health?.firmwareVersion;
 renderRelayHealth();
 if(!relayManifest)showNoUpdates('Relay',installed??'Unknown',null,false,'No approved firmware update is available.');
 else if(installed&&!newer(relayManifest.version,installed))showNoUpdates('Relay',installed,relayManifest.version);
});
$('relayCloudInstall').onclick=()=>run(async()=>{
 if(liveDemo)throw Error('Cloud firmware updates are not yet available in staging.');
 if(!relayManifest||!demoCloud.owned(healthRelayId))throw Error('Check for updates first.');
 if(!confirm('Install relay firmware '+relayManifest.version+' via Cloud? Relay readings briefly pause during reboot.'))return;
 if(realAccountMode){const button=$('relayCloudInstall');button.disabled=true;try{await demoCloud.queueRelayUpdate(healthRelayId,relayManifest.version);await refreshRemoteCloud();renderRelayHealth();}finally{renderRelayHealth();}return;}
 demoCloud.queueRelayUpdate(healthRelayId,relayManifest.version);deliverDemoRelay();drawDemo();renderRelayHealth();
});
$('relayLocalInstall').onclick=()=>run(()=>{
 if(!relayManifest||!demoCloud.owned(healthRelayId)||!localRelayAvailable())throw Error('Connect to the relay local Wi-Fi and check for updates first.');
 if(!confirm('Install relay firmware '+relayManifest.version+' via Local Wi-Fi?'))return;
 demo.relay.startUpdate({version:relayManifest.version},demo.now);deliverDemoRelay();drawDemo();renderRelayHealth();
});
const relayStatusMeaning=code=>({WAIT_WINDOW:'Waiting for sensor Bluetooth announcement',CONNECTING:'Connecting',CONNECTED:'Sensor connected',AUTHORIZING:'Authorizing',READY:'Authorized',READ:'Reading settings',WRITE:'Writing settings',MEASURE:'Requesting a fresh measurement',CURVE:'Reading curve',DOWNLOAD:'Downloading firmware',UPLOAD:'Uploading firmware',VERIFY:'Verifying firmware',COMPLETE:'Completed',CANCELLED:'Cancelled',BLE_TIMEOUT:'Sensor connection timed out',BLE_DISCONNECTED:'Sensor disconnected',SERVICE_MISSING:'Missing sensor service',AUTH_FAILED:'Sensor authorization failed',READ_FAILED:'Sensor response invalid',WRITE_FAILED:'Sensor write failed',MEASURE_TIMEOUT:'No fresh measurement',SMP_FAILED:'Firmware protocol failed',DOWNLOAD_FAILED:'Download or checksum failed',DOWNLOAD_MANIFEST:'Invalid firmware manifest',DOWNLOAD_HTTP:'HTTPS download could not start or server rejected it',DOWNLOAD_LENGTH:'Firmware length mismatch',DOWNLOAD_ENCODING:'Unsupported firmware encoding',DOWNLOAD_STORAGE:'Relay firmware storage failed',DOWNLOAD_PARTITION:'Relay sensor firmware cache partition unavailable or too small',DOWNLOAD_ERASE:'Relay sensor firmware cache erase failed',DOWNLOAD_WRITE:'Relay sensor firmware cache write failed',DOWNLOAD_READ:'Relay sensor firmware cache read failed',DOWNLOAD_READBACK:'Relay sensor firmware cache readback checksum mismatch',DOWNLOAD_DIGEST:'Firmware SHA-256 mismatch',DOWNLOAD_TIMEOUT:'Firmware download timed out',DOWNLOAD_TRANSFER:'Firmware data transfer failed',CLOUD_FAILED:'Cloud communication failed',INVALID_REQUEST:'Unsupported operation',BUSY:'Relay busy',RESTARTING:'Restarting',HEALTH:'Health refreshed',BOOT:'Powered on',SCAN_EMPTY:'No nearby sensors detected',SCAN_FOUND:'Nearby sensors detected',SCAN_FAILED:'Scan report failed',INTERNAL:'Operation failed'})[code]??code;
async function refreshLiveRelayHealth(id,report=()=>{}){
 const before=relayHealthSnapshot(id).health?.observedAt??0;
 await refreshAfterPending(()=>remoteRefresh,refreshRemoteCloud);
 const state=await demoCloud.sensorExchangeState(id);
 if(state.job?.state==='pending')throw Error('Relay operation in progress. Showing latest Cloud report; try again after it completes.');
 const commands=relayCommands({cloud:demoCloud,relayId:id,mac:id,report});
 report('Requesting a live relay health report…');
 await commands.command('relay-health');
 report('Waiting for the relay to publish its health report…');
 for(let i=0;i<12;i++){
  await new Promise(r=>setTimeout(r,2000));await refreshAfterPending(()=>remoteRefresh,refreshRemoteCloud);
  const health=relayHealthSnapshot(id).health;
  if(health?.observedAt>before)return health;
 }
 throw Error('Relay responded, but a fresh health report has not arrived. The displayed firmware is the last Cloud-reported version.');
}
async function localRelayHealthCommand(restart=false,repair=false,legacy=false){
 if(relaySetupBusy||!canViewRelayHealth(healthRelayId))return;
 if(captureTransportBusy()&&(restart||repair||legacy||!relayMode())){$('relayLocalDiagnosticResult').textContent='An operation is in progress. Try again shortly.';return;}
 if(repair&&!demoCloud?.owned(healthRelayId)){ $('relayLocalDiagnosticResult').textContent='Sign in as the relay owner to repair the Cloud connection.';return;}
 const id=healthRelayId,out=$('relayLocalDiagnosticResult'),controls=[...$('relayHealthDialog').querySelectorAll('button,input')];
 relaySetupBusy=true;const states=controls.map(c=>c.disabled);for(const c of controls)c.disabled=true;
 try{
  if(relayMode()){
   if(cloudView?.relays.find(r=>r.relayId===id)?.releasePending){out.textContent='Factory reset pending. If already reset, close Health and select Reconnect Relay.';return;}
   if(!demoCloud?.signedIn||!demoCloud.owned(id)){if(restart||repair||legacy)throw Error('Sign in as the relay owner.');await refreshRemoteCloud();out.textContent='Showing latest Cloud report. Sign in as the relay owner to request live health.';return;}
   if(!restart&&!repair&&!legacy&&captureTransportBusy()){await refreshRemoteCloud();out.textContent='Showing latest Cloud report while sensor operation is in progress.';return;}
   if(repair){out.textContent='The relay reconnects automatically. If it is offline, check power and Wi-Fi. Use local setup or USB recovery if necessary; no phone Bluetooth is used.';return;}
   if(restart){const commands=relayCommands({cloud:demoCloud,relayId:id,mac:id,report:m=>out.textContent=m});await commands.command('relay-restart');out.textContent='Restart acknowledged. Wait for relay to reconnect.';}
   else{await refreshLiveRelayHealth(id,m=>out.textContent=m);out.textContent='Fresh health report received.';}
   renderRelayHealth();return;
  }
  let code;
  if(demoMode){
   if(!demo.phoneInRange||remoteViewer||demo.relay.restarting){if(!restart&&!legacy&&!repair){if(remoteViewer)await refreshRemoteCloud();else{await deliverDemoRelay();drawDemo();}out.textContent='Showing latest Cloud report.';return;}throw Error('Connect to the relay nearby over Bluetooth first.');}
   if(legacy){
    if(!cloudOwnedRelayCode(id)&&!$('relayHealthCode').value.trim())$('relayHealthAuth').open=true;
    code=$('relayHealthCode').value.trim().toUpperCase().replaceAll('-','');
    const expected=liveDemo?await demoCloud.readOwnershipCode(id):DEMO_CLAIM_CODE;
    if(code!==String(expected).trim().toUpperCase().replaceAll('-',''))throw Error('Invalid relay ownership code.');
   }
   const d=demo.relay.health(demo.now,demo.relayOnline,demo.queue.size);
   localRelayDiagnostic=d;
   out.textContent='Firmware '+d.firmwareVersion+' · Wi-Fi '+(d.wifiConnected?'Connected ('+d.wifiRssi+' dBm)':'Disconnected')+' · Uptime '+Math.floor(d.uptimeSeconds/60)+' min · Queue '+d.queuedReadings+' (Simulated)';
   return;
  }
  if(restart||repair||legacy){
   if(!cloudOwnedRelayCode(id)&&!$('relayHealthCode').value.trim())await loadOwnerRelayCode(id);
   if(!cloudOwnedRelayCode(id)&&!$('relayHealthCode').value.trim())$('relayHealthAuth').open=true;
   code=relayOperationCode(id,$('relayHealthCode'));
  }
  out.textContent='Connecting locally to the relay over Bluetooth…';
  if(restart){await realBle.relayRestart(id,nearbyRelays.get(id)?.transportId,code);out.textContent='Restart acknowledged. Wait for the relay to reconnect.';}
  else if(repair){
   const d=localRelayDiagnostic;
   if(d?.wifiConnected===false)throw Error('Relay Wi-Fi is disconnected. Change Wi-Fi in Relay Setup first.');
   if(d?.cloudConfigured===true&&!confirm('Replace the relay Cloud credential? The existing credential will be revoked.'))return;
   out.textContent='Repairing Cloud connection. Keep the relay powered…';
   const owner=demoCloud.active;
   try{
    await realBle.relayCloudInstall(id,nearbyRelays.get(id)?.transportId,code,deployment.cloudUrl,async()=>{
     if(demoCloud.active!==owner||!demoCloud.owned(id))throw Error('Cloud account changed. Reopen Relay Health.');
     return demoCloud.physicalCredential(id,code);
    });
   }finally{demoCloud.forgetPhysicalCredential(id);}
   const local=relays.find(r=>r.id===id);if(local){local.cloudCredentialReady=true;save('relays',relays);}
   if(d)localRelayDiagnostic={...d,cloudConfigured:true};
   out.textContent='Cloud credential installed. Waiting for the first Cloud health report. Tap Refresh in a moment.';
   if(remoteViewer)await refreshRemoteCloud();
  }else{
   const d=legacy?await realBle.relayDiagnostics(id,nearbyRelays.get(id)?.transportId,code):await realBle.relayPublicDiagnostics(id,nearbyRelays.get(id)?.transportId);
   localRelayDiagnostic=d;
   out.textContent='Firmware '+d.firmwareVersion+' · Wi-Fi '+(d.wifiConnected?'Connected ('+d.wifiRssi+' dBm)':'Disconnected')+' · Uptime '+Math.floor(d.uptimeSeconds/60)+' min · Cloud credential '+(d.cloudConfigured?'Saved':'Missing')+' · Queue '+d.queuedReadings+' · HTTP '+d.lastHttpStatus+' · Free memory '+Math.round(d.freeHeap/1024)+' KB · Dropped '+d.droppedReadings;
  }
 }catch(error){out.textContent=error.message;}finally{relaySetupBusy=false;controls.forEach((c,i)=>c.disabled=states[i]);renderRelayHealth();autoAttempted=false;autoMonitor();updateScanButton();}
}
$('relayReadLocalDiagnostics').onclick=()=>localRelayHealthCommand();
$('relayReadLegacyDiagnostics').onclick=()=>localRelayHealthCommand(false,false,true);
$('relayRepairCloud').onclick=()=>localRelayHealthCommand(false,true);
$('relayRestart').onclick=()=>run(()=>{
 if(!demoMode){if(confirm('Restart the relay?'))return localRelayHealthCommand(true);return;}
 if(!demoCloud.owned(healthRelayId)||!relayLocalHealthAvailable())throw Error('Connect locally to the relay first.');
 if(!confirm('Restart the relay?'))return;demo.relay.restart(demo.now);deliverDemoRelay();drawDemo();renderRelayHealth();
});
function accountTankDefinitions(){
 return tanks.filter(t=>tankMacs[t.id]).map(t=>({id:t.id,name:t.name,color:tankColorKey(t),fullMm:t.fullMm,emptyMm:t.emptyMm,sensorMac:tankMacs[t.id],...(validRadarMinutes(t.radarMinutes)?{radarMinutes:t.radarMinutes}:{}),alert:{...t.alert}}));
}
// Provision owns the selected sensor MACs. Merge missing definitions without
// replacing existing cloud settings, then explicitly save the relay assignment.
async function commitLiveRelaySetup(id,name,tankIds,network){
 const selected=new Set(tankIds.map(id=>tankMacs[id]).filter(Boolean).map(mac=>mac.toUpperCase()));
 const local=accountTankDefinitions();
 const remote=await demoCloud.readAccountConfiguration();
 const merged=[...(remote.tanks??[])];
 for(const def of local){
  if(!merged.some(t=>t.sensorMac.toUpperCase()===def.sensorMac.toUpperCase())){
   merged.push(merged.some(t=>t.id===def.id)?{...def,id:crypto.randomUUID()}:def);
  }
 }
 let revision=remote.revision;
 if(JSON.stringify(merged)!==JSON.stringify(remote.tanks)){
  const saved=await demoCloud.saveAccountConfiguration(merged,revision);revision=saved.revision;
 }
 const chosen=merged.filter(t=>selected.has(t.sensorMac.toUpperCase()));
 if(chosen.length!==selected.size)throw Error('A selected tank could not be matched. Review the tank assignments and save again.');
 await demoCloud.refreshRelays();
 const prior=demoCloud.relayState(id);
 if(!prior)throw Error('Relay registered, but its Cloud configuration is not yet available. Retry Setup.');
 await demoCloud.saveRelaySettings(id,chosen,name,prior.tankIds,prior.name);
 await demoCloud.refreshRelays();
 const confirmed=demoCloud.relayState(id);
 const ids=chosen.map(t=>t.id);
 if(!confirmed||JSON.stringify([...confirmed.tankIds].sort())!==JSON.stringify([...ids].sort()))throw Error('Relay registered, but tank assignments could not be confirmed. Retry Setup.');
 restoreAccountTanks(merged);
 accountConfigurationOwner=demoCloud.active;accountConfigSync={id:demoCloud.active,revision,signature:JSON.stringify(accountTankDefinitions()),blocked:false};
 liveAssignmentBaseline.set(id,JSON.stringify([name,[...ids].sort()]));
 saveDemoRelay(id,name,ids,network);
}
function restoreAccountTanks(definitions){
 const prior=tankMacs,priorTanks=new Map(tanks.map(t=>[t.id,t]));
 tanks=definitions.map(({sensorMac,...t})=>t);
 tankMacs=Object.fromEntries(definitions.map(t=>[t.id,t.sensorMac]));
 aliases=Object.fromEntries(definitions.flatMap(t=>{const sensor=DEMO_SENSORS.find(s=>s.mac===t.sensorMac);return sensor?[[t.id,sensor.id]]:[];}));
 for(const [id,value] of Object.entries(prior))if(tankMacs[id]!==value){delete readings[id];delete states[id];history.delete(id);}
 for(const t of tanks){const old=priorTanks.get(t.id);if(old&&(old.fullMm!==t.fullMm||old.emptyMm!==t.emptyMm||JSON.stringify(old.alert)!==JSON.stringify(t.alert)))states[t.id]=resetAlertState(states[t.id]);}
 relays=restoreAssignments(relays,prior,definitions);save('relays',relays);persist();
}
function syncDemoAccount(){
 if(!demoCloud.signedIn||!demoCloud.online)return;
 const local=accountTankDefinitions(),signature=JSON.stringify(local);
 try{
  if(accountConfigSync?.id!==demoCloud.active){
   const remote=demoCloud.readAccountConfiguration();
   accountConfigSync={id:demoCloud.active,revision:remote.revision,signature:null,blocked:false};
   if(remote.tanks===null&&local.length&&accountConfigurationOwner&&accountConfigurationOwner!==demoCloud.active&&!confirm('This phone has tank settings linked to another account. Back up these settings to the newly signed-in account? Cancel keeps local settings and pauses sync.')){
    accountConfigSync.blocked=true;return;
   }
   if(remote.tanks!==null&&JSON.stringify(remote.tanks)!==signature){
    if(local.length&&!confirm('This account has different saved tank settings. Restore the cloud configuration on this phone? Cancel keeps local settings and pauses account configuration sync.')){
     accountConfigSync.blocked=true;return;
    }
    restoreAccountTanks(remote.tanks);accountConfigSync.signature=JSON.stringify(accountTankDefinitions());accountConfigurationOwner=demoCloud.active;return;
   }
  }
  if(accountConfigSync.blocked||accountConfigSync.signature===signature)return;
  const saved=demoCloud.saveAccountConfiguration(local,accountConfigSync.revision);
  accountConfigSync.revision=saved.revision;accountConfigSync.signature=signature;accountConfigurationOwner=demoCloud.active;
 }catch(e){if(e.status===409){accountConfigSync.blocked=true;status(e.message);}else if(e.status!==503)status(e.message);}
}
async function syncLiveDemoAccount(){
 if(!demoCloud.signedIn||!demoCloud.online)return;
 const local=accountTankDefinitions(),signature=JSON.stringify(local);
 try{
  if(accountConfigSync?.id!==demoCloud.active){
   const remote=await demoCloud.readAccountConfiguration();
   accountConfigSync={id:demoCloud.active,revision:remote.revision,signature:null,blocked:false};
   if(remote.tanks===null&&local.length&&accountConfigurationOwner&&accountConfigurationOwner!==demoCloud.active&&!confirm('This phone has tank settings linked to another account. Back up these settings to the newly signed-in account? Cancel keeps local settings and pauses sync.')){
    accountConfigSync.blocked=true;return;
   }
   if(remote.tanks!==null&&JSON.stringify(remote.tanks)!==signature){
    if(local.length&&!confirm('This account has different saved tank settings. Restore the cloud configuration on this phone? Cancel keeps local settings and pauses account configuration sync.')){
     accountConfigSync.blocked=true;return;
    }
    restoreAccountTanks(remote.tanks);accountConfigSync.signature=JSON.stringify(accountTankDefinitions());accountConfigurationOwner=demoCloud.active;return;
   }
  }
  if(accountConfigSync.blocked)return;
  if(accountConfigSync.signature===signature){
   const remote=await demoCloud.readAccountConfiguration();
   // A dialog may have a local edit in progress; never change its base silently.
   if(remote.revision!==accountConfigSync.revision){
    if($('editor').open||$('alertsDialog').open)return;
    if(JSON.stringify(accountTankDefinitions())!==signature)return;
    restoreAccountTanks(remote.tanks??[]);accountConfigSync.revision=remote.revision;accountConfigSync.signature=JSON.stringify(accountTankDefinitions());
   }
   return;
  }
  const saved=await demoCloud.saveAccountConfiguration(local,accountConfigSync.revision);
  accountConfigSync.revision=saved.revision;accountConfigSync.signature=signature;accountConfigurationOwner=demoCloud.active;
 }catch(e){if(e.status===409&&accountConfigSync)accountConfigSync.blocked=true;throw e;}
}
function cloudEditSnapshot(id){if(!demoCloud?.signedIn)throw Error('Connect to Cloud to change Cloud tank settings. Monitoring continues without signing in.');return {owner:demoCloud.active,revision:cloudView.revision,tanks:structuredClone(cloudView.tanks),id};}
async function saveCloudTankEdit(edit,replacement){
 if(remoteWriteBusy||cloudAccountBusy)throw Error('Wait for the current Cloud operation.');
 if(edit.owner!==demoCloud.active)throw Error('Cloud account changed. Reopen the settings.');
 if(remoteRefresh)await remoteRefresh;
 if(cloudView?.revision!==edit.revision)throw Error('Tank settings changed on another phone. Close and reopen to review the latest settings.');
 remoteWriteBusy=true;
 try{
  const next=replacement?edit.tanks.map(t=>t.id===edit.id?replacement:t):edit.tanks.filter(t=>t.id!==edit.id);
  await demoCloud.saveAccountConfiguration(next,edit.revision);
  await refreshRemoteCloud();status('Tank settings saved to Cloud.');
 }finally{remoteWriteBusy=false;}
}
function openCloudRelay(r){
 if(cloudAccountBusy||relaySetupBusy||remoteWriteBusy)throw Error('Wait for the current Cloud operation to finish.');
 if(!demoCloud?.owned(r.relayId))throw Error('Sign in to the relay account.');
 if(cloudView?.revision==null)throw Error('The relay is registered, but tank configuration has not loaded yet. Try Setup again after Cloud sync. You can still view Health.');
 remoteRelayEdit={owner:demoCloud.active,prior:structuredClone(r),tanks:structuredClone(cloudView.tanks)};
 editingRelay=r.relayId;dialogStatus();clearRelayErrors();const f=$('relayForm').elements;
 $('relayTitle').textContent='Relay Setup';$('relayIdentity').textContent=relayName(r.relayId);f.name.value=r.name??'My Relay';
 $('relayLiveHelp').hidden=false;$('relayLiveHelp').textContent='Manage the cloud relay name and assigned tanks. Changing Wi-Fi or installing firmware requires a working local relay connection.';
 for(const id of ['relayDemoWifi','relayCloud','relayNotifications','provisionRelay'])$(id).hidden=true;
 $('removeRelay').hidden=false;
 $('saveRelay').hidden=false;$('saveRelay').textContent='Save';$('saveRelay').disabled=false;$('relayTankChoices').replaceChildren();
 $('relayTankField').hidden=false;$('relayLiveWifi').hidden=true;$('relayLiveSsid').value='';$('relayWifiPassword').value='';$('relayLocalCode').value='';resetRelayWifiChoices();$('relayCurrentSsid').value='';$('relayWifiStatus').textContent='';
 for(const t of cloudView.tanks){const label=el('label'),input=el('input');input.type='checkbox';input.value=t.id;input.checked=r.tankIds.includes(t.id);label.append(input,document.createTextNode(' '+t.name));$('relayTankChoices').append(label);}
 $('relayDialog').showModal();
}
function cloudSensorHandle(t){
 if(demoMode)return DEMO_SENSORS.find(s=>s.mac===t.sensorMac)?.id??'';
 if(relayMode())return relayHandle(t.sensorMac);
 return [...devices.keys()].find(id=>knownMac(id,sensorNames)===t.sensorMac)??'';
}
function selectedEditorTank(){
 const id=$('tankForm').elements.id.value;
 const tank=(remoteTankEdit?.tanks??tanks).find(t=>t.id===id)??cloudView?.tanks?.find(t=>t.id===id);
 if(!tank)throw Error('Save the tank before accessing sensor diagnostics or firmware.');
 const mac=tank.sensorMac||tankMacs[id]||knownMac(editingSensor,sensorNames);
 if(!mac)throw Error('This tank has no known sensor MAC. Discover its sensor first.');
 return {...tank,sensorMac:mac};
}
async function openEditorDiagnostics(){
 const t=selectedEditorTank();
 if(!relayMode())requireCaptureTransportIdle();
 let id=relayMode()?relayHandle(t.sensorMac):demoMode?cloudSensorHandle(t):editingSensor;
 if(!relayMode()&&!demoMode&&!ble.native){
  const d=await ble.pairDiagnostics();
  if(sensorMac(d.name)!==t.sensorMac)throw Error('Select the sensor with MAC '+t.sensorMac+'. No settings were changed.');
  onDevice({...d,paired:true,reading:null});id=d.id;
 }
 if(!id)throw Error('Discover the assigned sensor first.');
 $('editor').close();openDiagnostics(id,t);
}
async function resumeVirtualRelay(id){
 await demoCloud.ensureDemoCredential(id);
 remoteViewer=false;cloudView=null;rememberInstaller(id);
 if(demo.relayId!==id){demo.relayId=id;relays=[];demo.queue.clear();demo.delivered.clear();nearbyRelays.clear();demo.emit();if($('relayDialog').open)$('relayDialog').close();}
 const remote=await demoCloud.readAccountConfiguration();
 readings={};states={};history.clear();restoreAccountTanks(remote.tanks??[]);
 accountConfigSync={id:demoCloud.active,revision:remote.revision,signature:JSON.stringify(accountTankDefinitions()),blocked:false};accountConfigurationOwner=demoCloud.active;
 await demoCloud.refreshRelays();
 const r=demoCloud.relayState(id);
 if(!r)throw Error('The selected relay is no longer registered. Refresh and choose again.');
 const name=r.name??'My Relay';liveAssignmentBaseline.set(id,JSON.stringify([name,[...r.tankIds].sort()]));saveDemoRelay(id,name,r.tankIds,DEMO_NETWORK);
 if(!r.tankIds.length)status('Virtual relay resumed, but no tanks are assigned. Assign tanks in My Relays → Setup to enable cloud alerts.');
}
$('resumeVirtualRelay').onclick=()=>run(async()=>{
 if(!liveDemo||!remoteViewer||!demoCloud?.signedIn||cloudAccountBusy)return;
 const ids=existingVirtualRelayIds(),id=$('resumeRelayChoice').value;
 if(!ids.includes(id))throw Error('Choose an existing virtual relay.');
 if(!confirm('Resume '+relayName(id)+' on this demo installation? This stops uploads from any other simulation using this relay. No ownership code is required.'))return;
 cloudAccountBusy=true;
 try{if(remoteRefresh)await remoteRefresh;await resumeVirtualRelay(id);}
 finally{cloudAccountBusy=false;drawDemo();void deliverDemoRelay();}
});
// Refresh the authoritative relay inventory independently from configuration,
// readings, monitoring-token authorization and push history. Zero tanks is a
// valid account, and a registered relay must be visible even if those APIs fail.
async function refreshCloudRelayRegistry(owner=demoCloud?.active){
 if(!owner||!demoCloud?.signedIn||owner!==demoCloud.active)return null;
 const knownIds=new Set(demoCloud.account?.relayIds??[]);
 if(cloudView?.owner===owner)for(const r of cloudView.relays??[])knownIds.add(r.relayId);
 const registry=await demoCloud.refreshRelays();
 if(!Array.isArray(registry)||owner!==demoCloud.active||!demoCloud.signedIn)return null;
 const previous=cloudView?.owner===owner?cloudView:{owner,revision:null,tanks:[],readings:{},states:{}};
 cloudView={...previous,owner,relaySource:'account',relays:registry};
 rememberLocalWifi(owner,registry);
 // A confirmed Cloud release must not leave a ghost local card on this or another phone.
 if(realAccountMode){
  const ids=new Set(registry.map(r=>r.relayId));
  const kept=relays.filter(r=>ids.has(r.id)||!(r.cloudOwner===owner||knownIds.has(r.id)));
  let changed=kept.length!==relays.length;
  for(const r of kept)if(ids.has(r.id)&&r.cloudOwner!==owner){r.cloudOwner=owner;changed=true;}
  if(changed){relays=kept;save('relays',relays);}
 }
 if(realAccountMode){persistRelayPresence(registry.length>0);if(relayMode())void realBle.stop();void syncNativeMonitor();}
 reconcileLegacyRelayReleases(owner,registry);
 renderRelays();
 return registry;
}
$('refreshRelayRegistry').onclick=()=>run(async()=>{
 const owner=demoCloud?.active;if(!owner)throw Error('Connect to your Cloud account first.');
 const b=$('refreshRelayRegistry');if(b.disabled)return;b.disabled=true;
 try{const registry=await refreshCloudRelayRegistry(owner);if(owner===demoCloud.active){$('myRelaysPanel').open=true;if(registry)status('Relay list refreshed.');}}
 finally{b.disabled=false;}
});
const fallbackKey='troutsense.local-wifi-relays.v1',fallbackAttemptKey='troutsense.local-wifi-attempted';
 let cloudFailures=0;
 function rememberLocalWifi(owner,registry){
  if(!owner||!Array.isArray(registry))return;
  const candidates=registry.filter(r=>!r.releasePending&&r.health?.localWifiReady===true&&validFirmwareVersion(r.health?.firmwareVersion)&&!newer('0.1.37',r.health.firmwareVersion)&&relayLanUrl(r.relayId)).map(r=>({relayId:r.relayId,lanReady:true}));
  try{localStorage.setItem(fallbackKey,JSON.stringify({owner,candidates}));}catch{}
 }
 function localWifiFallback(accountEstablished,{explicitFailure=false}={}){
  if(demoMode||document.hidden||document.querySelector('dialog[open]')||bluetoothBusy())return false;
  let cache=null;try{cache=JSON.parse(localStorage.getItem(fallbackKey)||'null');}catch{}
  const owner=demoCloud?.active??cloudView?.owner;
  // Never reuse another signed-in account's relay list.
  const known=accountEstablished&&cache&&(!owner||cache.owner===owner)?cache.candidates:[];
  const target=localWifiCandidate(relays,known??[]);
  if(readingRoute({accountEstablished,cloudReachable:accountEstablished&&!explicitFailure,relayRegistered:!!target,ios:phoneIsIOS()})!=='relay-wifi')return false;
  const url=relayLanUrl(target?.id??target?.relayId);if(!url)return false;
  try{if(sessionStorage.getItem(fallbackAttemptKey)===url)return false;sessionStorage.setItem(fallbackAttemptKey,url);}catch{return false;}
  status('Opening readings directly from the relay over Wi-Fi…');window.location.assign(url);return true;
 }
 function cloudReadingSuccess(){cloudFailures=0;try{sessionStorage.removeItem(fallbackAttemptKey);}catch{}}
 function cloudReadingFailure(error){
  if(error?.status&&error.status<500)return false; // invalid/revoked credentials are not a connectivity outage
  if(++cloudFailures<2)return false;
  return localWifiFallback(true,{explicitFailure:true});
 }
 async function refreshMonitoringOnly(allowSignedIn=false){
 try{
  const snap=await cloudMonitor.snapshot();if(!snap||(demoCloud?.signedIn&&(!allowSignedIn||snap.accountId!==demoCloud.active)))return;
  const keepAccountRelays=demoCloud?.signedIn&&cloudView?.owner===snap.accountId&&cloudView?.relaySource==='account';
  const registry=keepAccountRelays?cloudView.relays:snap.relays;
  cloudView={owner:snap.accountId,relaySource:keepAccountRelays?'account':'monitor',revision:snap.configuration.revision,tanks:snap.configuration.tanks,readings:Object.fromEntries(Object.entries(snap.readings).map(([id,r])=>[id,{...r,source:cloudReadingSource(r)}])),states:snap.alertStates??{},relays:registry};
  if(registry.length&&realAccountMode)persistRelayPresence(true);
  rememberLocalWifi(snap.accountId,registry);cloudReadingSuccess();
  if(relayMode())void realBle.stop();void syncNativeMonitor();void flushPhoneReadings();renderTanks();renderRelays();if(healthRelayId)renderRelayHealth();return true;
 }catch(error){
  if(error.status===401){if(!demoCloud?.signedIn||cloudView?.owner!==demoCloud.active){const prior=cloudView?.tanks??[];for(const t of prior)if(!aliases[t.id])dropCloudOnlyTanks(tankCloudOwners[t.id]);cloudView=null;renderTanks();renderRelays();}status('Cloud monitoring access revoked. Connect to Cloud to authorize this phone again.');}
  else if(!cloudReadingFailure(error))status('Cloud readings could not be refreshed: '+error.message);
 }
}
async function refreshRemoteCloud(){
 if(accountDeletionBusy||!remoteViewer||!demoCloud?.online)return;
 if(!demoCloud.signedIn&&!realAccountMode)return;
 if(remoteRefresh)return remoteRefresh;
 const owner=demoCloud.active;
 remoteRefresh=(async()=>{
  if(realAccountMode&&!demoCloud.signedIn)return refreshMonitoringOnly();
  try{
   // Publish relay cards before doing any unrelated work. A failed tank or
   // monitoring request must never hide an otherwise healthy registered relay.
   let registry=null,relayError=null,syncError=null;
   try{registry=await refreshCloudRelayRegistry(owner);}catch(error){relayError=error;if(error.status===401)throw error;}
   if(owner!==demoCloud.active)return;
   if(registry){
    try{
     const pending=reconcileLegacyRelayReleases(owner,registry);
     for(const op of pending){
      if(owner!==demoCloud.active)return;
      const result=await demoCloud.releaseRelay(op.id,op.claimedAt);
      if(result.pending)continue;
      clearLegacyRelayRelease(owner,op.id);
     }
     if(pending.length)await refreshCloudRelayRegistry(owner);
    }catch(error){syncError=error;}
   }
   if(realAccountMode)try{await cloudMonitor.ensure(demoCloud,appInstallationId);}catch(error){status('Cloud monitoring authorization pending: '+error.message);}
   let config=await demoCloud.readAccountConfiguration();
   try{if(realAccountMode)config=await synchronizeRealTanks(config,owner);}catch(error){syncError=error;}
   const values=await demoCloud.pull();
   if(relayError)try{registry=await refreshCloudRelayRegistry(owner);relayError=null;}catch(error){relayError=error;}
   if(!remoteViewer||owner!==demoCloud.active)return;
   const prior=cloudView?.owner===owner?cloudView:null;
   cloudView={owner,relaySource:prior?.relaySource??'account',revision:config.revision,tanks:config.tanks??[],readings:Object.fromEntries(Object.entries(values).map(([id,r])=>[id,{...r,source:cloudReadingSource(r)}])),states:Object.fromEntries((config.tanks??[]).map(t=>[t.id,demoCloud.alertState(t.id)])),relays:prior?.relays??registry??[]};
   // A matching registered relay that has reported to Cloud already has a working credential.
   let relayChanged=false;for(const local of relays){const remote=cloudView.relays.find(r=>r.relayId===local.id);if(remote?.lastSeen&&!local.cloudCredentialReady){local.cloudRegistered=true;local.cloudCredentialReady=true;relayChanged=true;}}if(relayChanged)save('relays',relays);
   if(realAccountMode)void realBle.syncSensorOwnership((config.tanks??[]).map(t=>t.sensorMac)).catch(e=>console.debug('Sensor account authorization sync pending',e.message));
   cloudReadingSuccess();rememberLocalWifi(owner,cloudView.relays);void syncNativeMonitor();void flushPhoneReadings();void reportDeviceVersions(config.tanks??[]);void notifyRelayUpdates();renderTanks();renderRelays();if(healthRelayId)renderRelayHealth();if(demoMode)updateResumeRelayControls();
   if(syncError)status('Cloud readings updated. Local settings sync pending: '+syncError.message);
   else if(relayError)status('Cloud readings updated. Relay list refresh pending: '+relayError.message);
   try{await demoCloud.refreshEvents();if(healthRelayId)renderRelayHealth();}catch(error){console.debug('Cloud notification history unavailable',error.message);}return true;
  }catch(error){if(realAccountMode&&error.status===401&&error.code==='AUTH_REQUIRED'&&demoCloud.active===owner){demoCloud.signOut();accountConfigSync=null;transientRelayCode=null;clearCloudCredentials();if(cloudMonitor.available){await refreshMonitoringOnly();status('Cloud account session expired. Monitoring continues; sign in only to manage settings.');}else{dropCloudOnlyTanks(owner);cloudView=null;renderTanks();renderRelays();status('Cloud account session expired. Connect once to authorize independent monitoring.');}renderCloud();return;}if(realAccountMode&&cloudMonitor.available){if(await refreshMonitoringOnly(true))return true;}else if(cloudReadingFailure(error))return;status((realAccountMode&&(tankSyncQueues[owner]?.length||relayReleaseQueues[owner]?.length)?'Saved locally. Cloud sync pending: ':'Cloud account refresh issue: ')+error.message);}
 })().finally(()=>{remoteRefresh=null;});
 return remoteRefresh;
}
if(realCloud)setInterval(()=>{if(remoteViewer&&!cloudAccountBusy&&!relaySensorBusy)void refreshRemoteCloud();if(!relaySensorBusy){void flushPhoneReadings();void flushDiagnosticOutbox().catch(()=>{});}},15000);
window.addEventListener('online',()=>{void flushPhoneReadings();void flushDiagnosticOutbox().catch(()=>{});});
function resetEmailControls(message='Checking email confirmation…'){
 ++emailStatusRequest;
 const enabled=realCloud&&!!demoCloud?.signedIn&&$('cloudAlerts').elements.enableEmail.checked;
 $('alertEmailVerification').hidden=!enabled;
 $('sendAlertEmailCode').hidden=true;
 $('testCloudEmail').hidden=true;
 $('alertEmailCodeFields').hidden=true;
 $('alertEmailCode').value='';
 $('cloudEmailDeliveryStatus').textContent=enabled?message:'';
}
async function refreshEmailDeliveryStatus(){
 const request=++emailStatusRequest,account=demoCloud?.active;
 const form=$('cloudAlerts').elements;
 if(!realCloud||!demoCloud?.signedIn||!form.enableEmail.checked||alertDraft)return null;
 const email=form.email.value.trim();
 const current=()=>request===emailStatusRequest&&account===demoCloud?.active&&form.enableEmail.checked&&form.email.value.trim()===email&&!alertDraft;
 const target=$('cloudEmailDeliveryStatus');
 try{
  const result=await demoCloud.emailStatus();
  if(!current())return null;
  const confirmed=result.enabled&&result.verified&&!result.simulated;
  const canConfirm=result.enabled&&!confirmed&&!result.simulated&&result.ready;
  $('sendAlertEmailCode').hidden=!canConfirm;
  $('testCloudEmail').hidden=!confirmed||!result.ready;
  $('alertEmailCodeFields').hidden=!canConfirm;
  if(!canConfirm)$('alertEmailCode').value='';
  const last=result.lastDelivery;
  target.textContent=confirmed?'Email confirmed.':result.simulated?'Use a real email address for alert emails.':!result.enabled?'Save Alert Settings to enable email alerts.':result.pending?'Verification email requested. Enter the confirmation code sent to '+email+'.':'Email not confirmed. Enter your code or use Resend Verification Email.';
  if(!result.ready)target.textContent+=' Email delivery is not configured.';
  if(confirmed)target.textContent+=last?' Last tank email: '+last.state+' ('+new Date(last.eventAt).toLocaleString()+').':' No tank emails queued for this address.';
  return result;
 }catch(error){
  if(current()){
   $('sendAlertEmailCode').hidden=true;$('testCloudEmail').hidden=true;$('alertEmailCodeFields').hidden=true;
   target.textContent='Unable to check email confirmation: '+error.message+'. Refresh Cloud Settings to retry.';
  }
  return null;
 }
}
async function initiateAlertEmail(){
 const account=demoCloud?.active,form=$('cloudAlerts').elements,email=form.email.value.trim();
 const result=await refreshEmailDeliveryStatus();
 if(!result)return ' Check alert email verification before relying on email alerts.';
 if(result.verified)return '';
 if(result.simulated)return ' Use a real email address for alert emails.';
 if(!result.ready)return ' Email delivery is not configured.';
 if(!result.enabled)return ' Save Alert Settings to enable email alerts.';
 if(result.pending)return ' Enter the confirmation code from your verification email, or resend it below.';
 try{
  const response=await demoCloud.requestAlertEmail();
  if(account!==demoCloud?.active||form.email.value.trim()!==email||alertDraft)return '';
  await refreshEmailDeliveryStatus();
  if(response.status==='verified')return '';
  return response.status==='pending'?' Enter the confirmation code from your verification email, or resend it below.':' Verification email requested. Enter the confirmation code below.';
 }catch(error){
  if(account===demoCloud?.active&&form.email.value.trim()===email&&!alertDraft)await refreshEmailDeliveryStatus();
  return ' Alert email verification could not be sent: '+error.message+' Use Resend Verification Email to retry.';
 }
}
$('testCloudEmail').onclick=async()=>{
 if(!realCloud||!demoCloud?.signedIn||cloudSaveBusy||cloudAccountBusy)return;
 if(alertDraft||$('testCloudEmail').hidden)return;
 const button=$('testCloudEmail');button.disabled=true;cloudSaveBusy=true;
 try{await demoCloud.testAlertEmail();cloudSaveResult('Test email sent. Check your inbox and spam folder.');}
 catch(error){cloudSaveResult('Email test failed: '+error.message,true);}
 finally{button.disabled=false;cloudSaveBusy=false;void refreshEmailDeliveryStatus();}
};
async function confirmAlertEmail(withCode){
 if(!realCloud||!demoCloud?.signedIn||cloudSaveBusy||cloudAccountBusy)return;
 if(alertDraft||$('sendAlertEmailCode').hidden)return;
 const control=$('sendAlertEmailCode'),confirmButton=$('confirmAlertEmailCode');
 cloudSaveBusy=true;control.disabled=confirmButton.disabled=true;
 try{
  const result=await demoCloud.verifyAlertEmail(withCode?$('alertEmailCode').value.trim():undefined);
  $('alertEmailCode').value='';
  $('alertEmailCodeFields').hidden=result.status!=='sent';
  if(result.status==='verified')$('sendAlertEmailCode').hidden=true;
  cloudSaveResult(result.status==='sent'?'Verification email requested. Enter the confirmation code below.':'Alert email address confirmed. Future tank alerts will be emailed.');
  void refreshEmailDeliveryStatus();
 }catch(error){cloudSaveResult(error.message,true);}
 finally{cloudSaveBusy=false;control.disabled=confirmButton.disabled=false;}
}
$('sendAlertEmailCode').onclick=()=>confirmAlertEmail(false);
$('confirmAlertEmailCode').onclick=()=>confirmAlertEmail(true);

async function syncLiveAssignments(){
 await demoCloud.refreshRelays();
 for(const r of relays.filter(r=>r.provisioned&&demoCloud.owned(r.id))){
  const remote=demoCloud.relayState(r.id);if(!remote)continue;
  const key=JSON.stringify([r.name,[...r.tankIds].sort()]);
  const baseline=liveAssignmentBaseline.get(r.id);
  const remoteKey=JSON.stringify([remote.name??'My Relay',[...remote.tankIds].sort()]);
  if(baseline!==undefined&&remoteKey!==baseline&&remoteKey!==key){
   if(key!==baseline)status('Relay settings changed on another phone. The latest Cloud settings were restored; review and retry your change.');
   relays=relays.map(x=>x.id===r.id?{...x,name:remote.name??x.name,tankIds:remote.tankIds}:x);save('relays',relays);
   liveAssignmentBaseline.set(r.id,remoteKey);continue;
  }
  if(remoteKey!==key){
   const defs=accountTankDefinitions().filter(t=>r.tankIds.includes(t.id));
   await demoCloud.saveRelaySettings(r.id,defs,r.name,remote.tankIds,remote.name);
  }
  liveAssignmentBaseline.set(r.id,key);
 }
}
let liveDelivery=null;
function deliverLiveDemoRelay(){
 if(remoteViewer)return refreshRemoteCloud();
 if(cloudAccountBusy||relaySetupBusy)return liveDelivery;
 if(liveDelivery)return liveDelivery;
 liveDelivery=(async()=>{
  {
   try{
    if(demoCloud.online)await syncLiveDemoAccount();
    const configured=demoRelayConfigured();
    if(configured)demo.relay.tick(demo.now,demo.relayOnline);
    if(demoCloud.online&&!accountConfigSync?.blocked&&demoCloud.signedIn)await syncLiveAssignments();
    for(const item of demo.relayDeliveries(relays,tankMacs)){
     if(!demoCloud.registered(item.relayId))continue;
     try{await demoCloud.upload(item.relayId,item.tankId,tankMacs[item.tankId],item.reading,demo.now);demo.relay.lastUpload=Date.now();}
     catch(e){demo.delivered.delete(item.tankId);demo.queue.set(item.tankId,item);if(e.status!==503)status(e.message);}
    }
    if(configured&&demo.relayOnline&&demoCloud.registered(configured.id)&&demoCloud.online){
     await demoCloud.reportRelayHealth(configured.id,demo.relay.health(Date.now(),true,demo.queue.size),Date.now());demo.relay.lastCloudContact=Date.now();
    }
    if(demoCloud.signedIn&&demoCloud.online){
     await demoCloud.refreshRelays();await demoCloud.refreshEvents();
     const remote=await demoCloud.pull();
     for(const [id,r] of Object.entries(remote)){
      const t=tanks.find(x=>x.id===id);if(!t||!relays.some(x=>demoCloud.owned(x.id)&&x.tankIds.includes(id)))continue;
      const state=demoCloud.alertState(id);if(state)states[id]=state;
      acceptReading(t,r,cloudEnvironment+' Cloud · Virtual Relay');
     }
     persist();
    }
   }catch(e){status(e.message??String(e));}
   drawDemo();
  }
 })().finally(()=>{liveDelivery=null;});
 return liveDelivery;
}
function deliverDemoRelay(){
 if(accountDeletionBusy||!demoMode)return;
 if(liveDemo)return deliverLiveDemoRelay();
 syncDemoAccount();
 const configured=demoRelayConfigured();
 if(configured)demo.relay.tick(demo.now,demo.relayOnline);
 for(const relay of relays)if(relay.provisioned&&!accountConfigSync?.blocked)demoCloud.syncConfiguration(relay,tanks.filter(t=>relay.tankIds.includes(t.id)&&tankMacs[t.id]).map(t=>({...t,sensorMac:tankMacs[t.id]})));
 for(const item of demo.relayDeliveries(relays,tankMacs)){
  if(!demoCloud.registered(item.relayId))continue;
  try{demoCloud.upload(item.relayId,item.tankId,tankMacs[item.tankId],item.reading,demo.now);demo.relay.lastUpload=demo.now;}
  catch(e){demo.delivered.delete(item.tankId);demo.queue.set(item.tankId,item);if(e.status!==503)status(e.message);}
 }
 if(configured&&demo.relayOnline&&!demo.relay.restarting&&demoCloud.registered(configured.id)){
  try{
   const response=demoCloud.reportRelayHealth(configured.id,demo.relay.health(demo.now,true,demo.queue.size),demo.now);
   if(response){demo.relay.lastCloudContact=demo.now;const command=response.command;if(command&&!demo.relay.busy&&demo.relay.firmwareVersion!==command.version)demo.relay.startUpdate({version:command.version,jobId:command.id},demo.now);}
  }catch(e){if(e.status!==503)status(e.message);}
 }
 demoCloud.refreshRelays();
 pullDemoCloud();
}
function demoRelayConfigured(){return relays.find(r=>r.id===demo.relayId&&r.provisioned&&demoNetworkValid(r.network));}
function demoRelayTargets(){return tanks.filter(t=>DEMO_SENSORS.some(s=>s.mac===tankMacs[t.id]));}
function demoHasThreeTanks(){return DEMO_SENSORS.every(s=>tanks.some(t=>tankMacs[t.id]===s.mac));}
function drawDemo(){
 if(!demoMode)return;
 updateResumeRelayControls();
 $('demoClock').textContent=liveDemo?'Virtual levels change every 5 seconds · Cloud timestamps use real time':'Simulated time: +'+demo.step*DEMO_MINUTES_PER_STEP+' min · 5 seconds = 10 simulated minutes';
 $('demoPhoneRange').checked=demo.phoneInRange;
 const configured=demoRelayConfigured();
 if(!configured)demo.relayOnline=false;
 const covered=tanks.filter(t=>configured?.tankIds.includes(t.id)&&DEMO_SENSORS.some(s=>s.mac===tankMacs[t.id]));
 const uncovered=tanks.filter(t=>!covered.includes(t));
 $('demoRelayWiFi').disabled=!configured;$('demoRelayWiFi').textContent=configured&&demo.relayOnline?'Pause Wi-Fi':'Restart Wi-Fi';
 $('demoRelayStatus').classList.toggle('warn',!configured||!demo.relayOnline||demo.relay.restarting);
 syncDemoTimer();
 $('demoRelayStatus').textContent=configured?(demo.relayOnline?'Relay Wi-Fi Connected · Monitoring '+covered.length+' of '+tanks.length+' tanks':'Relay Wi-Fi Disconnected · '+demo.queue.size+' latest readings queued')+(uncovered.length?' · No relay coverage: '+uncovered.map(t=>t.name).join(', '):''):'Relay Wi-Fi Not Configured';
 if(configured&&!demoCloud.registered(configured.id))$('demoRelayStatus').textContent=(demo.relayOnline?'Relay Wi-Fi Connected':'Relay Wi-Fi Disconnected')+' · Cloud provisioning incomplete';
 $('demoCloudOutage').checked=!demoCloud.online;$('demoRelayFailure').value=demo.relay.failNext;
 $('demoApiStatus').textContent=(liveDemo?'Live Demo API · ':'Emulated API · ')+(demoCloud.online?'Available':'Simulated Outage');
 const log=$('demoApiLog');log.replaceChildren();
 for(const entry of demoCloud.activity.slice(0,15))log.append(el('div',entry.method+' '+entry.path+' → '+entry.status,'tank-meta'));
 if(!log.children.length)log.append(el('small','No API requests yet.','muted'));
 if(configured&&demo.relay.restarting)$('demoRelayStatus').textContent='Relay Restarting · Readings Temporarily Paused';
 else if(configured&&demo.relayOnline&&!demoCloud.online)$('demoRelayStatus').textContent='Relay Wi-Fi Connected · Cloud API Unavailable · '+demo.queue.size+' latest readings queued';
 const root=$('demoEvents');root.replaceChildren();
 if(!demo.events.length&&!demoCloud.visibleEvents().length)root.append(el('p','No simulated alerts yet.'));
 for(const e of demoCloud.visibleEvents()){
  const details=channel=>{
   const jobs=e.delivery?.filter(d=>d.channel===channel);
   if(!jobs)return 'unknown (refresh cloud app)';
   if(!jobs.length)return 'not queued';
   return jobs.map(d=>d.state+(d.sentAt?' '+new Date(d.sentAt).toLocaleTimeString():'')).join(', ');
  };
  root.append(el('div',liveDemo?new Date(e.time).toLocaleTimeString()+' · '+cloudEnvironment.toUpperCase()+' ALERT EVENT · '+e.text+' · Email: '+details('email')+' · Push: '+details('push'):'+'+Math.round((e.time-demo.start)/60000)+' min · CLOUD DELIVERY · '+e.text+' · '+[e.email?'Email':'',e.push?'Notification':''].filter(Boolean).join(' + ')+' (Simulated)','demo-event demo-alert'));
 }
 for(const e of demo.events){const item=el('div','+'+e.minute+' min · '+(e.kind==='initial'?'ALERT':e.kind==='repeat'?'REPEAT':'CLEARED')+' · '+e.text+' · Phone/local: '+e.source,'demo-event '+(e.kind==='cleared'?'cleared':'demo-alert'));root.append(item);}
 renderScanStatus();
 $('demoSamples').disabled=tanks.length>0;
 $('demoSampleRelay').disabled=!demoHasThreeTanks()||!!(configured&&demoCloud.owned(configured.id))||existingVirtualRelayIds().length>0;
 renderTanks();renderRelays();if(healthRelayId)renderRelayHealth();
}
function stepDemo(manual=false){if(!demoMode||demoHiddenAt!==null||document.hidden)return;demo.advance({manual});deliverDemoRelay();drawDemo();}
function playDemo(){if(!demoTimer)demoTimer=setInterval(()=>stepDemo(false),DEMO_INTERVAL);}
function pauseDemo(){if(demoTimer)clearInterval(demoTimer);demoTimer=null;}
function syncDemoTimer(){if(!demoMode)return;if(demoHiddenAt!==null||document.hidden)pauseDemo();else if(!demo.phonePaused||demo.relayOnline)playDemo();else pauseDemo();}
function backgroundDemo(){
 if(!demoMode||demoHiddenAt!==null)return;
 demoHiddenAt=Date.now();pauseDemo();
 if(ble.isScanning()||wantsMonitoring())demoBrowserInterrupted=true;
 void demo.stop();
 // Nearby advertisements and browser-assigned connections are no longer current.
 devices.clear();nearbyRelays.clear();rawSeen.clear();qualifiedSeen.clear();lastTelemetryAt=0;
}
function resumeDemo(){
 if(!demoMode||demoHiddenAt===null)return;
 const elapsedSteps=Math.max(0,Math.floor((Date.now()-demoHiddenAt)/DEMO_INTERVAL));
 demoHiddenAt=null;
 if(liveDemo){demo.advance({emit:false});deliverDemoRelay();drawDemo();return;}
 // Simulated cloud service keeps receiving measurements while the page is frozen.
 // Replay recent readings/alert events, while bounding catch-up time for long absences.
 const replay=demo.relayOnline?Math.min(elapsedSteps,120):0,skip=elapsedSteps-replay;
 demoCatchingUp=true;
 try{
  if(skip)demo.advance({steps:skip,emit:false});
  for(let i=0;i<replay;i++){demo.advance({emit:false});deliverDemoRelay();}
  if(skip&&!replay)deliverDemoRelay();
 }finally{demoCatchingUp=false;}
 renderDevices();drawDemo();
}
function navigateMode(sim){const url=new URL(location.href);rememberDemoApiMode(null);if(sim){url.searchParams.set('demo','1');url.searchParams.set('demoApi','mock');url.searchParams.set('appBuild',__TANK_APP_VERSION__);}else {url.searchParams.delete('demo');url.searchParams.delete('demoApi');url.searchParams.delete('appBuild');}location.assign(url.href);}
$('demoApiMode').checked=liveDemo;
$('demoApiHelp').textContent=liveDemo?'Real '+deployment.environment+' API · Virtual hardware and Wi-Fi remain simulated. Real push and verified email alerts are available.':'Emulated API · Virtual hardware and Wi-Fi. No cloud network requests or database writes.';
if(liveDemo){$('cloudAlerts').elements.email.placeholder='test@example.invalid';$('demoBannerText').textContent=deployment.environment==='staging'?'Virtual hardware, real staging database. Use fictional credentials. Staging data survives reload; no production data or hardware is affected.':'Virtual hardware, REAL PRODUCTION database. This deployment explicitly permits Live Demo API; test data will be stored in production.';}
$('demoApiModeLabel').hidden=!deployment.allowLiveDemoApi;
$('demoApiMode').onchange=()=>{
 const useLive=$('demoApiMode').checked&&deployment.allowLiveDemoApi;
 if(useLive===liveDemo){$('demoApiMode').checked=liveDemo;return;}
 if((tanks.length||relays.length||demoCloud?.signedIn)&&!confirm('Switch to '+(useLive?'the live '+cloudEnvironment+' API':'the emulated API')+' and restart the virtual demo? Saved cloud data will remain.')){$('demoApiMode').checked=liveDemo;return;}
 const mode=useLive?'live':'mock',url=new URL(location.href);
 // Remember before navigation, and make the requested mode explicit in the URL.
 // Replace rather than add a history entry for the obsolete API session.
 rememberDemoApiMode(mode);url.searchParams.set('demo','1');url.searchParams.set('demoApi',mode);url.searchParams.set('appBuild',__TANK_APP_VERSION__);location.replace(url.href);
};
$('demoToggle').onclick=$('demoExit').onclick=e=>{e.preventDefault();e.stopPropagation();return run(async()=>{pauseDemo();await ble.stop();navigateMode(!demoMode);});};
$('demoPause').onclick=()=>run(async()=>{if(!demoMode)return;if(demoBrowserInterrupted||!ble.isScanning()){demo.phonePaused=false;await startMonitoring({manual:true});}else demo.phonePaused=!demo.phonePaused;drawDemo();});
$('demoStep').onclick=()=>{if(!demoMode)return;pauseDemo();stepDemo(true);};
$('demoReset').onclick=()=>{if(demoMode&&confirm('Reset virtual devices, tanks and relay settings? Live settings will not change.'))location.reload();};
$('demoPhoneRange').onchange=()=>{if(!demoMode)return;demo.phoneInRange=$('demoPhoneRange').checked;if(!demo.phoneInRange){devices.clear();nearbyRelays.clear();rawSeen.clear();qualifiedSeen.clear();lastTelemetryAt=0;renderDevices();}else demo.emit();drawDemo();updateScanButton();};
$('demoPhoneLAN').onchange=()=>{demoPhoneLAN=$('demoPhoneLAN').checked;drawDemo();};
$('demoRelayFailure').onchange=()=>{if(demoMode)demo.relay.failNext=$('demoRelayFailure').value;};
if(demoMode)for(const sensor of DEMO_SENSORS){
 const label=el('label'),input=el('input');input.type='checkbox';input.checked=true;input.value=sensor.mac;
 input.onchange=()=>{if(input.checked)demo.relay.sensorBlocked.delete(sensor.mac);else demo.relay.sensorBlocked.add(sensor.mac);deliverDemoRelay();drawDemo();};
 label.append(input,document.createTextNode(' '+sensor.name));$('demoRelaySensorRange').append(label);
}
$('demoCloudOutage').onchange=()=>{if(!demoMode)return;demoCloud.online=!$('demoCloudOutage').checked;deliverDemoRelay();drawDemo();};
$('demoRelayWiFi').onclick=()=>{if(!demoMode||!demoRelayConfigured())return;demo.relayOnline=!demo.relayOnline;deliverDemoRelay();drawDemo();};
$('demoSamples').onclick=()=>run(()=>{
 if(!demoMode||tanks.length)return;
 tanks=createDemo(demo.now).tanks;
 for(let i=0;i<tanks.length;i++){const t=tanks[i],s=DEMO_SENSORS[i];aliases[t.id]=s.id;tankMacs[t.id]=s.mac;sensorNames[s.id]={advertisedName:'XM126 - '+s.mac};const d=devices.get(s.id);if(d?.reading)readings[t.id]={...d.reading,source:'Bluetooth (Simulated)'};}
 persist();demo.emit({manual:true});deliverDemoRelay();drawDemo();renderDevices();
});
$('demoSampleRelay').onclick=()=>run(()=>{
 if(!demoMode||!demoHasThreeTanks())return;
 if(!demo.phoneInRange)throw Error('Move the simulated phone into Bluetooth range to provision the relay.');
 const configured=demoRelayConfigured();
 if(configured&&demoCloud.owned(configured.id))return;
 openRelay(demo.relayId,{sample:true});
});
async function testPhoneNotification(b){
 b.disabled=true;
 try{
  if(!await realBle.notificationsPermission()){
   const message='Notifications not allowed. Check browser site permission and Android notification settings. Do not use private browsing.';phoneNotificationResult(message);status(message);return;
  }
  const title=demoMode?'DEMO · Tank Monitor':'Tank Monitor · Test';
  const message=demoMode?'Sample Tank Alert: Black Water is 92% full (Over 85%). This is a demonstration.':'This is a test phone notification from My Tanks.';
  const delivered=androidMonitor?(await androidMonitor.testAlert()).delivered:await realBle.notify(message,title);
  if(!delivered){const error='System notification unavailable. Check notification permissions and reload the app.';phoneNotificationResult(error);status(error);return;}
  const result='System notification submitted. Swipe down from the top of your phone to check Android notifications.'+(!localNotificationEnabled?' Automatic tank notifications are disabled; enable Phone Notifications to receive alerts.':'');
  phoneNotificationResult(result);status(result);
 }catch(e){phoneNotificationResult('Test notification failed: '+e.message);throw e;}
 finally{b.disabled=false;}
}
$('demoNotify').onclick=()=>run(()=>testPhoneNotification($('demoNotify')));
$('testPhoneNotification').onclick=()=>run(()=>testPhoneNotification($('testPhoneNotification')));


let colorEdited=false;
function setColorChoice(key){const selected=Object.hasOwn(TANK_COLORS,key)?key:'blue';$('tankColorValue').value=selected;for(const b of $('tankColorChoices').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.color===selected));}
for(const [key,value] of Object.entries(TANK_COLORS)){const b=el('button',null,'tank-color-choice'),swatch=el('span',null,'tank-color-swatch'),name=el('span',key[0].toUpperCase()+key.slice(1));b.type='button';b.dataset.color=key;b.setAttribute('aria-pressed','false');b.onclick=()=>{colorEdited=true;setColorChoice(key);};swatch.style.backgroundColor=value;swatch.setAttribute('aria-hidden','true');b.append(swatch,name);$('tankColorChoices').append(b);}
$('tankForm').elements.name.addEventListener('input',e=>{if(!colorEdited)setColorChoice(defaultTankColor(e.target.value));});

let fwOperation=null,fwOperationStartedAt=0,fwOperationMode='check',fwOperationVerified=false,fwOperationCancelled=false,fwPreparingDownload=false,fwWatchingTransfer=null;
let fwId='',fwName='',fwExpected='',fwExpectedMac='',fwCandidate=null,fwBusy=false,fwInstalling=false,fwWakeLock=null,fwCanReset=false,fwCanConfirm=false,fwUploadAbort=null,fwDecision=null,fwCloseAfter=false,fwOpenEpoch=0,fwWebTargets=[];
const fwTransferKey='troutsense.sensor-firmware-transfer';
function rememberedFirmwareTransfer(){try{const r=JSON.parse(localStorage.getItem(fwTransferKey)??'null');return r&&Number.isFinite(r.startedAt)&&Date.now()-r.startedAt<45*60000&&Date.now()>=r.startedAt?r:null;}catch{return null;}}
function sameFirmwareTransfer(r){return !!r&&r.relay===relayMode()&&r.owner===(relayMode()?demoCloud.active:null)&&sameRelaySensor(r.mac,knownMac(fwId,sensorNames));}
function rememberFirmwareTransfer(candidate=null,startedAt=fwOperationStartedAt||Date.now()){
 const prior=rememberedFirmwareTransfer(),same=sameFirmwareTransfer(prior),mac=knownMac(fwId,sensorNames);if(!mac)return;
 const record={...(same?prior:{}),id:fwId,mac,relay:relayMode(),owner:relayMode()?demoCloud.active:null,startedAt:same?prior.startedAt:startedAt,...(candidate?{hash:candidate.m.imageHash,version:candidate.m.version,size:candidate.m.size,old:candidate.old}:{})};
 try{localStorage.setItem(fwTransferKey,JSON.stringify(record));}catch{}
}
function clearFirmwareTransfer(){try{if(sameFirmwareTransfer(rememberedFirmwareTransfer()))localStorage.removeItem(fwTransferKey);}catch{}}
function restoreFirmwareDialog(){
 if(document.hidden)return;
 const dialog=$('fwDialog');if(dialog.open)return;
 if(document.querySelector('dialog[open]'))return;
 if(fwBusy){dialog.showModal();return;}
 if(bluetoothBusy()||captureTransportBusy()||demoMode)return;
 const saved=rememberedFirmwareTransfer();if(!saved||saved.relay!==relayMode())return;
 if(saved.relay){if(!demoCloud?.signedIn||saved.owner!==demoCloud.active)return;const t=cloudView?.tanks?.find(t=>sameRelaySensor(t.sensorMac,saved.mac));if(!t)return;openFirmware(relayHandle(t.sensorMac),t.sensorMac);if(dialog.open&&fwId)void checkFirmwareWithRecovery();}
 else {openFirmware(saved.id,saved.mac);if(dialog.open)fwStatus('The previous phone Bluetooth session may have been interrupted. Check for Updates to inspect the installed and inactive firmware before retrying.');}
}
async function keepFirmwareAwake(){if(!fwInstalling||document.hidden||!navigator.wakeLock||fwWakeLock&&!fwWakeLock.released)return;try{const lock=await navigator.wakeLock.request('screen');if(!fwInstalling||document.hidden){await lock.release();return;}fwWakeLock=lock;}catch{/* Screen wake lock is optional; the warning remains visible. */}}
document.addEventListener('visibilitychange',()=>{if(fwInstalling&&!document.hidden)void keepFirmwareAwake();});
window.addEventListener('beforeunload',e=>{if(fwInstalling){e.preventDefault();e.returnValue='';}});
async function withFirmwareAwake(fn){fwInstalling=true;void keepFirmwareAwake();try{return await fn();}finally{fwInstalling=false;const lock=fwWakeLock;fwWakeLock=null;if(lock&&!lock.released)void lock.release().catch(()=>{});}}
const fwStatus=s=>{ $('fwState').textContent=s;paintOperationProgress($('fwOperationProgress'),fwOperation); };
function startFirmwareProgress(mode='check'){
 if(mode!=='install'||!fwOperationStartedAt)fwOperationStartedAt=Date.now();
 fwOperationMode=mode;fwOperationVerified=false;fwOperationCancelled=false;
 fwOperation=createOperationProgress(operationEstimate({operation:'firmwareSession',throughRelay:relayMode(),connectionSeconds:expectedSensorConnectionSeconds(fwId),firmwareMode:mode}),{startedAt:fwOperationStartedAt});
 $('fwOperationProgress').hidden=false;paintOperationProgress($('fwOperationProgress'),fwOperation);
}
function fwProgress(p){if(p>0){fwOperation?.fraction(p/100);paintOperationProgress($('fwOperationProgress'),fwOperation);}}
function fwTransferProgress(p,label='Uploading firmware'){fwOperation?.measure(label,p/100);paintOperationProgress($('fwOperationProgress'),fwOperation);}
function fwByteProgress(off,total,details){const pct=details?.percent??100*off/total;fwTransferProgress(pct);fwStatus('Uploading '+(details?.estimated?'approximately ':'')+off.toLocaleString()+' / '+total.toLocaleString()+' bytes ('+Math.floor(pct)+'%)');}
function fwFinishing(){fwOperation?.phase(2);paintOperationProgress($('fwOperationProgress'),fwOperation);}
function showFirmwareProgress(){$('fwProgressPanel').scrollIntoView({block:'nearest'});}
$('fwStopUpload').onclick=()=>{if(!fwUploadAbort||fwUploadAbort.signal.aborted)return;if(confirm((fwPreparingDownload?'Stop downloading?':'Stop uploading?')+' The currently installed firmware will remain in place.')){fwUploadAbort.abort();fwStatus(fwPreparingDownload?'Stopping download…':'Stopping upload…');fwControls();}};
const pendingFw=()=>load('pilotFirmwarePending',{});
const currentPending=()=>pendingRecord(fwId,sensorNames,pendingFw());
function fwControls(){
 const deciding=!!fwDecision;
 $('fwDialog').classList.toggle('fw-busy',fwBusy&&!deciding);
 $('fwStopUpload').textContent=fwPreparingDownload?'Cancel Download':'Stop Upload';$('fwStopUpload').hidden=!fwUploadAbort;$('fwStopUpload').disabled=!!fwUploadAbort?.signal.aborted;$('fwSessionCancel').hidden=!bluetoothScope()||!!fwUploadAbort||deciding;
 for(const id of ['fwSelect','fwNativeTarget','fwManifestFile','fwBinFile','fwLocalToggle','fwOwnershipCode'])$(id).disabled=fwBusy;
 $('fwClose').disabled=fwBusy&&!deciding&&!fwWatchingTransfer;$('fwClose').textContent=deciding?'Cancel':fwWatchingTransfer?'Close (relay continues)':'Close';
 $('fwCheck').disabled=fwBusy||!fwId;$('fwLocal').disabled=fwBusy||!fwId;
 $('fwInstall').disabled=!deciding||!fwCandidate||!fwId;$('fwInstall').hidden=!deciding||!fwCandidate;
 $('fwConfirm').disabled=fwBusy||!fwId||!fwCanConfirm;$('fwReset').disabled=fwBusy||!fwId||!fwCanReset;
 $('fwReset').hidden=fwBusy||!fwCanReset;$('fwConfirm').hidden=fwBusy||!fwCanConfirm;
}
function applyFirmwareSelection(d){
 fwId='';fwName='';$('fwOwnershipField').hidden=true;$('fwOwnershipCode').value='';fwCandidate=null;fwCanReset=false;fwCanConfirm=false;$('fwImages').textContent='';fwProgress(0);$('fwOperationProgress').hidden=true;
 if(!d?.id){$('fwIdentity').textContent='No sensor selected';fwStatus('Choose a sensor.');fwControls();return;}
 const expectedMac=fwExpectedMac||knownMac(fwExpected,sensorNames),selectedMac=sensorMac(d.name);
 if((fwExpected||expectedMac)&&(expectedMac?expectedMac!==selectedMac:d.id!==fwExpected)){fwControls();throw Error('Select the assigned sensor. Nothing was changed.');}
 onDevice({...d,paired:true,reading:null});fwId=d.id;fwName=d.name;$('fwOwnershipField').hidden=relayMode()||realBle.sensorOwned(selectedMac);$('fwIdentity').textContent=fwName;fwStatus('Check for Updates.');fwControls();
}
function openFirmware(expected='',expectedMac=''){
 if(demoMode){status('Firmware flashing is disabled for virtual sensors.');return;}if(fwBusy){if(!$('fwDialog').open&&(!expected||expected===fwExpected))$('fwDialog').showModal();return;}if(captureTransportBusy()){status('Bluetooth is finishing a previous operation. Try again shortly.');return;}
 fwExpected=expected;fwExpectedMac=expectedMac;const epoch=++fwOpenEpoch;fwWebTargets=[];
 $('fwNativeLabel').hidden=!ble.native||relayMode();$('fwSelect').hidden=ble.native||relayMode();$('fwIdentity').hidden=ble.native&&!relayMode();$('fwLocalToggle').hidden=relayMode();
 $('fwStay').textContent=relayMode()?'Installing an update may take 10–25 minutes or longer. Keep the relay and sensor powered and close together. You may switch apps during the relay transfer; reopen this screen to follow progress and complete verification.':'Installing an update may take 10–25 minutes or longer. Keep the sensor powered, your phone nearby and this screen open. Do not lock the phone or disconnect power until the update finishes. Bluetooth monitoring pauses during the update.';
 $('fwLocalFiles').hidden=true;$('fwLocalToggle').setAttribute('aria-expanded','false');
 const options=sensorOptions().filter(o=>!expected||o.id===expected);
 $('fwNativeTarget').replaceChildren(new Option('Choose a sensor',''),...options.map(o=>new Option(o.name+' — '+o.tank,o.id)));
 const selected=(relayMode()||ble.native)?(options.find(o=>o.id===expected)??(options.length===1?options[0]:null)):null;
 if(selected)$('fwNativeTarget').value=selected.id;
 applyFirmwareSelection(selected);
 $('fwDialog').showModal();
 if(!ble.native&&!relayMode())void ble.rememberedFirmwareDevices().then(devices=>{
  if(!$('fwDialog').open||fwBusy||fwId||epoch!==fwOpenEpoch)return;
  const mac=expectedMac||knownMac(expected,sensorNames);
  fwWebTargets=devices.filter(d=>mac?sensorMac(d.name)===mac:expected?d.id===expected:true);
  if(!fwWebTargets.length)return;
  $('fwNativeLabel').hidden=false;
  $('fwNativeTarget').replaceChildren(new Option('Choose a sensor',''),...fwWebTargets.map(d=>new Option(d.name,d.id)));
  if(fwWebTargets.length===1){const d=fwWebTargets[0];$('fwNativeTarget').value=d.id;applyFirmwareSelection(d);}
 }).catch(()=>{});
}
$('tankDiagnostics').onclick=()=>run(openEditorDiagnostics);
$('tankFirmware').onclick=()=>run(()=>{if(demoMode)return;const t=selectedEditorTank(),id=relayMode()?relayHandle(t.sensorMac):editingSensor;$('editor').close();openFirmware(id,t.sensorMac);});
function closeFirmwareDialog(){
 if(fwDecision){fwCloseAfter=true;fwDecision(false);return;}
 if(fwWatchingTransfer){fwCloseAfter=true;clearFirmwareTransfer();fwWatchingTransfer.abort();return;}
 if(!fwBusy){clearFirmwareTransfer();$('fwDialog').close();}
}
$('fwClose').onclick=closeFirmwareDialog;
$('fwDialog').addEventListener('cancel',e=>{if(fwBusy){e.preventDefault();if(fwDecision||fwWatchingTransfer)closeFirmwareDialog();}else clearFirmwareTransfer();});
async function fwRun(fn){
 if(fwBusy||bluetoothBusy()){fwStatus('Bluetooth is finishing a previous operation. Try again shortly.');return;}fwBusy=true;fwControls();
 startFirmwareProgress(/Restart|Retry/.test(firmwareActionTitle)?'verify':'check');
 const timer=setInterval(()=>paintOperationProgress($('fwOperationProgress'),fwOperation),250);
 try{await fn();if(fwOperationCancelled){fwOperation?.stop('Cancelled');clearFirmwareTransfer();}else if(fwOperationMode==='check'||fwOperationVerified){fwOperation?.complete();if(fwOperationVerified)clearFirmwareTransfer();}else fwOperation?.stop('Not completed');}
 catch(e){fwCandidate=null;fwOperation?.stop(e.name==='AbortError'?'Cancelled':'Failed');fwStatus((e.message??String(e))+(fwCanReset?' Use Restart to Apply Update without uploading again.':fwCanConfirm?' Use Retry Verification to retry the automatic check.':' Check for Updates before retrying, or Close to return to MyTanks.'));}
 finally{clearInterval(timer);paintOperationProgress($('fwOperationProgress'),fwOperation);fwUploadAbort=null;fwWatchingTransfer=null;fwBusy=false;fwControls();$('fwSessionCancel').hidden=true;updateScanButton();if(fwCloseAfter){fwCloseAfter=false;clearFirmwareTransfer();if($('fwDialog').open)$('fwDialog').close();}}
}
$('fwNativeTarget').onchange=()=>{if(fwBusy)return;const id=$('fwNativeTarget').value;try{applyFirmwareSelection(id?((relayMode()||ble.native)?{id,name:displaySensorName(id)}:fwWebTargets.find(d=>d.id===id)):null);}catch(e){fwStatus(e.message);}};
$('fwSelect').onclick=()=>fwRun(async()=>{
 const d=await ble.pairFirmware();
 applyFirmwareSelection(d);
 if(!fwWebTargets.some(x=>x.id===d.id))fwWebTargets.push(d);
 $('fwNativeLabel').hidden=false;
 $('fwNativeTarget').replaceChildren(new Option('Choose a sensor',''),...fwWebTargets.map(x=>new Option(x.name,x.id)));
 $('fwNativeTarget').value=d.id;
 // The chooser grants access only. Immediately initiate GATT; the controller waits for the next advertising
 // window may still be open, rather than waiting for a second button press.
 if($('fwLocalFiles').hidden&&realBle.sensorOwned(knownMac(fwId,sensorNames))){
  firmwareActionTitle='Check for Sensor Updates';await withFirmwareAwake(()=>inspectFirmware(false));
 }
});
$('fwLocalToggle').onclick=()=>{if(fwBusy)return;const panel=$('fwLocalFiles');panel.hidden=!panel.hidden;$('fwLocalToggle').setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)panel.scrollIntoView({block:'nearest'});};
function describeFirmware(st){
 const active=st.active;if(active.confirmed)rememberSensorVersion(knownMac(fwId,sensorNames),active.version);
 const p=currentPending(),inactive=st.images.find(x=>x.slot===1),staged=inactive?.pending===true?inactive:null,matches=x=>!!p&&x?.hash instanceof Uint8Array&&hex(x.hash)===p.hash;
 fwCanReset=!!(active.confirmed&&staged?.bootable&&matches(staged));fwCanConfirm=!!(!active.confirmed&&active.bootable&&matches(active));
 const updateStatus=matches(active)?(active.confirmed?'Confirmed':'Awaiting Verification'):staged?(fwCanReset?'Awaiting Activation':'Pending Image Not Verified'):matches(inactive)&&inactive.bootable?'Verified target in inactive slot; not active':p?'Expected update not active':'No Pending Image';
 $('fwImages').textContent='Installed Firmware: '+active.version+(active.confirmed?' (confirmed)':' (awaiting confirmation)')+'\nInactive Slot: '+(inactive?inactive.version+(inactive.bootable?' (bootable)':' (not bootable)'):'None')+'\nStaged Firmware: '+(staged?staged.version:'None')+'\nUpdate Status: '+updateStatus;
 return {active,staged,inactive,matchesActive:matches(active)};
}
function forgetPendingFirmware(){const remaining=pendingFw();for(const k of Object.keys(remaining))if(k===pendingKey(fwId,sensorNames)||sameSensor(k,fwId,sensorNames))delete remaining[k];save('pilotFirmwarePending',remaining);}
async function sensorFirmwareSession(fn){
 const mac=knownMac(fwId,sensorNames),code=$('fwOwnershipCode').value.trim();
 if(!relayMode()&&code&&!realBle.sensorOwned(mac)){await realBle.prepareSensorMigration(mac,code);$('fwOwnershipCode').value='';}
 return ble.firmwareSession(fwId,fn,{onStatus:fwStatus});
}
async function finishFirmware(s,read,state,requestMeasurement,powerIO){
 fwFinishing();
 const p=currentPending();if(!p)throw Error('No verified update record for this sensor.');
 let rangeNotice='';const mac=knownMac(fwId,sensorNames),tank=tanks.find(t=>tankMacs[t.id]===mac)||cloudView?.tanks.find(t=>t.sensorMac===mac);
 // Restore range before measurement verification: a deep tank might be beyond
 // the new firmware's factory range until its calibrated depth is restored.
 if(mac&&tank&&powerIO?.applyTankRange){try{const prior=savedDetector(mac);const r=prior&&powerIO.applyDetector?await powerIO.applyDetector(prior,fwStatus):await powerIO.applyTankRange(tank.emptyMm,fwStatus);rememberDetector(mac,r.activeConfig);rangeNotice=' Radar range restored and verified ('+(decodeDetector(r.activeConfig).end/25.4).toFixed(1)+' in).';}catch(e){rangeNotice=' Radar range not restored; use Apply/Restore Settings in Tank Setup. '+e.message;}}
 const result=await verifyAndConfirmFirmware(s,read,state,p.hash,{status:fwStatus,requestMeasurement});
 describeFirmware(result.state);
 if(!result.confirmed){fwStatus('Firmware '+p.version+' is active, but two valid fresh radar readings were not received. No confirmation sent. Use Retry Verification to retry; no new upload is needed.'+rangeNotice);return;}
 let powerNotice='';
 if(validPower(p.power)){try{if(!powerIO)throw Error('Power settings transport unavailable.');const restored=await powerIO.writePower(p.power);rememberPower(knownMac(fwId,sensorNames),restored);powerNotice=' Previous power settings restored and verified.';try{await recordRadarForMac(knownMac(fwId,sensorNames),restored.radarMinutes);}catch(e){powerNotice+=' Cloud synchronization needs attention.';}}catch(e){powerNotice=' Power settings not restored automatically; use Apply/Restore Settings in Tank Setup.';}}
 if(!validPower(p.power)&&powerIO){try{const actual=await powerIO.readPower();if(actual)await recordRadarForMac(knownMac(fwId,sensorNames),actual.radarMinutes);}catch(e){powerNotice+=' Read Power Settings in Tank Setup to synchronize reporting cadence.';}}
 forgetPendingFirmware();fwOperationVerified=true;fwFinishing();
 fwStatus('Firmware '+p.version+' installed and confirmed.'+(result.reading?' Radar readings verified ('+(result.reading.lastMm/25.4).toFixed(2)+' in).':'')+powerNotice+rangeNotice+' Update complete. Close to return to MyTanks.');
}
async function verifyRestart(resetError=''){
 fwFinishing();
 const result=await reconnectFirmware(fn=>sensorFirmwareSession(fn),async(s,read,requestMeasurement,powerIO)=>{
  const state=imageState(await s.state()),info=describeFirmware(state);
  if(info.matchesActive){await finishFirmware(s,read,state,requestMeasurement,powerIO);return {done:true};}
  return {done:false,notActivated:true,active:info.active.version,inactive:info.inactive?.version,staged:!!info.staged};
 },{status:fwStatus,attempts:3});
 if(!result.notActivated&&result.done)return;
 if(fwCanReset){fwStatus('Verified firmware is still staged. Restart to Apply Update without uploading again.'+(resetError?' Reset reply: '+resetError:result.error?' Bluetooth: '+result.error:''));}
 else if(fwCanConfirm){fwStatus('New firmware is active. Use Retry Verification to retry the automatic check.'+(result.error?' Bluetooth: '+result.error:''));}
 else if(result.active){fwStatus('Sensor is still running '+result.active+'. '+(result.inactive?'Inactive slot: '+result.inactive+'. ':'')+'The update was not activated or the sensor reverted to the previous image. Check for Updates to inspect and retry.'+(result.error?' Last connection: '+result.error:''));}
 else{fwStatus('Could not verify the expected firmware after restart. Check for Updates; no new upload is needed.'+(result.error?' Bluetooth: '+result.error:''));}
}
async function activateFirmware(){
 let alreadyActive=false,resetError='';
 await sensorFirmwareSession(async(s,read,requestMeasurement,powerIO)=>{
  const state=imageState(await s.state()),info=describeFirmware(state);
  if(info.matchesActive){alreadyActive=true;await finishFirmware(s,read,state,requestMeasurement,powerIO);return;}
  if(!fwCanReset)throw Error('No verified staged update. Check for Updates before retrying.');
  resetError=await requestFirmwareRestart(s,{status:fwStatus});
 });
 if(!alreadyActive)await verifyRestart(resetError);
}
$('fwReset').onclick=()=>{firmwareActionTitle='Restart to Apply Update';return fwRun(()=>withFirmwareAwake(async()=>{if(!fwCanReset)return;fwProgress(100);showFirmwareProgress();fwStatus('Connecting to activate verified firmware…');await activateFirmware();}));};
async function inspectFirmware(local,resumeRecord=null){
 fwCandidate=null;fwCanConfirm=false;fwCanReset=false;fwProgress(0);fwStatus('Connecting and reading installed firmware…');
 // Keep the connection only for actual sensor traffic. Catalog and download
 // latency, and the user's 90-second decision, must never hold the radio awake.
 const inspection=await sensorFirmwareSession(async(s,read,requestMeasurement,powerIO)=>{
  const current=imageState(await s.state()),info=describeFirmware(current);
  if(info.matchesActive){await finishFirmware(s,read,current,requestMeasurement,powerIO);return;}
  const {active,staged}=info;const summary='Installed: '+active.version+' · '+hex(active.hash).slice(0,12)+(active.confirmed?' · confirmed':' · not confirmed');
  if(staged){fwStatus(summary+(fwCanReset?'. Verified update staged; use Restart to Apply Update without uploading again.':'. Pending image is not verified against this app’s update record. No reset or upload requested.'));return;}
  if(!active.confirmed){fwStatus(summary+'. Active image is unconfirmed and is not verified against this app’s update record. No confirmation sent; contact support.');return;}
  if(current.images.some(x=>x.pending))throw Error('Unexpected pending image. No upload requested.');
  return {active,inactive:info.inactive,summary};
 });
 if(!inspection)return;
 const {active,inactive,summary}=inspection;
 fwOperation?.phase(1);
 fwStatus(summary+'. Sensor disconnected. Checking approved firmware…');
 let m,raw,relayUrl;
 if(local){
  if(relayMode())throw Error('Relay updates use the approved online catalog.');
  const f=$('fwManifestFile').files[0],b=$('fwBinFile').files[0];if(!f||!b||f.size>4096||b.size>=0x67000)throw Error('Select matching manifest.json and signed .bin from the build artifact');
  m=validateManifest(JSON.parse(await f.text()));raw=await b.arrayBuffer();
 }else{
  const {url,catalog}=await fetchSensorCatalog({native:ble.native,baseURL:location.href});
  if(catalog.available===false){fwStatus(summary+'. No approved update published yet.');showNoUpdates('Sensor',active.version,null);return;}
  if(catalog.schema===1&&catalog.available===true&&typeof catalog.model==='string'&&catalog.model!==MODEL){fwStatus(summary+'. No compatible approved firmware is available.');showNoUpdates('Sensor',active.version,null,false,'No compatible approved firmware is available for this sensor.');return;}
  m=validateManifest(catalog);
  if(!newer(m.version,active.version)){fwStatus(summary+'. No newer approved firmware.');showNoUpdates('Sensor',active.version,m.version);return;}
  relayUrl=new URL(m.url,url).href;const binaryUrl=new URL(relayUrl);if(m.sha256)binaryUrl.searchParams.set('sha256',m.sha256);
  fwPreparingDownload=true;fwUploadAbort=new AbortController();fwControls();showFirmwareProgress();
  const timeout=setTimeout(()=>fwUploadAbort?.abort(),30000);
  try{fwStatus('Downloading approved image while the sensor sleeps…');const bin=await fetch(binaryUrl,{cache:'no-store',signal:fwUploadAbort.signal});if(!bin.ok)throw Error('Update download failed');raw=await bin.arrayBuffer();}
  finally{clearTimeout(timeout);fwPreparingDownload=false;fwUploadAbort=null;fwControls();}
 }
 if(!newer(m.version,active.version)){fwStatus(summary+'. Selected version is not newer.');showNoUpdates('Sensor',active.version,m.version,true);return;}
 const verifiedImage=await verifyImage(m,raw);$('fwImages').textContent+='\nAvailable Firmware: '+m.version;
 const image=relayMode()?{relayManifest:m,url:relayUrl}:verifiedImage;fwCandidate={m,image,old:hex(active.hash),id:fwId};
 const candidate=fwCandidate;
 fwStatus(summary+'. Available: '+m.version+' · verified download. Sensor disconnected to conserve battery. Choose Install Update or Cancel within 90 seconds.');
 // A previous authenticated transfer may already have a matching verified image.
 const cached=inactive?.bootable&&inactive.hash instanceof Uint8Array&&hex(inactive.hash)===candidate.m.imageHash;
 const resumeApproved=relayMode()&&sameFirmwareTransfer(resumeRecord)&&resumeRecord.hash===m.imageHash&&resumeRecord.old===candidate.old&&resumeRecord.version===m.version&&cached;
 let install;
 try{install=resumeApproved||await firmwareDecision({onReady:choose=>{fwDecision=choose;fwControls();showFirmwareProgress();}});}
 finally{fwDecision=null;fwCandidate=null;fwControls();}
 if(!install){fwOperationCancelled=true;fwStatus('Update cancelled. Sensor remains disconnected.');return;}
 firmwareActionTitle='Install Sensor Firmware';startFirmwareProgress('install');rememberFirmwareTransfer(candidate);
 fwProgress(0);showFirmwareProgress();$('fwLocalFiles').hidden=true;$('fwLocalToggle').setAttribute('aria-expanded','false');
 if(!relayMode()&&!realBle.sensorOwned(knownMac(fwId,sensorNames))&&!realBle.hasSensorMigration(knownMac(fwId,sensorNames)))throw Error('Sensor ownership must be verified before installing firmware.');
 if(relayMode()){
  const relayId=selectSensorRelay(knownMac(fwId,sensorNames)),version=relayHealthSnapshot(relayId).health?.firmwareVersion;
  if(version&&!newer('0.1.30',version)&&!cached){
   fwPreparingDownload=true;fwUploadAbort=new AbortController();fwControls();showFirmwareProgress();
   fwStatus('Preparing firmware on the relay. Sensor disconnected to conserve battery…');fwTransferProgress(0,'Downloading firmware');
   try{await relayBle.prepareFirmware(fwId,candidate.image,{signal:fwUploadAbort.signal,onStatus:fwStatus,onProgress:p=>{fwTransferProgress(p,'Downloading firmware');fwStatus('Relay firmware download: '+p+'% verified transfer');}});}
   finally{fwPreparingDownload=false;fwUploadAbort=null;fwControls();}
   fwOperation?.endMeasurement();
  }else if(!cached&&!newer('0.1.24',active.version)){
   throw Error('Update the relay firmware before installing a sensor update. The sensor now disconnects after 10 seconds without Bluetooth activity.');
  }
 }
 fwStatus('Reconnecting to the sensor for upload…');
 // uploadFirmware independently rechecks installed hash, pending state and
 // inactive image before any write, so changes made during the idle gap are safe.
 const resetError=await sensorFirmwareSession((s,read,requestMeasurement,powerIO)=>uploadFirmware(s,powerIO,candidate));
 await verifyRestart(resetError);
}
async function uploadFirmware(s,powerIO,c){
 const previousPower=await powerIO.readPower();if(previousPower&&!savedPower(knownMac(fwId,sensorNames)))rememberPower(knownMac(fwId,sensorNames),previousPower);
 const before=imageState(await s.state());if(hex(before.active.hash)!==c.old||!before.active.confirmed||before.images.some(x=>x.pending))throw Error('Sensor state changed. Check again.');
 const verifiedInactive=st=>st.images.find(x=>x.slot===1&&x.hash instanceof Uint8Array&&hex(x.hash)===c.m.imageHash&&x.bootable===true);
 let target=verifiedInactive(before);
 if(!target){
  fwStatus('Uploading to inactive slot…');fwUploadAbort=new AbortController();fwControls();showFirmwareProgress();
   fwTransferProgress(0);
   try{await s.upload(c.image,unhex(c.m.sha256),fwByteProgress,fwUploadAbort.signal);}
  finally{fwUploadAbort=null;fwControls();}
  fwStatus('Upload complete. Verifying the inactive slot…');const uploaded=imageState(await s.state());target=verifiedInactive(uploaded);
  if(!target||hex(uploaded.active.hash)!==c.old)throw Error('Uploaded slot hash or bootability not verified; no reboot requested.');
 }else{fwStatus('The approved image is already verified in the inactive slot. Skipping the firmware transfer.');fwProgress(100);}
 const pending=pendingFw();pending[pendingKey(fwId,sensorNames)]={hash:c.m.imageHash,version:c.m.version,power:previousPower};save('pilotFirmwarePending',pending);
 fwStatus('Verified image. Preparing activation…');await s.test(target.hash);const state=imageState(await s.state());
 if(!state.images.some(x=>x.slot===1&&x.pending&&x.hash instanceof Uint8Array&&hex(x.hash)===c.m.imageHash))throw Error('Update activation flag not verified; no reset requested.');
 describeFirmware(state);if(!fwCanReset)throw Error('Staged firmware is not verified for activation.');fwFinishing();return requestFirmwareRestart(s,{status:fwStatus});
}
async function checkFirmwareWithRecovery(){
 firmwareActionTitle='Check for Sensor Updates';
 return fwRun(()=>withFirmwareAwake(async()=>{
  const saved=rememberedFirmwareTransfer(),resumeRecord=sameFirmwareTransfer(saved)?saved:null;
  if(relayMode()){
   // Before creating a new BLE session, follow a relay job already transferring
   // bytes for this sensor (even one started in a previous version of the PWA).
   const watcher=new AbortController();let watching=false;
   let result;
   try{result=await relayBle.watchFirmwareTransfer(fwId,{signal:watcher.signal,onStart:job=>{
    watching=true;fwWatchingTransfer=watcher;fwControls();fwOperationStartedAt=resumeRecord?.startedAt??Math.min(Date.now(),Number.isFinite(job.expiresAt)?job.expiresAt-(job.action==='control-upload'?1800000:360000):Date.now());startFirmwareProgress('install');rememberFirmwareTransfer(null,fwOperationStartedAt);showFirmwareProgress();fwTransferProgress(0,job.action==='control-upload'?'Uploading firmware':'Downloading firmware');
   },onStatus:fwStatus,onProgress:(pct,code)=>{
    const upload=code==='UPLOAD';fwTransferProgress(pct,upload?'Uploading firmware':'Downloading firmware');const total=resumeRecord?.size,bytes=upload&&Number.isFinite(total)?' · approximately '+Math.floor(pct*total/100).toLocaleString()+' / '+total.toLocaleString()+' bytes':'';fwStatus((upload?'Relay uploading to sensor: ':'Relay downloading firmware: ')+pct+'%'+bytes);
   }});}finally{fwWatchingTransfer=null;fwControls();}
   if(watching){
    if(result?.state!=='done'){fwOperation?.stop('Transfer status unavailable');fwStatus('The previous relay operation '+(result?.state==='changed'?'changed':'expired')+'. No new upload or cancellation was sent. Check for Updates again to inspect the sensor.');return;}
    if(!result.ok){fwOperation?.stop('Previous transfer failed');fwStatus((result.code?result.code+' · ':'')+(result.message??'The previous relay transfer did not finish.')+' Check for Updates again to inspect the sensor before retrying.');return;}
    fwOperation?.endMeasurement();fwStatus('Previous relay transfer completed. Inspecting the sensor before activation…');startFirmwareProgress('check');
   }
  }
  await inspectFirmware(false,resumeRecord);
 }));
}
$('fwCheck').onclick=checkFirmwareWithRecovery;
$('fwLocal').onclick=()=>{firmwareActionTitle='Check Local Firmware Update';return fwRun(()=>withFirmwareAwake(()=>inspectFirmware(true)));};
$('fwInstall').onclick=()=>{if(fwDecision&&fwCandidate)fwDecision(true);};
$('fwConfirm').onclick=()=>{firmwareActionTitle='Retry Firmware Verification';return fwRun(()=>withFirmwareAwake(async()=>{if(!currentPending()||!fwCanConfirm)return;fwProgress(100);showFirmwareProgress();fwStatus('Connecting to verify the new firmware…');await sensorFirmwareSession(async(s,read,requestMeasurement,powerIO)=>{const st=imageState(await s.state()),info=describeFirmware(st);if(!info.matchesActive)throw Error('Expected firmware is not active. No confirmation sent.');await finishFirmware(s,read,st,requestMeasurement,powerIO);});}));};

// Open the same device/setup screens in Demo Mode; only transport and storage change.
if(demoMode){
 $('demoPanel').hidden=false;$('demoReadingControls').hidden=false;$('demoRelayControls').hidden=false;$('demoLogPanel').hidden=false;$('demoControlsSection').hidden=true;
$('directMonitoringNotice').hidden=true;

 document.title=appTitle+' · Demo';document.body.classList.add('demo-mode');document.querySelector('meta[name=theme-color]').content='#624026';drawDemo();
}
renderAccountPanels();
async function restoreCloudAccount(){
 if(!rememberedSession||demoCloud.signedIn||cloudAccountBusy)return;
 cloudAccountBusy=true;renderAccountPanels();
 try{if(await demoCloud.restoreSession(deployment.cloudUrl)){remoteViewer=true;clearCloudCredentials();renderCloud();await refreshAfterPending(()=>remoteRefresh,refreshRemoteCloud);try{if(installationEnabled)await reconcileCloudPushOwner(demoCloud);}catch{}}}
 catch(error){if(!cloudReadingFailure(error))status('Cloud session could not be restored. '+error.message);}
 finally{if(!installationEnabled)try{await Promise.all([disableCloudPush(demoCloud),setInstallationPushPaused(true)]);}catch(error){status('Cloud Push opt-out needs attention: '+error.message);}cloudAccountBusy=false;renderAccountPanels();updateScanButton();}
}
window.addEventListener('online',foregroundMonitoring);
window.addEventListener('offline',()=>{if(realAccountMode&&(demoCloud?.signedIn||cloudMonitor?.available))localWifiFallback(true,{explicitFailure:true});});
for(const id of ['diagDialog','fwDialog'])$(id).addEventListener('close',foregroundMonitoring);



// Adapted from Retirement's SupportEmail form; the destination is never in the client.
const supportForm=$('supportForm'), supportDialog=$('supportDialog'), supportStatus=$('supportStatus');
let supportSending=false;
$('openSupport').addEventListener('click',e=>{
  e.preventDefault(); // Keep the matching disclosure row collapsed; open the modal instead.
  if(supportDialog.open)return;
  supportForm.reset();supportStatus.textContent='';$('supportEmail').value=(demoCloud?.account?.email||'');
  supportDialog.showModal();
});
$('cancelSupport').addEventListener('click',()=>{if(!supportSending)supportDialog.close();});
supportDialog.addEventListener('cancel',e=>{if(supportSending)e.preventDefault();});
supportForm.addEventListener('submit',async e=>{
  e.preventDefault();if(supportSending)return;
  const fields=new FormData(supportForm),files=[...supportForm.elements.attachments.files];
  if(!validEmail(String(fields.get('email')).trim())){supportStatus.textContent=EMAIL_RULE;return;}
  if(files.length>5||files.reduce((n,f)=>n+f.size,0)>10*1024*1024){supportStatus.textContent='Choose up to 5 files, 10 MB total.';return;}
  fields.set('email',String(fields.get('email')).trim());fields.delete('attachments');for(const f of files)fields.append('attachments',f);
  supportSending=true;$('sendSupport').disabled=true;$('cancelSupport').disabled=true;supportStatus.textContent='Sending…';
  try{
    await submitSupportMessage({
      simulated:demoMode&&!liveDemo,
      send:()=>fetch(deployment.cloudUrl+'/api/v1/support/email',{method:'POST',body:fields}),
      notify:message=>window.alert(message),
      close:()=>{supportForm.reset();supportDialog.close();}
    });
  }catch(e){supportStatus.textContent=e.message||'Unable to send your message.';}
  finally{supportSending=false;$('sendSupport').disabled=false;$('cancelSupport').disabled=false;}
});

// Direct-distribution Android builds check at launch and daily while active.
setupAppUpdates({native:Capacitor.getPlatform()==='android'&&!demoMode,plugin:Capacitor.getPlatform()==='android'&&!demoMode?registerPlugin('AppUpdater'):null});

// Restore navigation, never replay a destructive command on a reload. Existing
// firmware-transfer and relay-diagnostics recovery take priority.
const savedDialogHistory=createDialogHistory({history:window.history,storage:sessionStorage,context:deployment.environment+':'+(demoMode?(liveDemo?'live-demo':'demo'):'live')});
const durableDialogs=['editor','alertsDialog','relayDialog','relayHealthDialog','cloudAccountDialog','fwDialog','diagDialog','relaySensorDialog','networkRelayDialog','relayHotspotDialog'];
const dialogOrder=[];
function currentDialogView(){
 const id=[...dialogOrder].reverse().find(id=>$(id).open);
 if(!id)return null;
 const owner=demoCloud?.signedIn?demoCloud.active:null,d=$(id);
 let target=null,remote=false;
 if(id==='editor'){target=$('tankForm').elements.id.value||editingSensor;remote=!!remoteTankEdit;if(!target)return null;}
 if(id==='alertsDialog'){target=$('alertForm').elements.id.value;remote=!!remoteAlertEdit;}
 if(id==='relayDialog'){target=editingRelay;remote=!!remoteRelayEdit;if(!cloudView?.relays.some(r=>r.relayId===target)&&!relays.some(r=>r.id===target))return null;}
 if(id==='relayHealthDialog'){target=healthRelayId;remote=!!cloudView?.relays.some(r=>r.relayId===target);}
 if(id==='diagDialog'){target=diagSensor;remote=relayMode();if(!target)return null;}
 if(id==='relaySensorDialog'){if(!relaySensorTarget)return null;target=relaySensorTarget.mac;remote=true;}
 if(id==='fwDialog'){target=fwExpectedMac||knownMac(fwId,sensorNames);remote=relayMode();if(!target)return null;}
 const details=[...d.querySelectorAll('details[id][open]')].map(e=>e.id);
 // Preserve only the view and non-secret display state; the latest server
 // settings are loaded rather than silently resubmitting an old edit.
 const view={id,target,owner,remote,details,scroll:d.scrollTop};
 if(id==='editor'&&!$('tankForm').elements.id.value)view.newTank=true;
 if(id==='relaySensorDialog')view.relayId=relaySensorTarget.relayId;
 if(id==='editor'&&tankRemovalBusy)view.interruptedRemoval=true;
 return view;
}
const dialogRestore=createDialogRestore({saved:savedDialogHistory.read(),occupied:()=>document.hidden||!!document.querySelector('dialog[open]')||bluetoothBusy(),open:async view=>{
 if(!durableDialogs.includes(view.id))return 'discard';
 if(view.owner&&view.owner!==demoCloud?.active){
  if(!demoCloud?.signedIn&&realCloud)return 'pending';
  return 'discard';
 }
 if(view.remote&&(!cloudView||cloudView.owner!==view.owner||cloudView.revision==null))return 'pending';
 const t=(view.remote?cloudView?.tanks:tanks)?.find(t=>t.id===view.target);
 try{
  switch(view.id){
   case 'editor':if(view.newTank){openEditor(null,view.target,{restoring:true});break;}if(!t)return 'discard';openEditor(t);break;
   case 'alertsDialog':if(!t)return 'discard';openAlerts(t);break;
   case 'relayDialog':if(view.remote){const r=cloudView?.relays.find(r=>r.relayId===view.target);if(!r)return 'discard';openCloudRelay(r);}else{if(!relays.some(r=>r.id===view.target))return 'discard';openRelay(view.target);}break;
   case 'relayHealthDialog':if(!canViewRelayHealth(view.target))return 'discard';openRelayHealth(view.target);break;
   case 'cloudAccountDialog':showCloudAccount();break;
   case 'diagDialog':{const tank=(view.remote?cloudView?.tanks:tanks)?.find(t=>sameRelaySensor(t.sensorMac||tankMacs[t.id],view.target)||aliases[t.id]===view.target);openDiagnostics(view.remote?relayHandle(view.target):view.target,tank,{restoring:true});break;}
   case 'relaySensorDialog':if(!demoCloud?.owned(view.relayId))return 'discard';openRelaySensor(view.relayId,view.target);break;
   case 'networkRelayDialog':openNetworkRelay();break;
   case 'relayHotspotDialog':openHotspot();break;
   case 'fwDialog':{
    const tank=(cloudView?.tanks??tanks).find(t=>sameRelaySensor(t.sensorMac||tankMacs[t.id],view.target));
    const id=relayMode()?relayHandle(view.target):tank?aliases[tank.id]??'':fwId;
    openFirmware(id,view.target);break;
   }
  }
  const dialog=$(view.id);
  if(!dialog.open)return 'discard';
  for(const id of view.details??[]){const detail=$(id);if(detail?.tagName==='DETAILS'&&dialog.contains(detail))detail.open=true;}
  requestAnimationFrame(()=>{if(dialog.open)dialog.scrollTop=Number.isFinite(view.scroll)?view.scroll:0;});
  if(view.interruptedRemoval&&view.id==='editor')status('The previous removal was interrupted. Check Relay Health if it is still active; tap Remove Tank to resume safely.');
  return 'opened';
 }catch(error){console.debug('Could not restore dialog',error.message);return 'discard';}
}});
async function restoreSavedDialog(){
 if(await dialogRestore.restore()){const view=currentDialogView();if(view)savedDialogHistory.write(view);}else if(!dialogRestore.pending&&!document.querySelector('dialog[open]'))savedDialogHistory.write(null);
 restoreInterruptedBtDialog();
}
function saveCurrentDialog(){
 bluetoothScope()?.persistRecovery?.();
 const view=currentDialogView();
 if(view){dialogRestore.supersede();savedDialogHistory.write(view);}
 else if(!dialogRestore.pending)savedDialogHistory.write(null);
}
const dialogHistoryObserver=new MutationObserver(records=>{
 for(const {target} of records){
  const id=target.id;if(!durableDialogs.includes(id))continue;
  const prior=dialogOrder.indexOf(id);if(prior>=0)dialogOrder.splice(prior,1);
  if(target.open)dialogOrder.push(id);
 }
 saveCurrentDialog();
});
for(const id of durableDialogs){
 const dialog=$(id);if(dialog.open)dialogOrder.push(id);
 dialogHistoryObserver.observe(dialog,{attributes:true,attributeFilter:['open']});
 dialog.addEventListener('toggle',()=>{if(dialog.open)saveCurrentDialog();},true);
}
window.addEventListener('pagehide',saveCurrentDialog);
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveCurrentDialog();});
// Update the saved parent view as soon as an operation opens or closes,
// including the interrupted-removal flag.
dialogHistoryObserver.observe($('bluetoothSessionDialog'),{attributes:true,attributeFilter:['open']});

// Cold launches, visibility changes, and restored app focus share the same refresh path.
if(!demoMode)void setInstallationPushPaused(!installationEnabled).catch(error=>status('Monitoring preference needs attention: '+error.message));
foregroundMonitoring();
