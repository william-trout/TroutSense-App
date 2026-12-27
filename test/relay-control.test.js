import test from 'node:test';
import assert from 'node:assert/strict';
import {createRelayTransport,decodeRelayCapture,relayCommands} from '../src/relay-control.js';
import {hex} from '../src/protocol.js';

test('relay capture includes the actual sequence and matching telemetry',()=>{
 const b=new Uint8Array(340),v=new DataView(b.buffer);
 v.setUint32(0,42,true);b[4]=2;v.setUint16(6,105,true);v.setUint32(296,42,true);
 b[328]=1;v.setUint32(329,42,true);b[333]=3;b[334]=76;v.setUint16(335,2900,true);v.setInt16(337,2345,true);
 const reading=decodeRelayCapture(hex(b));
 assert.equal(reading.filteredMm,105);assert.equal(reading.seq,42);assert.equal(reading.batteryPct,76);assert.equal(reading.telemetryFresh,true);
 assert.throws(()=>decodeRelayCapture(hex(b.subarray(0,339))),/Invalid relay curve count/);
});
function mockCloud(){
 const actions=[];let job;
 const cloud={active:'owner',signedIn:true,async sensorExchange(id,b){actions.push(b);job={id:String(actions.length),state:'done',result:{ok:true}};if(b.action==='control-read')job.result.data=b.payload.characteristic===21?'010f051e':'02';return {jobId:job.id};},async sensorExchangeState(){return {job};}};
 return {cloud,actions};
}
test('power read uses relay commands and closes without a Bluetooth chooser',async()=>{
 const {cloud,actions}=mockCloud(),transport=createRelayTransport({cloud,selectRelay:()=> 'AABBCCDDEEFF',resolveMac:x=>x});
 const p=await transport.readPowerSettings('AA:BB:CC:DD:EE:FF');
 assert.equal(p.radarMinutes,15);assert.equal(p.expanded,true);
 assert.deepEqual(actions.map(x=>x.action),['control-open','control-read','control-read','close']);
 assert.equal(new Set(actions.map(x=>x.session)).size,1);
});
test('failed relay command is reported, without any direct radio fallback',async()=>{
 const {cloud,actions}=mockCloud();cloud.sensorExchangeState=async()=>({job:{id:'1',state:'done',result:{ok:false,code:'BLE_TIMEOUT',message:'Sensor connection window timed out'}}});
 const commands=relayCommands({cloud,relayId:'AABBCCDDEEFF',mac:'AA:BB:CC:DD:EE:FF'});
 await assert.rejects(commands.command('control-open'),/BLE_TIMEOUT/);
 await commands.close();assert.deepEqual(actions.map(x=>x.action),['control-open','close']);
});
