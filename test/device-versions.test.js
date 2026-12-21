import test from 'node:test';import assert from 'node:assert/strict';
import {decodeAdvertisedVersion,SENSOR_VERSION_SERVICE,validFirmwareVersion,fetchSensorCatalog,PUBLIC_SENSOR_CATALOG,LEGACY_SENSOR_CATALOG} from '../src/device-versions.js';
test('sensor version response is exact four-byte MCUboot version',()=>{
 const version=new DataView(Uint8Array.of(0,1,14,0).buffer);
 assert.equal(decodeAdvertisedVersion({[SENSOR_VERSION_SERVICE]:version}),'0.1.14');
 assert.equal(decodeAdvertisedVersion(new Map([[SENSOR_VERSION_SERVICE,version]])),'0.1.14');
 assert.equal(decodeAdvertisedVersion({[SENSOR_VERSION_SERVICE]:new Uint8Array(3)}),null);
 assert.equal(decodeAdvertisedVersion({}),null);
 assert.equal(validFirmwareVersion('0.1.14'),true);
 assert.equal(validFirmwareVersion('unknown'),false);
});

test('native firmware catalog prefers renamed path and falls back to legacy before migration',async()=>{
 const seen=[];const catalog={schema:1,available:true,url:'xm126_bthome_tank.signed.bin'};
 const result=await fetchSensorCatalog({native:true,fetcher:async url=>{
  seen.push(url.href);return url.href===PUBLIC_SENSOR_CATALOG?{ok:false,status:404}:{ok:true,json:async()=>catalog};
 }});
 assert.deepEqual(seen,[PUBLIC_SENSOR_CATALOG,LEGACY_SENSOR_CATALOG]);
 assert.equal(result.url.href,LEGACY_SENSOR_CATALOG);
 assert.equal(new URL(catalog.url,result.url).href,'https://william-trout.github.io/xm126-bthome-tank/firmware/xm126_bthome_tank.signed.bin');
});
test('native prefers renamed catalog after migration; browser uses current deployment',async()=>{
 const seen=[];const fetcher=async url=>{seen.push(url.href);return {ok:true,json:async()=>({available:false})}};
 await fetchSensorCatalog({native:true,fetcher});
 await fetchSensorCatalog({native:false,baseURL:'https://william-trout.github.io/TroutSense-App/',fetcher});
 assert.deepEqual(seen,[PUBLIC_SENSOR_CATALOG,PUBLIC_SENSOR_CATALOG]);
});
test('unavailable catalogs fail explicitly',async()=>{
 await assert.rejects(fetchSensorCatalog({native:true,fetcher:async()=>{throw Error('Offline')}}),/Update catalog unavailable/);
});
