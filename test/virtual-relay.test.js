import test from 'node:test';
import assert from 'node:assert/strict';
import {VirtualRelay,checkDemoWiFi,DEMO_NETWORKS,DEMO_WIFI_PASSWORD,RELAY_AVAILABLE_VERSION,RELAY_FACTORY_VERSION} from '../src/virtual-relay.js';
import {DemoHardware,DEMO_RELAY_ID,DEMO_SENSORS,DEMO_NETWORK} from '../src/demo-hardware.js';
import {DemoCloud,DEFAULT_CLOUD_URL,DEMO_CLAIM_CODE} from '../src/demo-cloud.js';
import {MockCloudApi,API_PREFIX} from '../src/mock-cloud-api.js';
const start=100000;
test('Wi-Fi reconfiguration validates new network without changing existing selection',()=>{
 assert.doesNotThrow(()=>checkDemoWiFi(DEMO_NETWORKS[0],'',DEMO_NETWORKS[0]));
 assert.throws(()=>checkDemoWiFi(DEMO_NETWORKS[1],'wrong',DEMO_NETWORKS[0]),/authentication failed/);
 assert.doesNotThrow(()=>checkDemoWiFi(DEMO_NETWORKS[1],DEMO_WIFI_PASSWORD,DEMO_NETWORKS[0]));
 assert.throws(()=>checkDemoWiFi('Unknown',DEMO_WIFI_PASSWORD),/known simulated/);
});
test('virtual firmware pauses download without Wi-Fi, verifies, reboots and confirms',()=>{
 const r=new VirtualRelay(start);r.setNetwork(DEMO_NETWORK);
 r.startUpdate({version:RELAY_AVAILABLE_VERSION,jobId:'test'},start);
 r.tick(start+1,false);assert.equal(r.update.progress,10);
 r.tick(start+2,true);r.tick(start+3,true);assert.equal(r.update.state,'verifying');
 r.tick(start+4,true);assert.equal(r.restarting,true);assert.equal(r.health(start+4,true).wifiConnected,false);
 r.tick(start+5,true);assert.equal(r.firmwareVersion,RELAY_AVAILABLE_VERSION);assert.equal(r.update.state,'checking');
 r.tick(start+6,false);assert.equal(r.update.state,'checking');
 r.tick(start+7,true);assert.equal(r.update.state,'confirmed');assert.equal(r.update.progress,100);
 assert.equal(r.network,DEMO_NETWORK);assert.equal(r.update.jobId,'test');
});
test('image verification failure or failed boot preserves the previous firmware',()=>{
 for(const failure of ['verification','boot']){
  const r=new VirtualRelay(start);r.failNext=failure;r.startUpdate({version:RELAY_AVAILABLE_VERSION},start);
  for(let i=1;i<=6;i++)r.tick(start+i,true);
  assert.equal(r.firmwareVersion,RELAY_FACTORY_VERSION);
  assert.equal(r.update.state,failure==='verification'?'failed':'rolledBack');
  assert.equal(r.failNext,'none');
  r.startUpdate({version:RELAY_AVAILABLE_VERSION},start+7);
  for(let i=8;i<=13;i++)r.tick(start+i,true);
  assert.equal(r.update.state,'confirmed');
 }
});
test('individual relay sensor reception can fail independently of Wi-Fi and phone Bluetooth',()=>{
 const d=new DemoHardware(start),relay={id:DEMO_RELAY_ID,network:DEMO_NETWORK,provisioned:true,tankIds:['a','b']};
 const macs={a:DEMO_SENSORS[0].mac,b:DEMO_SENSORS[1].mac};d.relayOnline=true;
 d.relayDeliveries([relay],macs);
 const first=d.relay.sensorReception.get(macs.a).observedAt;
 d.relay.sensorBlocked.add(macs.a);d.advance();
 assert.deepEqual(d.relayDeliveries([relay],macs).map(x=>x.tankId),['b']);
 assert.equal(d.relay.sensorReception.get(macs.a).observedAt,first);
 assert.equal(d.relay.sensorReception.get(macs.b).observedAt,d.now);
 d.relay.sensorBlocked.delete(macs.a);d.advance();assert.equal(d.relayDeliveries([relay],macs).length,2);
 d.relay.restart(d.now);d.advance();d.relay.tick(d.now,true);assert.equal(d.relay.restarting,false);assert.equal(d.relay.health(d.now,true).uptimeSeconds,0);
});
test('cloud command is owner-scoped; device reports health and picks up a queued remote update',async()=>{
 const api=new MockCloudApi(),c=new DemoCloud(api);
 await c.provision(DEFAULT_CLOUD_URL,'owner','demo-password',DEMO_RELAY_ID,DEMO_CLAIM_CODE,'fixture@example.invalid');
 const r=new VirtualRelay(start);r.setNetwork(DEMO_NETWORK);
 c.reportRelayHealth(DEMO_RELAY_ID,r.health(start,true),start);c.refreshRelays();
 assert.equal(c.relayState(DEMO_RELAY_ID).health.firmwareVersion,RELAY_FACTORY_VERSION);
 assert.equal(c.checkRelayFirmware().version,RELAY_AVAILABLE_VERSION);
 const job=c.queueRelayUpdate(DEMO_RELAY_ID,RELAY_AVAILABLE_VERSION);assert.equal(job.state,'queued');
 assert.throws(()=>c.queueRelayUpdate(DEMO_RELAY_ID,RELAY_AVAILABLE_VERSION),/already running/);
 c.signOut();
 const result=c.reportRelayHealth(DEMO_RELAY_ID,r.health(start,true),start);
 assert.equal(result.command.id,job.id);
 r.startUpdate({version:result.command.version,jobId:result.command.id},start);
 for(let i=1;i<=5;i++){r.tick(start+i,true);if(!r.restarting)c.reportRelayHealth(DEMO_RELAY_ID,r.health(start+i,true),start+i);}
 await c.authenticate(DEFAULT_CLOUD_URL,'owner','demo-password',false);c.refreshRelays();
 assert.equal(c.relayState(DEMO_RELAY_ID).health.firmwareVersion,RELAY_AVAILABLE_VERSION);
 assert.equal(c.relayState(DEMO_RELAY_ID).job.state,'confirmed');
 await c.authenticate(DEFAULT_CLOUD_URL,'other','demo-password',true,null,'fixture@example.invalid');c.refreshRelays();
 assert.equal(c.relayState(DEMO_RELAY_ID),null);
 assert.throws(()=>c.queueRelayUpdate(DEMO_RELAY_ID,RELAY_AVAILABLE_VERSION),/another account/);
 const path=API_PREFIX+'/relays/'+DEMO_RELAY_ID+'/health';
 assert.equal(api.request({url:DEFAULT_CLOUD_URL,method:'POST',path,body:{health:r.health(start,true)},now:start}).status,401);
});
