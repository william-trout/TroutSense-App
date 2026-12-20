import {view} from './protocol.js';
export const SENSOR_VERSION_SERVICE='c9c9b3ec-1cee-4f9e-b62c-9d8f6a1b6f22';
export function decodeAdvertisedVersion(serviceData){
 const entries=typeof serviceData?.entries==='function'?[...serviceData.entries()]:Object.entries(serviceData??{});
 const value=entries.find(([uuid])=>String(uuid).toLowerCase()===SENSOR_VERSION_SERVICE)?.[1];
 if(!value)return null;
 try{
  const d=view(value);if(d.byteLength!==4)return null;
  return [d.getUint8(0),d.getUint8(1),d.getUint16(2,true)].join('.');
 }catch{return null;}
}
export const validFirmwareVersion=v=>typeof v==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,5}$/.test(v);
export const PUBLIC_SENSOR_CATALOG='https://william-trout.github.io/xm126-bthome-tank/firmware/manifest.json';
