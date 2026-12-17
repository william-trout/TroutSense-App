// Executable simulator for the proposed relay-management contract. No real
// Wi-Fi, local HTTP, firmware bytes or physical device operations.
export const DEMO_NETWORKS=Object.freeze(['Demo RV Wi-Fi','Demo Hotspot']);
export const DEMO_NETWORK=DEMO_NETWORKS[0];
export const DEMO_WIFI_PASSWORD='demo-wifi';
export const RELAY_FACTORY_VERSION='0.1.0';
export const RELAY_AVAILABLE_VERSION='0.1.1';
export const RELAY_MANIFEST=Object.freeze({version:RELAY_AVAILABLE_VERSION,notes:'Virtual relay stability and health-reporting update.'});
export const demoNetworkValid=network=>DEMO_NETWORKS.includes(network);
export const relayUpdateBusy=state=>['queued','downloading','verifying','restarting','checking'].includes(state);
export function checkDemoWiFi(network,password,priorNetwork=''){
 if(!network)return;
 if(!demoNetworkValid(network))throw Object.assign(Error('Select a known simulated Wi-Fi network.'),{field:'relayNetwork'});
 if(network!==priorNetwork&&password!==DEMO_WIFI_PASSWORD)throw Object.assign(Error('Wi-Fi authentication failed. Previous network settings were retained.'),{field:'relayWifiPassword'});
}
export class VirtualRelay{
 constructor(now){
  this.bootAt=now;this.firmwareVersion=RELAY_FACTORY_VERSION;this.network='';
  this.sensorReception=new Map();this.sensorBlocked=new Set();this.lastUpload=null;
  this.lastCloudContact=null;this.queueCount=0;this.update={state:'idle',progress:0,target:null,jobId:null,message:''};
  this.failNext='none';this.lastStep=null;this.manualRestartAt=null;
 }
 get busy(){return relayUpdateBusy(this.update.state);}
 get restarting(){return this.update.state==='restarting'||this.manualRestartAt!==null;}
 setNetwork(network){this.network=network;}
 receive(sensorMac,reading){if(!this.sensorBlocked.has(sensorMac))this.sensorReception.set(sensorMac,{observedAt:reading.observedAt,rssi:reading.rssi??null});}
 startUpdate({version,jobId=null},now){
  if(this.busy||this.restarting)throw Error('A relay update or restart is already running.');
  if(version!==RELAY_AVAILABLE_VERSION||version===this.firmwareVersion)throw Error('No newer supported relay firmware is available.');
  this.update={state:'downloading',progress:10,target:version,jobId,message:'Downloading firmware…'};
  this.previousVersion=this.firmwareVersion;this.updateFailure=this.failNext;this.failNext='none';this.lastStep=now;
 }
 tick(now,online){
  if(this.manualRestartAt!==null&&now>this.manualRestartAt){this.bootAt=now;this.manualRestartAt=null;}
  if(!this.busy||now===this.lastStep)return;
  this.lastStep=now;
  const u=this.update;
  if(u.state==='downloading'){
   if(!online){u.message='Download paused — waiting for Wi-Fi.';return;}
   u.progress=Math.min(75,u.progress+35);u.message='Downloading firmware…';
   if(u.progress>=75){u.state='verifying';u.message='Verifying image…';}
  }else if(u.state==='verifying'){
   if(this.updateFailure==='verification'){u.state='failed';u.message='Image verification failed. Installed firmware unchanged.';return;}
   u.state='restarting';u.progress=90;u.message='Restarting relay…';
  }else if(u.state==='restarting'){
   this.bootAt=now;
   if(this.updateFailure==='boot'){this.firmwareVersion=this.previousVersion;u.state='rolledBack';u.message='New firmware failed self-test. Previous version restored.';return;}
   this.firmwareVersion=u.target;u.state='checking';u.progress=95;u.message='Checking firmware, Wi-Fi and sensor service…';
  }else if(u.state==='checking'){
   if(!online){u.message='Waiting for Wi-Fi reconnect before confirmation.';return;}
   u.state='confirmed';u.progress=100;u.message='Firmware installed and confirmed.';
  }
 }
 restart(now){if(this.busy||this.restarting)throw Error('Wait for the firmware update or restart to finish.');this.manualRestartAt=now;this.sensorReception.clear();}
 health(now,connected,queueCount=0){
  return {observedAt:now,firmwareVersion:this.firmwareVersion,uptimeSeconds:Math.max(0,Math.floor((now-this.bootAt)/1000)),
   network:this.network,wifiConnected:!!connected&&!this.restarting,wifiRssi:connected&&!this.restarting?-51:null,
   lastUpload:this.lastUpload,lastCloudContact:this.lastCloudContact,queuedReadings:queueCount,
   sensors:Object.fromEntries(this.sensorReception),update:{...this.update}};
 }
}
