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
// Prefer the permanent renamed Pages path, but keep the current site usable
// throughout the migration. Firmware binary URLs resolve against the catalog that succeeded.
export const PUBLIC_SENSOR_CATALOG='https://william-trout.github.io/TroutSense-App/firmware/manifest.json';
export const LEGACY_SENSOR_CATALOG='https://william-trout.github.io/xm126-bthome-tank/firmware/manifest.json';
export async function fetchSensorCatalog({native=false,baseURL,fetcher=fetch}={}){
 const candidates=native?[PUBLIC_SENSOR_CATALOG,LEGACY_SENSOR_CATALOG]:[new URL('./firmware/manifest.json',baseURL).href];
 let lastError;
 for(const candidate of candidates){
  try{
   const url=new URL(candidate);
   const res=await fetcher(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!res.ok)throw Error('Catalog HTTP '+res.status);
   const catalog=await res.json();
   if(!catalog||typeof catalog!=='object'||Array.isArray(catalog))throw Error('Invalid update catalog');
   return {url,catalog};
  }catch(e){lastError=e;}
 }
 throw Error('Update catalog unavailable',{cause:lastError});
}

// Release metadata is public; the Cloud still authorizes each install separately.
export async function fetchRelayCatalog(cloudUrl,fetcher=fetch){
 const res=await fetcher(new URL('/api/v1/firmware/relay',cloudUrl).href,{credentials:'omit',cache:'no-store',redirect:'error'});
 if(!res.ok)throw Error('Relay update catalog unavailable (HTTP '+res.status+').');
 const data=await res.json();
 if(data?.manifest===null)return null;
 const m=data?.manifest;
 if(!validFirmwareVersion(m?.version)||!Number.isSafeInteger(m.size)||m.size<=0)throw Error('Invalid relay update catalog.');
 return {version:m.version,size:m.size};
}
