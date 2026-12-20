import test from 'node:test';import assert from 'node:assert/strict';import {DISCOVERY_WAIT_MS,scanStatus,liveMonitoringStatus} from '../src/scan-status.js';
const s={active:true,starting:false,startedAt:1000,rawCount:0,qualifiedCount:0,now:1000+DISCOVERY_WAIT_MS};
test('scan lifecycle and empty results',()=>{assert.equal(scanStatus({...s,active:false,startedAt:0}).title,'Bluetooth Scan Not Started');assert.equal(scanStatus({...s,starting:true}).title,'Waiting for Bluetooth Permission');assert.match(scanStatus({...s,now:2000}).title,/Searching/);assert.equal(scanStatus(s).title,'No Qualified Devices Found Yet');assert.match(scanStatus({...s,rawCount:2}).detail,/Other Bluetooth/);assert.equal(scanStatus({...s,qualifiedCount:1}).title,'1 Qualified Device Found');assert.equal(scanStatus({...s,active:false}).title,'Bluetooth Scan Stopped');});

test('active live monitoring is green at every reading freshness; inactive is warning',()=>{
 for(const age of [null,0,20,21,60]){
  const status=liveMonitoringStatus({active:true,starting:false,age,wanted:true});
  assert.match(status.label,/Bluetooth Monitoring Active/);
  assert.equal(status.warn,false);
 }
 assert.equal(liveMonitoringStatus({active:false,starting:false,age:null,wanted:true}).warn,true);
 assert.equal(liveMonitoringStatus({active:true,age:60}).label,'Bluetooth Monitoring Active · No Recent Readings');
});

test('discovery waits a full advertising cycle plus margin, and keeps listening',()=>{
 for(const elapsed of [0,10000,60000,74000]){
  const result=scanStatus({...s,now:s.startedAt+elapsed});
  assert.match(result.title,/Searching/);
  assert.match(result.detail,new RegExp(String(Math.ceil((DISCOVERY_WAIT_MS-elapsed)/1000))+' seconds'));
 }
 assert.match(scanStatus({...s,now:s.startedAt+75000}).detail,/Scanning continues/);
 assert.match(scanStatus({...s,now:s.startedAt+90000,qualifiedCount:1}).title,/1 Qualified Device Found/);
});
