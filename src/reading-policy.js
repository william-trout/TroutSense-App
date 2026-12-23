// On-demand measurements carry no BTHome packet ID. Cloud uploads give them
// a separate idempotent fingerprint and preserve the last reported telemetry.
export function newestReading(local,cloud,preferLocal=false){
 if(!local)return cloud;if(!cloud)return local;
 return local.observedAt>cloud.observedAt||local.observedAt===cloud.observedAt&&(preferLocal||local.onDemand)?local:cloud;
}
export function onDemandReading(batch,prior,now,simulated=false){
 if(!batch||!Number.isSafeInteger(batch.seq)||batch.seq<=0||!Number.isFinite(batch.filteredMm)||batch.filteredMm<=0||batch.filteredMm>=65535)throw Error('The sensor did not return a valid fresh radar reading. Check its placement and try again.');
 const at=Number.isFinite(batch.ts)?batch.ts:now;
 if(at<=0||at>now+5000)throw Error('Invalid measurement time.');
 if(prior&&prior.observedAt>at)return prior;
 const telemetry={};
 const fresh=batch.telemetryFresh===true&&['batteryPct','temperatureC','voltageV'].every(key=>Number.isFinite(batch[key]));
 const sample=fresh?batch:prior;
 for(const key of ['batteryPct','temperatureC','voltageV'])if(Number.isFinite(sample?.[key]))telemetry[key]=sample[key];
 if(fresh)telemetry.telemetryFresh=true;
 return {...telemetry,distanceMm:batch.filteredMm,observedAt:at,onDemand:true,source:simulated?'Bluetooth (Simulated Read Now)':'Bluetooth (Read Now)'};
}
export function nativeReadingConfig(tanks,macs,aliases,{monitor=true,notifications=false,covered=()=>false,cloud=()=>null}={}){
 return monitor?tanks.filter(t=>macs[t.id]&&(!covered(t)||cloud(t))).map(t=>({id:t.id,name:t.name,sensorMac:macs[t.id],radioAddress:aliases[t.id]??'',fullMm:t.fullMm,emptyMm:t.emptyMm,...(cloud(t)?{radarMinutes:t.radarMinutes??15,...cloud(t)}:{}),alert:{...t.alert,enabled:notifications&&!covered(t)&&t.alert.enabled}})):[];
}
export function pendingRelayCloudStatus(relay,{available,signedIn,owned=false,monitoring=false}){
 if(!available)return 'Cloud: Unavailable in this deployment';
 if(!signedIn&&monitoring)return 'Cloud: Awaiting Cloud Refresh';
 if(!signedIn)return relay.cloudCredentialReady?'Cloud: Sign in to view readings':'Cloud: Sign in to check registration';
 if(owned)return 'Cloud: Registered · Awaiting Cloud Refresh';
 return relay.cloudCredentialReady?'Cloud: Check account or refresh Cloud settings':'Cloud: Setup Pending · Finish Provision Relay';
}

export function readNowCountdown(deadline,now=Date.now()){
 const seconds=Math.max(0,Math.ceil((deadline-now)/1000));
 return seconds?Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Finishing current Bluetooth operation…';
}
