import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const base=process.env.DEMO_TEST_URL??'http://127.0.0.1:4174/';
const server=process.env.DEMO_TEST_URL?null:spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4174','--strictPort'],{stdio:'inherit'});
let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({headless:true,...(process.env.DEMO_CHROMIUM?{executablePath:process.env.DEMO_CHROMIUM,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true});
 const errors=[],externalRequests=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(r.url().includes('example.invalid'))externalRequests.push(r.url());});
 await page.addInitScript(()=>{
  if(!location.search.includes('demo=1'))return;
  const bt=new EventTarget();bt.requestLEScan=async()=>{throw Error('Demo tried real Bluetooth scan');};bt.requestDevice=async()=>{throw Error('Demo tried real Bluetooth pairing');};
  Object.defineProperty(navigator,'bluetooth',{value:bt,configurable:true});
 });
 await page.goto(base);
 const sentinel=await page.evaluate(()=>{
  const tank={id:'real-sentinel',name:'REAL TANK',fullMm:30,emptyMm:330,alert:{enabled:false,direction:'under',threshold:20,confirm:3,repeatMinutes:60,hysteresis:2}};
  const data={tanks:[tank],relays:[{id:'112233445566',name:'REAL RELAY',tankIds:['real-sentinel']}],aliases:{'real-sentinel':'real-sensor'},tankSensorMacs:{'real-sentinel':'AA:BB:CC:DD:EE:FF'},readings:{},alerts:{},sensorNames:{},cloud:{url:'https://example.invalid',email:'no@example.invalid'},monitoringWanted:false,pilotFirmwarePending:{marker:'unchanged'}};
  for(const [k,v] of Object.entries(data))localStorage.setItem(k,JSON.stringify(v));sessionStorage.setItem('cloudToken','real-token-sentinel');
  return Object.fromEntries(Object.keys(data).map(k=>[k,localStorage.getItem(k)]));
 });
 await page.reload();
 await page.getByText('Demo',{exact:true}).and(page.locator('summary')).click();
 await page.locator('#demoToggle').click();await page.waitForURL(u=>u.searchParams.get('demo')==='1');
 await page.locator('#demoPause').click();
 await page.getByText('4 Qualified Devices Found',{exact:true}).waitFor();
 assert.equal(await page.locator('#tanks article').count(),0);
 assert.equal(await page.locator('#relays article').count(),0);
 assert.equal(await page.getByText('REAL TANK',{exact:true}).count(),0);
 const names=['Fresh Water','Gray Water','Black Water'];
 for(let i=0;i<3;i++){
  const card=page.locator('#devices .scan-device').filter({hasText:'02:00:00:00:00:0'+(i+1)});
  await card.getByRole('button',{name:'Set Up Tank'}).click();
  await page.locator('#tankForm input[name="name"]').fill(names[i]);
  await page.locator('#tankForm input[name="empty"]').fill('13');
  await page.locator('#tankForm').getByRole('button',{name:'Save',exact:true}).click();
  await page.locator('#editor').waitFor({state:'hidden'});
 }
 assert.equal(await page.locator('#tanks article').count(),3);
 assert.equal(await page.locator('#devices').getByText('Already Defined As',{exact:false}).count(),3);
 const first=page.locator('#tanks article').filter({hasText:names[0]});
 await first.getByRole('button',{name:'Alerts',exact:true}).click();
 await page.locator('#alertForm input[name="enabled"]').check();
 await page.locator('#alertForm select[name="direction"]').selectOption('under');
 await page.locator('#alertForm input[name="threshold"]').fill('100');
 await page.locator('#alertForm input[name="confirm"]').fill('1');
 await page.locator('#alertForm').getByRole('button',{name:'Save',exact:true}).click();
 await page.locator('#relayDevices').getByRole('button',{name:'Add Relay'}).click();
 await page.locator('#relayForm input[name="name"]').fill('Virtual RV');
 for(const box of await page.locator('#relayTankChoices input').all())await box.check();
 await page.locator('#relayNetwork').selectOption('Demo RV Wi-Fi');
 await page.locator('#relayForm').getByRole('button',{name:'Save',exact:true}).click();
 await page.locator('#relays').getByText('Online · Simulated Wi-Fi',{exact:true}).waitFor();
 // A virtual connection uses the existing diagnostics dialog.
 await page.locator('summary').filter({hasText:/^Diagnostics$/}).click();
 await page.locator('#diagTarget').selectOption('demo-sensor-1');
 await page.locator('#openDiag').click();
 await page.getByText('Detector Settings',{exact:true}).and(page.locator('summary')).click();
 await page.locator('#cfgRead').click();
 await page.waitForFunction(()=>document.getElementById('cfgStatus').textContent.includes('Ready · revision'));
 await page.locator('#diag').click();
 await page.getByText('10 of 10 readings',{exact:true}).waitFor();
 await page.locator('#closeDiag').click();
 // The configured relay is independent of the phone.
 await page.locator('#demoPhoneRange').uncheck();
 await page.locator('#demoStep').click();
 assert.equal(await page.locator('#tanks').getByText('Gateway/cloud (Simulated)',{exact:false}).count(),3);
 assert.match(await page.locator('#demoEvents').innerText(),/Fresh Water/);
 assert.equal(await first.locator('.alert-cooldown').innerText(),'Next Alert Eligible In: 60 min');
 assert.match(await page.locator('#demoEvents').innerText(),/\+10 min · ALERT · Fresh Water/);
 const last=await first.locator('.last-reading').innerText();
 await page.locator('#demoRelayWiFi').uncheck();
 await page.locator('#demoStep').click();await page.locator('#demoStep').click();
 assert.equal(await first.locator('.last-reading').innerText(),last);
 assert.match(await page.locator('#demoRelayStatus').innerText(),/3 latest readings queued/);
 await page.locator('#demoRelayWiFi').check();
 assert.notEqual(await first.locator('.last-reading').innerText(),last);
 assert.equal(await first.locator('.alert-cooldown').innerText(),'Next Alert Eligible In: 40 min');
 for(let i=0;i<3;i++)await page.locator('#demoStep').click();
 assert.equal(await first.locator('.alert-cooldown').innerText(),'Next Alert Eligible In: 10 min');
 assert.equal((await page.locator('#demoEvents').innerText()).match(/ · (?:ALERT|REPEAT) · Fresh Water/g)?.length,1);
 await page.locator('#demoStep').click();
 assert.equal(await first.locator('.alert-cooldown').innerText(),'Next Alert Eligible In: 60 min');
 assert.match(await page.locator('#demoEvents').innerText(),/\+70 min · REPEAT · Fresh Water/);
 assert.equal(await page.locator('#firmwareUpdates').isHidden(),true);
 const isolated=await page.evaluate(keys=>({data:Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),token:sessionStorage.getItem('cloudToken')}),Object.keys(sentinel));
 assert.deepEqual(isolated.data,sentinel);assert.equal(isolated.token,'real-token-sentinel');
 assert.deepEqual(externalRequests,[]);
 await page.locator('#demoExit').click();await page.waitForURL(u=>!u.searchParams.has('demo'));
 await page.locator('#tanks').getByText('REAL TANK',{exact:true}).waitFor();
 assert.equal(await page.locator('#tanks article').count(),1);
 assert.ok(await page.locator('#relays').getByText('REAL RELAY',{exact:true}).count());
 assert.deepEqual(errors,[]);
 console.log('Virtual hardware browser test passed: discovery, setup, relay assignment, diagnostics, range, Wi-Fi recovery, alert, live isolation.');
}finally{await browser?.close();server?.kill();}
