import test from 'node:test';import assert from 'node:assert/strict';
import {decodeAdvertisedVersion,SENSOR_VERSION_SERVICE,validFirmwareVersion} from '../src/device-versions.js';
test('sensor version response is exact four-byte MCUboot version',()=>{
 const version=new DataView(Uint8Array.of(0,1,14,0).buffer);
 assert.equal(decodeAdvertisedVersion({[SENSOR_VERSION_SERVICE]:version}),'0.1.14');
 assert.equal(decodeAdvertisedVersion(new Map([[SENSOR_VERSION_SERVICE,version]])),'0.1.14');
 assert.equal(decodeAdvertisedVersion({[SENSOR_VERSION_SERVICE]:new Uint8Array(3)}),null);
 assert.equal(decodeAdvertisedVersion({}),null);
 assert.equal(validFirmwareVersion('0.1.14'),true);
 assert.equal(validFirmwareVersion('unknown'),false);
});
