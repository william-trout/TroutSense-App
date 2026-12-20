import {decodeBTHome,hex} from './protocol.js';
import {sensorMac} from './sensor-identity.js';

// An XM126 measurement may omit its local name between connectable windows.
// Accept the strictly validated XM126 telemetry format without requiring a
// prior named packet, but never classify arbitrary BTHome packets as sensors.
export function sensorAdvertisement({names=[],bytes=null,rssi=null,now=Date.now()}){
 const name=names.find(n=>sensorMac(n))||names.find(n=>/^XM126(?:\b|$)/i.test(n??''))||'';
 let reading=null;
 if(bytes){try{reading={...decodeBTHome(bytes),fingerprint:hex(bytes),observedAt:now,rssi};}catch{return null;}}
 if(!name&&!reading)return null;
 return {name:name||'XM126',reading};
}
