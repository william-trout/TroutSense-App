import {DEFAULT_POWER,validPower} from './power-settings.js';
import {decodeBTHome,hex,configBytes} from './protocol.js';
import {defaults,encodeDetector,tankRangeConfig} from './detector.js';
import {DEMO_MINUTES_PER_STEP} from './demo.js';
import {MINUTE} from './model.js';
import {VirtualRelay,DEMO_NETWORK,demoNetworkValid} from './virtual-relay.js';
export {DEMO_NETWORK};

// Locally administered addresses; no overlap with real device handles.
export const DEMO_SENSORS=Object.freeze([
 Object.freeze({id:'demo-sensor-1',mac:'02:00:00:00:00:01',name:'Fresh Water',initial:34,direction:'under',step:4,battery:96,temp:23.5,rssi:-48}),
 Object.freeze({id:'demo-sensor-2',mac:'02:00:00:00:00:02',name:'Gray Water',initial:64,direction:'over',step:5,battery:83,temp:25.8,rssi:-58}),
 Object.freeze({id:'demo-sensor-3',mac:'02:00:00:00:00:03',name:'Black Water',initial:60,direction:'over',step:6,battery:71,temp:27.2,rssi:-65})
]);
export const DEMO_RELAY_ID='020000000010';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function samplePercent(s,step){
 const span=100,hold=s.step*8,offset=s.direction==='under'?100-s.initial:s.initial;
 const phase=(offset+step*s.step)%(2*(span+hold));
 const rising=phase<=span?phase:phase<=span+hold?span:phase<=2*span+hold?2*span+hold-phase:0;
 return s.direction==='under'?100-rising:rising;
}
export function demoAdvertisement(s,step,now){
 const mm=Math.round(330-300*samplePercent(s,step)/100);
 const battery=Math.max(5,s.battery-Math.floor(step/12));
 const temp=Math.round((s.temp+Math.sin(step/5+s.step)*1.2)*100);
 const voltage=Math.round(Math.max(2.7,3.12-Math.floor(step/12)*.005-(100-s.battery)*.002)*1000);
 const a=new Uint8Array(19),d=new DataView(a.buffer);
 a.set([0x40,0,step%256,1,battery,2]);d.setInt16(6,temp,true);
 a[8]=12;d.setUint16(9,voltage,true);a[11]=64;d.setUint16(12,mm,true);
 a[14]=85;d.setUint32(15,0,true);
 return {id:s.id,name:'XM126 - '+s.mac,simulated:true,reading:{...decodeBTHome(a),fingerprint:hex(a),observedAt:now,rssi:s.rssi}};
}
export class DemoHardware{
 native=true; // Use the app's in-page device selector instead of opening a real OS chooser.
 constructor(now=Date.now(),{relayId=DEMO_RELAY_ID,realClock=false}={}){
  this.relayId=relayId;this.realClock=realClock;
  this.start=now;this.now=now;this.step=0;this.active=false;this.phoneInRange=true;this.phonePaused=false;this.relayOnline=false;
  this.relay=new VirtualRelay(now);this.events=[];this.queue=new Map();this.delivered=new Map();this.configs=new Map();this.powerSettings=new Map();this.diagnosticSequence=0;
 }
 capabilities(){return {native:true,secure:true,bluetooth:true,direct:true,pair:true};}
 isScanning(){return this.active;}
 async scan(cb,onRaw=()=>{}){this.cb=cb;this.onRaw=onRaw;this.active=true;this.emit();}
 async stop(){this.active=false;this.cb=null;this.onRaw=null;}
 emit({manual=false}={}){
  if(!this.active||!this.phoneInRange)return;
  for(const s of DEMO_SENSORS){this.onRaw?.(s.id);const frame=demoAdvertisement(s,this.step,this.now);if(this.phonePaused&&!manual)delete frame.reading;this.cb?.(frame);}
  this.onRaw?.(this.relayId);this.cb?.({id:this.relayId,kind:'relay',name:'TankRelay-'+this.relayId,rssi:-43,simulated:true});
 }
 advance({manual=false,steps=1,emit=true}={}){this.step+=steps;this.now=this.realClock?Date.now():this.now+steps*DEMO_MINUTES_PER_STEP*MINUTE;if(emit)this.emit({manual});}
 sensor(id){const s=DEMO_SENSORS.find(x=>x.id===id);if(!s)throw Error('Unknown virtual sensor');if(!this.phoneInRange)throw Error('Simulated phone is out of Bluetooth range');return s;}
 async readPowerSettings(id){this.sensor(id);return {...(this.powerSettings.get(id)??DEFAULT_POWER),expanded:true};}
 async writePowerSettings(id,p){this.sensor(id);if(!validPower(p))throw Error('Invalid power settings.');this.powerSettings.set(id,{...p});return {...p};}
 async readDetector(id){this.sensor(id);return this.configs.get(id)??{activeConfig:encodeDetector(defaults),state:0,revision:0};}
 async applyDetector(id,config,onStatus=()=>{}){
  configBytes(config);const prior=await this.readDetector(id);const r={activeConfig:config.toLowerCase(),state:0,revision:prior.revision+1};
  this.configs.set(id,r);onStatus(r);return r;
 }
 async restoreSensor(id,mac,power,emptyMm,onStatus,detectorConfig){
  const settings=power?{...await this.writePowerSettings(id,power),expanded:true}:null;
  const before=await this.readDetector(id);
  const config=emptyMm?tankRangeConfig(detectorConfig??before.activeConfig,emptyMm):detectorConfig;
  const radar=config?await this.applyDetector(id,config):null;
  return {settings,radar,authorized:false};
 }
 async capture(id,{count=10,includeCurve=false,allCurves=false,includeTelemetry=false,onBatch=()=>{},cancelled=()=>false,onStatus=()=>{}}={}){
  const s=this.sensor(id),cfg=await this.readDetector(id);let n=0;
  onStatus('Connected. Requesting fresh radar measurements…',{phase:'measurement',deadline:Date.now()+60000});
  while(n<count&&!cancelled()){
   await sleep(70);if(cancelled())break;
   const mm=Math.round(demoAdvertisement(s,this.step,this.now).reading.distanceMm+Math.sin(n)*1.5),seq=++this.diagnosticSequence;
   const batch={seq,filteredMm:mm,config:cfg.activeConfig,...cfg,ts:this.now,
    frames:Array.from({length:6},(_,i)=>({flags:0,peaks:[{mm:mm+(i-3)*.2,db:-14-i*.1,selected:true},{mm:mm+50,db:-26,selected:false}]}))};
   if(includeTelemetry){const {batteryPct,voltageV,temperatureC}=demoAdvertisement(s,this.step,this.now).reading;Object.assign(batch,{batteryPct,voltageV,temperatureC,telemetryFresh:true});}
   if(includeCurve)batch.curve={seq,flags:0,matchesSnapshot:true,points:Array.from({length:25},(_,i)=>({mm:mm-48+i*4,magnitude:Math.round(200+1500*Math.exp(-((i-12)**2)/6)),subsweep:0,profile:1}))};
   if(includeCurve&&allCurves){
    batch.curves=Array.from({length:6},(_,frame)=>({...batch.curve,frame,format:2,points:batch.curve.points.map(p=>({...p,magnitude:p.magnitude+frame}))}));
    batch.curve=batch.curves.at(-1);
   }
   await onBatch(batch,++n);
  }
  return {count:n,stopped:cancelled(),timedOut:false};
 }
 // The virtual relay reads independently of phone scan state. Buffer only the latest
 // reading per assigned tank while offline; never route unassigned or removed devices.
 relayDeliveries(relays,tankMacs){
  const provisioned=relays.find(r=>r.id===this.relayId&&r.provisioned&&demoNetworkValid(r.network));
  if(!provisioned)this.relayOnline=false;
  const allowed=new Map();
  for(const id of provisioned?.tankIds??[]){const sensor=DEMO_SENSORS.find(s=>s.mac===tankMacs[id]);if(sensor)allowed.set(id,sensor);}
  for(const id of this.queue.keys())if(!allowed.has(id))this.queue.delete(id);
  for(const id of this.delivered.keys())if(!allowed.has(id))this.delivered.delete(id);
  for(const [id,s] of allowed){
   if(this.relay.restarting||this.relay.sensorBlocked.has(s.mac))continue;
   const reading=demoAdvertisement(s,this.step,this.now).reading;
   this.relay.receive(s.mac,reading);
   if(this.delivered.get(id)!==reading.observedAt)this.queue.set(id,{tankId:id,reading,relayId:this.relayId});
  }
  if(!this.relayOnline||this.relay.restarting)return [];
  const deliveries=[...this.queue.values()];
  this.queue.clear();for(const item of deliveries)this.delivered.set(item.tankId,item.reading.observedAt);
  return deliveries;
 }
 async notificationsPermission(){return false;}
 async notify(){return false;}
 async pairDiagnostics(){throw Error('Choose a virtual sensor in Diagnostics.');}
 async pairFirmware(){throw Error('Firmware flashing is disabled for virtual devices.');}
 async firmwareSession(){throw Error('Firmware flashing is disabled for virtual devices.');}
 async settings(){throw Error('No real Bluetooth permissions are needed in Demo Mode.');}
}
