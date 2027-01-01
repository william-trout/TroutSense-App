import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
const base='http://127.0.0.1:4188/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4188','--strictPort'],{stdio:'inherit'});
let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({headless:true,...(process.env.DEMO_CHROMIUM?{executablePath:process.env.DEMO_CHROMIUM,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const ids=['myTanksPanel','myRelaysPanel','nearbyDevicesPanel'];
 const panelState=()=>page.evaluate(ids=>ids.map(id=>document.getElementById(id).open),ids);
 const assertPanels=async(...expected)=>assert.deepEqual(await panelState(),expected);
 const toggle=id=>page.locator('#'+id+' > summary').click();
 const account=page.locator('#cloudAccountSettings'),accountState=account.locator('[data-account-summary]');
 const tank={id:'test-tank',name:'Test Tank',fullMm:30,emptyMm:330,alert:{enabled:false,direction:'over',threshold:80,confirm:3,repeatMinutes:60,hysteresis:2}};
 const relay={id:'112233445566',name:'Test Relay',tankIds:[tank.id]};
 await page.goto(base);
 assert.equal(await page.locator('header h1').innerText(),'Tank Monitor PWA');
 assert.equal(await page.title(),'Tank Monitor PWA');
 // All four persisted configuration states on real app startup.
 for(const [hasTank,hasRelay] of [[false,false],[true,false],[false,true],[true,true]]){
  await page.evaluate(({tank,relay,hasTank,hasRelay})=>{
   localStorage.setItem('tanks',JSON.stringify(hasTank?[tank]:[]));
   localStorage.setItem('relays',JSON.stringify(hasRelay?[relay]:[]));
   localStorage.setItem('monitoringWanted','false');
  },{tank,relay,hasTank,hasRelay});
  await page.reload();
  await assertPanels(hasTank,hasRelay,!hasTank||!hasRelay);
  assert.equal(await accountState.innerText(),'Not Signed In');
  assert.match(await account.locator('[data-account-help]').textContent(),/^Connect to your existing Cloud account/);
  if(hasRelay){
   // Local relay health must remain accessible without any Cloud session.
   await page.locator('#relays article').getByRole('button',{name:'Health',exact:true}).click();
   await page.locator('#relayHealthDialog').waitFor();
   assert.equal(await page.locator('#relayHealthStats').innerText(),'');
   assert.equal(await page.locator('#relayReadLocalDiagnostics').isVisible(),true);
   assert.equal(await page.locator('#relayHealthDialog > #relayHealthAuth > summary').innerText(),'Protected Actions');
   assert.equal(await page.locator('#relayReadLocalDiagnostics').isEnabled(),true);
   assert.equal(await page.locator('#relayHealthCode').isVisible(),false);
   await page.locator('#relayHealthClose').click();
  }
 }
 // Account heading uses exactly the same native disclosure styling as the dashboard.
 for(const viewportWidth of [320,384,768]){
  await page.setViewportSize({width:viewportWidth,height:832});
  const styles=await page.evaluate(()=>{
   document.getElementById('myTanksPanel').open=false;document.getElementById('cloudAccountSettings').open=false;
   const read=id=>{const e=document.querySelector('#'+id+' > summary'),s=getComputedStyle(e),m=getComputedStyle(e,'::marker');return [s.display,s.fontSize,s.fontWeight,s.paddingLeft,s.paddingTop,s.listStyleType,m.fontSize];};
   return [read('myTanksPanel'),read('cloudAccountSettings')];
  });
  assert.deepEqual(styles[0],styles[1]);
  const headingSizes=await page.locator('details > summary').evaluateAll(headers=>[...new Set(headers.map(h=>getComputedStyle(h).fontSize))]);
  assert.deepEqual(headingSizes,[styles[0][1]],'Primary collapsible headings have the same font size');
  assert.equal(await account.locator('summary').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  assert.equal(await accountState.evaluate(e=>getComputedStyle(e).whiteSpace), 'normal');
 }
 await page.setViewportSize({width:384,height:832});
 // Demo has separate state. Discovery alone must not count as a defined device.
 await page.goto(base+'?demo=1');assert.equal(await page.locator('header h1').innerText(),'Tank Monitor PWA');assert.equal(await page.title(),'Tank Monitor PWA · Demo');assert.equal(await page.locator('#demoSettings').getAttribute('open'),null);
 for(const width of [320,384,768]){await page.setViewportSize({width,height:832});assert.equal(await page.locator('#demoExit').isVisible(),true);assert.equal(await page.locator('#demoSettings > summary').evaluate(e=>e.scrollWidth<=e.clientWidth),true);}
 await page.setViewportSize({width:384,height:832});await page.locator('#demoSettings > summary').click();
 await page.getByText('4 Qualified Devices Found',{exact:true}).waitFor();
 await assertPanels(false,false,true);
 // Nearby discovery is for adding devices; Health remains under My Relays.
 assert.equal(await page.locator('#nearbyDevicesPanel').getByRole('button',{name:'Health',exact:true}).count(),0);
 await page.locator('#demoSamples').click();
 await assertPanels(true,false,true);
 const firstTank=page.locator('#tanks article').first();
 await firstTank.getByRole('button',{name:'Read Now',exact:true}).click();
 await page.locator('#bluetoothSessionDialog').waitFor({state:'hidden'});
 const result=page.locator('#readNowResultDialog');await result.waitFor({state:'visible'});
 assert.match(await result.innerText(),/20 of 20 batches · 120\/120 amplitude curves/);
 await page.locator('#readNowEstimatedLevel').fill('35.5');
 await page.locator('#readNowDiagnosticNotes').fill('Draining; expected level.');
 await page.locator('#readNowBatch').selectOption('0');
 assert.equal(await page.locator('#readNowEstimatedLevel').inputValue(),'35.5');
 assert.equal(await page.locator('#readNowDiagnosticNotes').inputValue(),'Draining; expected level.');
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#readNowExportDiagnostic').click()]);
 const diagnostic=JSON.parse(await readFile(await download.path(),'utf8'));
 assert.equal(diagnostic.format,'xm126-read-now-series');assert.equal(diagnostic.records.length,20);assert.equal(diagnostic.requestedReadings,20);
 for(const record of diagnostic.records){assert.equal(record.source,'read-now');assert.equal(record.reference.estimatedFillHeightPct,35.5);assert.equal(record.reference.notes,'Draining; expected level.');}
 for(const record of diagnostic.records){assert.equal(record.batches.length,1);const batch=record.batches[0];assert.equal(batch.frames.length,6);assert.equal(batch.curves.length,6);assert.deepEqual(batch.curves.map(c=>c.frame),[0,1,2,3,4,5]);assert(batch.curves.every(c=>c.seq===batch.seq));}
 assert.equal(await page.locator('#readNowSaveDiagnostic').count(),0);
 await page.locator('#readNowResultClose').click();
 await firstTank.getByRole('button',{name:'Saved Diagnostic Data',exact:true}).click();
 assert.equal(await page.locator('#readNowEstimatedLevel').inputValue(),'35.5');
 await page.locator('#readNowBatch').selectOption('9');
 assert.equal(await page.locator('#readNowEstimatedLevel').inputValue(),'35.5');
 assert.equal(await page.locator('#readNowDiagnosticNotes').inputValue(),'Draining; expected level.');
 await page.locator('#readNowResultClose').click();
 assert.match(await firstTank.innerText(),/Bluetooth \(Simulated Read Now\)/);
 // Read Now now returns fresh battery, temperature and voltage from the same burst.
 assert.match(await firstTank.innerText(),/Battery: \d+%/);
 assert.match(await firstTank.innerText(),/Sensor Temperature: [\d.]+ °F/);
 assert.match(await firstTank.innerText(),/[\d.]+ V/);
 assert.doesNotMatch(await firstTank.innerText(),/last reported/);
 // Read and apply the current radar interval through the simulated sensor.
 await page.locator('#tanks article').first().getByRole('button',{name:'Setup',exact:true}).click();
 await page.locator('#tankPowerSettings > summary').click();
 assert.equal(await page.locator('#bluetoothSessionDialog').isVisible(),false);
 assert.equal(await page.locator('#powerRadar').isEnabled(),true);
 await page.locator('#powerRead').click();
 await page.waitForFunction(()=>document.querySelector('#powerStatus').textContent==='Current sensor interval: 15 min. Settings read.');
 await page.locator('#powerRadar').selectOption('60');
 await page.locator('#powerApply').click();
 await page.getByText(/Radar reading interval applied and verified/).waitFor();
 assert.equal(await page.locator('#powerRadar').inputValue(),'60');
 await page.locator('#cancel').click();
 // Manual collapse must survive readings and discovery redraws.
 await toggle('myTanksPanel');await assertPanels(false,false,true);
 await page.locator('#demoPhoneRange').uncheck();
 await page.locator('#demoPhoneRange').check();
 await assertPanels(false,false,true);
 await toggle('myTanksPanel');
 await page.locator('#demoSampleRelay').click();
 await page.locator('#provisionRelay').click();
 await page.locator('#relayDialog').waitFor({state:'hidden'});
 await assertPanels(true,true,false);
 assert.match(await accountState.innerText(),/demo-account/);
 await account.getByRole('button',{name:'Sign Out',exact:true}).click();
 assert.equal(await accountState.innerText(),'Not Signed In');
 assert.match(await account.locator('[data-account-help]').textContent(),/^Connect to Cloud to sign in/);
 assert.equal(await account.evaluate(e=>e.open),false);
 await toggle('cloudAccountSettings');
 assert.equal(await account.locator('[data-account-create]').isVisible(),false);
 await account.locator('[data-account-name]').fill('demo-account');
 await account.locator('[data-account-password]').fill('demo-only');
 await account.getByRole('button',{name:'Connect to Cloud',exact:true}).click();
 await page.waitForFunction(()=>!document.getElementById('cloudAccountSettings').open);
 assert.match(await accountState.innerText(),/demo-account/);
 await toggle('nearbyDevicesPanel');
 await page.locator('#demoStep').click();
 await assertPanels(true,true,true);
 await toggle('nearbyDevicesPanel');
 await toggle('myRelaysPanel');
 await page.locator('#demoStep').click();
 await assertPanels(true,false,false);
 await toggle('myRelaysPanel');
 // Removing the last relay changes the configuration defaults again.
 await page.locator('#relays').getByRole('button',{name:'Setup',exact:true}).click();
 page.once('dialog',d=>d.accept());await page.locator('#removeRelay').click();
 await page.locator('#relayDialog').waitFor({state:'hidden'});
 await assertPanels(true,false,true);
 await account.getByRole('button',{name:'Sign Out',exact:true}).click();
 assert.equal(await accountState.innerText(),'Not Signed In');
 // Removing all tank definitions restores the initial panel defaults.
 for(let i=0;i<3;i++){
  await page.locator('#tanks article').first().getByRole('button',{name:'Setup',exact:true}).click();
  page.once('dialog',d=>d.accept());await page.locator('#removeTank').click();
  await page.locator('#editor').waitFor({state:'hidden'});
 }
 await assertPanels(false,false,true);
 // A separate phone can sign in without a local tank or relay; it must never
 // request a relay credential or write its empty configuration into the account.
 const wife=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 wife.on('pageerror',e=>errors.push(e.message));
 let monitorRevoked=false;const monitorToken='a'.repeat(64);
 let remoteTank={...tank,id:'remote-tank',name:'Shared Black Tank',sensorMac:'02:00:00:00:00:03'};
 let revision=7,remoteRelay={name:'My Relay',relayId:'020102030405',tankIds:[remoteTank.id],lastSeen:Date.now(),health:null};
 const household={id:'shared-account',name:'household',url:'https://tank-monitor.trout-william-p.workers.dev',email:'household@example.test',relayIds:[remoteRelay.relayId],alerts:{enableEmail:false,email:'household@example.test',enablePush:true}};
 const requests=[];
 await wife.route('https://tank-monitor.trout-william-p.workers.dev/api/v1/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1',''),m=req.method();
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'};
  if(m==='OPTIONS'){await route.fulfill({status:204,headers});return;}
  requests.push(m+' '+path);
  let data;
  if(path==='/sessions'&&m==='POST')data={sessionToken:'viewer-session',account:household};
  else if(path==='/monitoring'&&m==='POST'){monitorRevoked=false;data={monitorToken,accountId:household.id};}
  else if(path==='/monitoring'&&m==='GET'){assert.equal(req.headers().authorization,'Bearer '+monitorToken);if(monitorRevoked){await route.fulfill({status:401,headers,json:{error:{code:'MONITOR_REVOKED',message:'Revoked'}}});return;}data={accountId:household.id,configuration:{revision,tanks:[remoteTank]},readings:{[remoteTank.id]:{distanceMm:75,observedAt:Date.now(),batteryPct:91}},alertStates:{},relays:[remoteRelay]};}
  else if(path==='/monitoring'&&m==='DELETE'){monitorRevoked=true;data={ok:true};}
  else if(path==='/configuration'&&m==='GET')data={revision,tanks:[remoteTank]};
  else if(path==='/configuration'&&m==='PUT'){const value=req.postDataJSON();assert.equal(value.revision,revision);remoteTank=value.tanks[0];revision++;data={revision,tanks:[remoteTank]};}
  else if(path==='/relays/'+remoteRelay.relayId+'/configuration'&&m==='PUT'){const value=req.postDataJSON();assert.deepEqual(value.expectedTankIds,remoteRelay.tankIds);remoteRelay={...remoteRelay,name:value.name,tankIds:value.tanks.map(t=>t.id)};data={ok:true};}
  else if(path==='/readings/latest'&&m==='GET')data={readings:{[remoteTank.id]:{distanceMm:60,observedAt:Date.now(),batteryPct:90}},alertStates:{}};
  else if(path==='/relays'&&m==='GET')data={relays:[remoteRelay]};
  else if(path==='/relays/'+remoteRelay.relayId+'/nearby'&&m==='GET')data={sensors:[{sensorMac:remoteTank.sensorMac,rssi:-40,observedAt:Date.now()},{sensorMac:'11:22:33:44:55:66',rssi:-55,observedAt:Date.now()}]};
  else if(path==='/notifications/events'&&m==='GET')data={events:[]};
  else if(path==='/sessions/current'&&m==='DELETE')data={ok:true};
  else if(path==='/sessions/current'&&m==='GET')data={account:household};
  else {await route.fulfill({status:403,headers,json:{error:{message:'Unexpected operation'}}});return;}
  await route.fulfill({status:200,headers,json:data});
 });
 await wife.addInitScript(()=>{
  const bt=new EventTarget();bt.requestLEScan=async()=>({active:true,stop(){this.active=false;}});
  bt.requestDevice=async()=>{throw Error('No sensor nearby');};
  Object.defineProperty(navigator,'bluetooth',{value:bt,configurable:true});
  window.mockRelay=(id)=>{const name='TankRelay-'+id,e=new Event('advertisementreceived');Object.assign(e,{device:{id,name},name,rssi:-55,serviceData:new Map()});bt.dispatchEvent(e);};
 });
 await wife.goto(base);
 await wife.locator('#cloudAccountSettings > summary').click();
 const shared=wife.locator('#cloudAccountSettings');
 assert.equal(await shared.locator('[data-account-name]').isEnabled(),true);
 await shared.locator('[data-account-name]').fill('household');await shared.locator('[data-account-password]').fill('testonly');
 await shared.getByRole('button',{name:'Connect to Cloud',exact:true}).click();
 await wife.locator('#tanks article').getByText('Shared Black Tank',{exact:true}).waitFor();
 assert.equal(await wife.locator('#tanks article').count(),1);
 assert.equal(await wife.locator('#relays article').count(),1);
 // Fully relay-monitored live accounts must not prompt for continuous Bluetooth.
 await wife.locator('#dashboardBluetoothControls').waitFor({state:'hidden'});
 assert.equal(await wife.locator('#directMonitoringNotice').isHidden(),true);
 // With a registered relay, discovery uses the relay's Bluetooth list, not
 // the phone's scan, even when the phone exposes Web Bluetooth.
 await wife.locator('#nearbyDevicesPanel').evaluate(e=>e.open=true);
 assert.equal(await wife.locator('#phoneSensorDiscovery').isVisible(),false);
 await wife.locator('#relayDiscoverSensors').click();
 const ownedNearby=wife.locator('#relayDiscoveryResults .scan-device').filter({hasText:remoteTank.sensorMac});
 await ownedNearby.getByText('Already Defined As Shared Black Tank',{exact:true}).waitFor();
 assert.equal(await ownedNearby.getByRole('button',{name:'Set Up Tank'}).count(),0);
 await wife.locator('#relayDiscoveryResults .scan-device').filter({hasText:'11:22:33:44:55:66'}).getByRole('button',{name:'Set Up Tank'}).waitFor();
 assert.ok(requests.includes('GET /relays/'+remoteRelay.relayId+'/nearby'));
 assert.equal(await wife.evaluate(()=>JSON.parse(localStorage.getItem('relays')??'[]').length),0);
 assert.equal(await wife.locator('#tanks article').getByRole('button',{name:'Setup',exact:true}).count(),1);
 await wife.locator('#tanks article').getByRole('button',{name:'Alerts',exact:true}).click();
 await wife.locator('#alertForm [name=enabled]').check();
 await wife.locator('#alertForm [name=threshold]').fill('92');
 await wife.locator('#alertForm button[type=submit],#alertForm button:not([type])').first().click();
 await wife.locator('#alertsDialog').waitFor({state:'hidden'});
 // Save is local-first; the Cloud write completes asynchronously.
 for(let i=0;i<100&&remoteTank.alert.threshold!==92;i++)await new Promise(r=>setTimeout(r,100));
 assert.equal(remoteTank.alert.threshold,92);assert.equal(remoteTank.alert.enabled,true);
 await wife.locator('#relays article').getByRole('button',{name:'Health',exact:true}).click();
 await wife.locator('#relayHealthDialog').waitFor();
 assert.equal(await wife.locator('#relayHealthStats').innerText(),'');
 assert.equal(await wife.locator('#relayReadLocalDiagnostics').isVisible(),true);
 assert.equal(await wife.locator('#relayReadLocalDiagnostics').isEnabled(),true);
 await wife.locator('#relayHealthClose').click();
 await wife.locator('#relays article').getByRole('button',{name:'Setup',exact:true}).click();
 await wife.locator('#relayForm [name=name]').fill('Our RV');
 await wife.locator('#saveRelay').click();await wife.locator('#relayDialog').waitFor({state:'hidden'});
 assert.equal(remoteRelay.name,'Our RV');

 assert.equal(await wife.locator('#cloudSetup').isVisible(),true);
 await shared.locator('summary').click();
 assert.equal(await shared.locator('[data-account-delete]').isVisible(),true);
 await shared.locator('[data-account-delete]').click();
 await wife.locator('#deleteAccountDialog').waitFor();
 assert.equal(await wife.locator('#demoAccountActionDialog').isVisible(),false);
 await wife.locator('#cancelDeleteAccount').click();
 assert(!requests.some(r=>r==='POST /accounts/current/delete'));
 assert(requests.includes('GET /readings/latest'));
 assert(!requests.some(r=>r.includes('demo-credential')||r.startsWith('POST /relays')));
 await shared.getByRole('button',{name:'Sign Out',exact:true}).click();
 await wife.locator('#tanks article').getByText('Shared Black Tank',{exact:true}).waitFor();
 await wife.waitForFunction(()=>document.querySelector('#cloudAccountSettings [data-account-summary]').textContent==='Not Signed In');
 await wife.reload();
 await wife.locator('#tanks article').getByText('Shared Black Tank',{exact:true}).waitFor();
 assert.equal(await shared.locator('[data-account-summary]').innerText(),'Not Signed In');
 assert.match(await wife.locator('#tanks article').innerText(),/2.95 in to surface/);
 assert(requests.includes('GET /monitoring'));
 await wife.locator('#relays article').getByRole('button',{name:'Health',exact:true}).click();
 await wife.locator('#relayHealthDialog').waitFor();await wife.locator('#relayHealthClose').click();
 await wife.locator('#cloudDetails > summary').click();
 assert.equal(await wife.locator('#pull,#refreshCloudSettings,#disconnectMonitoring,#revokeMonitoring').count(),0);
 // A signed-out viewer must not use phone Bluetooth with a registered relay.
 // Read Now reports its sign-in requirement and refreshes in the background.
 await wife.evaluate(()=>{window.directReadCalls=0;Object.defineProperty(navigator,'bluetooth',{configurable:true,value:{requestDevice:async()=>{window.directReadCalls++;throw Error('No sensor nearby');}}});});
 const beforeRead=requests.filter(r=>r==='GET /monitoring').length;
 await Promise.all([wife.waitForResponse(r=>r.url().endsWith('/api/v1/monitoring')&&r.request().method()==='GET'),wife.locator('#tanks article').getByRole('button',{name:'Read Now',exact:true}).click()]);
 await wife.getByText(/Sign in to the Cloud account to use your relay/).waitFor();
 assert.ok(requests.filter(r=>r==='GET /monitoring').length>beforeRead);
 assert.equal(await wife.evaluate(()=>window.directReadCalls),0);
 assert.equal(monitorRevoked,false);
 await wife.close();
 assert.deepEqual(errors,[]);
 console.log('Dashboard disclosure regression passed: startup matrix, consistent account heading, required relay account, sign-out/in, independent manual panels, discovery/reading redraws, add and remove transitions.');
}finally{await browser?.close();server.kill();}



