import assert from 'node:assert/strict';
import {pbkdf2Sync,createHmac,createDecipheriv,createECDH,createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
const base='http://127.0.0.1:4191/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4191','--strictPort'],{stdio:'inherit'});
const code='BCDF-GHJK',id='1CDBD4401234',nonce='0123456789abcdef0123456789abcdef';
const key=pbkdf2Sync(code.replace('-',''),'TroutSense relay hotspot v1',120000,32,'sha256');
const mac=s=>createHmac('sha256',key).update(s).digest();
const ticket='TS1.'+id+'.'+nonce+'.'+mac('TroutSense hotspot ticket v1|'+id+'|'+nonce).toString('hex');
const origin='https://tank-monitor.trout-william-p.workers.dev',token='a'.repeat(64);
const account={id:'hotspot-test',name:'hotspot-test',url:origin,email:'test@example.test',relayIds:[],alerts:{enablePush:false,enableEmail:false}};
let relay=null,browser,configTanks=null,revision=0,job=null,jobCount=0,buttonStatus=0,configUnavailable=true,sensorClaimed=false,failAssignment=true,nearbyCalls=0,diagnosticStarts=0;
const sensorCode='MNPR-STVW';
const sensorMac='AA:BB:CC:DD:EE:FF',sensor=createECDH('prime256v1');sensor.generateKeys();
const diagnosticSample=n=>{const b=Buffer.alloc(330);b[4]=2;b.writeUInt32LE(n,0);b.writeUInt32LE(n,296);return {data:b.toString('hex'),observedAt:Date.now()};};
const settingsResponse=payload=>{assert.equal(payload.mode,'apply-range');assert.equal(payload.emptyMm,254);const b=Buffer.alloc(42);b[0]=2;const d=b.subarray(6,34);d.writeUInt16LE(30,0);d.writeUInt16LE(Math.ceil(payload.emptyMm+50.8),2);d.writeUInt16LE(1,4);d.set([1,1,3,1,0],6);d.writeInt16LE(3500,12);d.writeUInt16LE(1000,14);d.writeUInt16LE(100,16);d.writeUInt16LE(50,20);d.writeUInt16LE(1,26);return b.toString('hex');};
const sensorNonce='12'.repeat(16),sensorStatus=active=>'01'+sensorNonce+sensor.getPublicKey('hex')+(active?sensorNonce:'00'.repeat(16))+'00000000';
try{
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({headless:true,...(process.env.DEMO_CHROMIUM?{executablePath:process.env.DEMO_CHROMIUM,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const requests=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{Object.defineProperty(navigator,'bluetooth',{value:undefined,configurable:true});});
 await page.route(origin+'/api/v1/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1',''),m=req.method();
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'};
  if(m==='OPTIONS'){await route.fulfill({status:204,headers});return;}
  requests.push(m+' '+path);
  let data;
  if(path==='/relay-account'&&m==='POST')data={sessionToken:'c'.repeat(64),account};
  else if(path==='/relay-discovery'&&m==='GET')data={relays:[{relayId:id,name:'TroutSense Relay · 1234',claimMode:'automatic'}]};
  else if(path==='/relay-discovery'&&m==='POST'){
   const b=req.postDataJSON();if(b.action==='request'){assert.equal(b.relayId,id);if(b.ownershipCode!=='BCDFGHJK'){await route.fulfill({status:403,headers,json:{error:{code:'INVALID_OWNERSHIP_CODE',message:'Invalid ownership code'}}});return;}data={requestId:'a'.repeat(32)};}
   else if(b.action==='status')data={status:++buttonStatus===1?'ready':'confirmed'};
   else data={status:'cancelled'};
  }
  else if(path==='/relay-claims'&&m==='POST'){
   const body=req.postDataJSON();assert.equal(body.relayId,id);assert.equal(body.ownershipCode,'BCDFGHJK');assert.equal(body.physical,true);assert.equal(body.buttonClaim,'a'.repeat(32));assert.equal(body.pairingCode,undefined);
   account.relayIds=[id];relay={relayId:id,name:'My Relay',claimedAt:Date.now(),tankIds:[],health:null,lastSeen:null};
   data={account,claim:{relayId:id,networkPaired:true}};
  }else if(path==='/relays/'+id+'/nearby'&&m==='GET')data={observedAt:Date.now(),sensors:++nearbyCalls===1?[]:[{sensorMac:'AA:BB:CC:DD:EE:FF',rssi:-35,observedAt:Date.now()}]};
  else if(path==='/relays'&&m==='GET')data={relays:relay?[relay]:[]};
  else if(path==='/configuration'&&m==='GET'){if(configUnavailable){await route.fulfill({status:503,headers,json:{error:{message:'Tank configuration temporarily unavailable'}}});return;}data={revision,tanks:configTanks};}
  else if(path==='/configuration'&&m==='PUT'){configTanks=req.postDataJSON().tanks;revision++;data={ok:true,revision};}
  else if(path==='/relays/'+id+'/configuration'&&m==='PUT'){if(failAssignment){failAssignment=false;await route.fulfill({status:503,headers,json:{error:{message:'Temporary assignment error'}}});return;}relay.tankIds=req.postDataJSON().tanks.map(t=>t.id);data={ok:true};}
  else if(path==='/relays/'+id+'/sensor-exchange'&&m==='POST'){const body=req.postDataJSON();assert.equal(body.sensorMac,sensorMac);if(body.action==='control-diagnostic'){diagnosticStarts++;job={id:'diagnostic-batch',action:body.action,session:body.session,sensorMac:sensorMac.replaceAll(':',''),state:'pending',result:{samples:[diagnosticSample(1)],code:'MEASURE'}};}else job={id:'job-'+(++jobCount),state:'done',result:{ok:true,...(body.action==='close'?{}:{data:body.action==='control-settings'?settingsResponse(body.payload):sensorStatus(body.action==='exchange')})}};if(body.action==='exchange')assert.equal(body.chunks.length,8);data={jobId:job.id};}
  else if(path==='/relays/'+id+'/sensor-exchange'&&m==='GET')data={job};
  else if(path==='/sensor-ownership/check'&&m==='POST'){if(req.postDataJSON().ownershipCode!==sensorCode.replace('-','')){await route.fulfill({status:403,headers,json:{error:{code:'INVALID_SENSOR_OWNERSHIP',message:'Invalid sensor ownership code'}}});return;}data={ok:true};}
  else if(path==='/sensor-ownership/claim'&&m==='POST'){assert.equal(req.postDataJSON().sensorMac.replaceAll(':',''),sensorMac.replaceAll(':',''));assert.equal(req.postDataJSON().ownershipCode,sensorCode.replace('-',''));sensorClaimed=true;data={signature:'ab'.repeat(64)};}
  else if(path==='/sensor-ownership/link'&&m==='POST')data={owned:sensorClaimed};
  else if(path==='/readings/latest'&&m==='GET')data={readings:{},alertStates:{}};
  else if(path==='/monitoring'&&m==='POST')data={monitorToken:'b'.repeat(64),accountId:account.id};
  else if(path==='/monitoring'&&m==='GET')data={accountId:account.id,configuration:{revision,tanks:configTanks??[]},readings:{},alertStates:{},relays:configUnavailable?[]:relay?[relay]:[]};
  else if(path==='/sessions/current'&&m==='GET')data={account};
  else if(path==='/sessions'&&m==='POST')data={sessionToken:'c'.repeat(64),account};
  else if(path==='/sessions/current'&&m==='DELETE')data={ok:true};
  else if(path==='/device-versions'&&m==='POST')data={ok:true};
  else if(path==='/notifications/events'&&m==='GET')data={events:[]};
  else {await route.fulfill({status:403,headers,json:{error:{message:'Unexpected test request'}}});return;}
  await route.fulfill({status:200,headers,json:data});
 });
 await page.goto(base);
 assert.equal(await page.locator('#phoneSensorDiscovery').isVisible(),true);
 assert.equal(await page.locator('#relaySensorDiscovery').isVisible(),false);
 await page.locator('#myRelaysPanel > summary').click();
 await page.locator('#addRelayHotspot').click();
 await page.locator('#networkRelayUser').fill('hotspot-test');
 await page.locator('#networkRelayPassword').fill('test-only');
 await page.locator('#networkRelayFind').click();
 await page.waitForFunction(()=>document.getElementById('networkRelayList').value==="1CDBD4401234");
 await page.locator('#networkRelayCode').fill('2345-6789');
 await page.locator('#networkRelayConnect').click();
 await page.waitForFunction(()=>document.getElementById('networkRelayStatus').textContent.includes('Invalid ownership code'));
 await page.locator('#networkRelayCode').fill('bcdf ghjk');
 assert.equal(await page.locator('#networkRelayCode').inputValue(),code);
 await page.locator('#networkRelayConnect').click();
 await page.waitForFunction(()=>document.getElementById('networkRelayStatus').textContent.includes('confirming automatically'));
 await page.waitForFunction(()=>document.getElementById('networkRelayStatus').textContent.includes('Waiting for the relay'));
 assert.ok(requests.includes('POST /relay-claims'));
 // A stale registry may contain an old connected report while factory reset is pending.
 relay.releasePending=true;relay.health={firmwareVersion:'0.1.21',wifiConnected:true,observedAt:Date.now()-60000,lastCloudContact:Date.now()};relay.lastSeen=Date.now();
 await page.waitForFunction(()=>document.getElementById('networkRelayStatus').textContent.includes('Cloud reset still pending'));
 assert.doesNotMatch(await page.locator('#networkRelayStatus').innerText(),/Relay online/);
 relay.releasePending=false;
 relay.health={firmwareVersion:'0.1.35',wifiConnected:true,observedAt:Date.now(),lastCloudContact:Date.now()};relay.lastSeen=Date.now();
 await page.waitForFunction(()=>document.getElementById('networkRelayStatus').textContent.includes('Relay online'));
 assert.equal(await page.locator('#networkRelayDialog').getByText(/press.*BOOT/i).count(),0);
 await page.locator('#networkRelayClose').click();
 // A relay with no assigned tanks must appear even with failed configuration
 // and a stale monitoring snapshot. An earlier removal of the same MAC must
 // not hide or release this new claim after restoring the Cloud session.
 await page.locator('#relays article').filter({hasText:'My Relay'}).waitFor();
 assert.match(await page.locator('#relays').innerText(),/Assigned Tanks: None/);
 assert.equal(await page.locator('#myRelaysPanel').getAttribute('open'),'');
 await page.evaluate(({owner,id,claimedAt})=>localStorage.setItem('relayReleaseQueues',JSON.stringify({[owner]:[{id,claimedAt:claimedAt-10000}]})),{owner:account.id,id,claimedAt:relay.claimedAt});
 await page.reload();
 await page.locator('#relays article').filter({hasText:'My Relay'}).waitFor({timeout:20000});
 assert.ok(!requests.includes('POST /relays/'+id+'/release'));
 assert.deepEqual(await page.evaluate(owner=>JSON.parse(localStorage.getItem('relayReleaseQueues'))[owner],account.id),[]);
 configUnavailable=false;
 await page.locator('#refreshRelayRegistry').click();
 await page.locator('#nearbyDevicesPanel').evaluate(e=>e.open=true);
 assert.equal(await page.locator('#phoneSensorDiscovery').isVisible(),false);
 assert.equal(await page.locator('#relayDiscoveryLabel').isVisible(),false);
 assert.match(await page.locator('#relayDiscoveryHelp').innerText(),/Using Bluetooth on My Relay/);
 await page.locator('#relayDiscoverSensors').click();
 await page.waitForFunction(()=>document.getElementById('bluetoothSessionDialog').open&&document.getElementById('bluetoothSessionStatus').textContent.includes('Relay scan received; waiting for a sensor'));
 await page.waitForFunction(()=>document.getElementById('relayDiscoveryResults').textContent.includes('AA:BB:CC:DD:EE:FF'));
 assert.ok(requests.includes('GET /relays/'+id+'/nearby'));
 await page.locator('#relayDiscoveryResults').getByRole('button',{name:'Set Up Tank'}).click();
 await page.locator('#relaySensorCode').fill('2345-6789');
 await page.locator('#relaySensorName').fill('Test Fresh');
 await page.locator('#relaySensorEmpty').fill('10');
 await page.locator('#relaySensorClaim').click();
 await page.waitForFunction(()=>document.getElementById('relaySensorStatus').textContent.includes('Invalid sensor ownership code'));
 assert.ok(!requests.includes('POST /relays/'+id+'/sensor-exchange'));
 await page.locator('#relaySensorCode').fill('mnprstvw');
 assert.equal(await page.locator('#relaySensorCode').inputValue(),sensorCode);
 await page.locator('#relaySensorClaim').click();
 await page.waitForFunction(()=>document.getElementById('relaySensorStatus').textContent.includes('Retry to finish relay assignment'));
 assert.equal(configTanks.length,1);
 await page.locator('#relaySensorClaim').click();
 await page.waitForFunction(()=>!document.getElementById('relaySensorDialog').open,{},{timeout:45000});
 assert.ok(requests.includes('POST /sensor-ownership/claim'));
 assert.equal(configTanks[0].sensorMac,sensorMac);
 assert.deepEqual(relay.tankIds,[configTanks[0].id]);
 assert.equal(requests.filter(x=>x==='POST /sensor-ownership/claim').length,1);
 await page.waitForFunction(()=>!document.getElementById('bluetoothSessionDialog').open);
 await page.locator('#nearbyDevicesPanel').evaluate(e=>e.open=true);
 await page.locator('#relayDiscoverSensors').click();
 await page.waitForFunction(()=>document.getElementById('relayDiscoveryResults').textContent.includes('Already Defined As Test Fresh'));
 assert.equal(await page.locator('#relayDiscoveryResults').getByRole('button',{name:'Set Up Tank'}).count(),0);
 // A relay owns the entire diagnostic capture, and reloading the PWA
 // during that job restores the open dialog and all distinct readings.
 relay.health={firmwareVersion:'0.1.27',wifiConnected:true,lastCloudContact:Date.now()};
 await page.locator('#myTanksPanel').evaluate(e=>e.open=true);
 await page.locator('#tanks article').filter({hasText:'Test Fresh'}).getByRole('button',{name:'Setup',exact:true}).click();
 await page.locator('#tankDiagnostics').click();
 await page.waitForFunction(()=>document.getElementById('historyCount').textContent==='1 of 10 readings');
 assert.equal(await page.locator('#bluetoothSessionDialog').isVisible(),false);
 assert.equal(diagnosticStarts,1);
 job.state='done';job.result={ok:true,samples:Array.from({length:10},(_,i)=>diagnosticSample(i+1))};
 await page.reload();
 await page.locator('#diagDialog').waitFor({state:'visible',timeout:20000});
 await page.waitForFunction(()=>document.getElementById('historyCount').textContent==='10 of 10 readings');
 assert.equal(diagnosticStarts,1);
 console.log('Diagnostic capture reload regression passed: same job, all ten readings, no second capture.');
 await page.locator('#closeDiag').click();
 // A user with no registered relay discovers directly on supported phones.
 relay=null;account.relayIds=[];
 // Reload or an automatic registry refresh can collapse the panel before
 // the simulated removal. Invoke the registry refresh independently of
 // its disclosure state; discovery visibility is the assertion here.
 await page.locator('#refreshRelayRegistry').evaluate(e=>e.click());
 await page.locator('#nearbyDevicesPanel').evaluate(e=>e.open=true);
 await page.locator('#phoneSensorDiscovery').waitFor({state:'visible'});
 assert.equal(await page.locator('#relaySensorDiscovery').isVisible(),false);
 assert.ok(!requests.some(x=>x.includes('/physical-credential')));
 assert.deepEqual(errors,[]);
 console.log('Network-first relay registration and discovery passed without Web Bluetooth.');
}finally{await browser?.close();server.kill();}
