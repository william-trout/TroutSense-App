import test from 'node:test';import assert from 'node:assert/strict';import {scanStatus,liveMonitoringStatus} from '../src/scan-status.js';
const s={active:true,starting:false,startedAt:1000,rawCount:0,qualifiedCount:0,now:11000};
test('scan lifecycle and empty results',()=>{assert.equal(scanStatus({...s,active:false,startedAt:0}).title,'Bluetooth Scan Not Started');assert.equal(scanStatus({...s,starting:true}).title,'Waiting for Bluetooth Permission');assert.match(scanStatus({...s,now:2000}).title,/Searching/);assert.equal(scanStatus(s).title,'No Qualified Devices Found');assert.match(scanStatus({...s,rawCount:2}).detail,/Other Bluetooth/);assert.equal(scanStatus({...s,qualifiedCount:1}).title,'1 Qualified Device Found');assert.equal(scanStatus({...s,active:false}).title,'Bluetooth Scan Stopped');});

test('active live monitoring is green at every reading freshness; inactive is warning',()=>{
 for(const age of [null,0,20,21,60]){
  const status=liveMonitoringStatus({active:true,starting:false,age,wanted:true});
  assert.match(status.label,/Bluetooth Monitoring Active/);
  assert.equal(status.warn,false);
 }
 assert.equal(liveMonitoringStatus({active:false,starting:false,age:null,wanted:true}).warn,true);
 assert.equal(liveMonitoringStatus({active:true,age:60}).label,'Bluetooth Monitoring Active · No Recent Readings');
});
