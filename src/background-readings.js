import {sensorAdvertisement} from './sensor-advertisement.js';
// Cached native readings are display data. The Android alert engine already
// received these samples, so never feed hydration back into the alert evaluator.
export function mergeBackgroundReadings(readings,tanks,tankMacs,rows){
 const direct=new Set(tanks.map(t=>t.id));let changed=false;
 for(const row of Array.isArray(rows)?rows:[]){
  if(!row||!direct.has(row.tankId)||!tankMacs[row.tankId]||
    String(tankMacs[row.tankId]).toUpperCase()!==row.sensorMac||
    !Number.isSafeInteger(row.observedAt)||row.observedAt<=0||
    row.observedAt<=(readings[row.tankId]?.observedAt??0)||
    !/^(?:[a-f0-9]{2}){1,32}$/i.test(row.fingerprint??''))continue;
  const bytes=Uint8Array.from(row.fingerprint.match(/../g),v=>parseInt(v,16));
  const decoded=sensorAdvertisement({bytes,now:row.observedAt,rssi:row.rssi});
  if(!decoded?.reading)continue;
  readings[row.tankId]={...decoded.reading,source:'Bluetooth'};changed=true;
 }
 return changed;
}
