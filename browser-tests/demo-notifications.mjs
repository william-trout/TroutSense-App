import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
const base='http://127.0.0.1:4175/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4175','--strictPort'],{stdio:'inherit'});
let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({headless:true,...(process.env.DEMO_CHROMIUM?{executablePath:process.env.DEMO_CHROMIUM,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true});
 // Emulate both permission outcomes and capture the actual service-worker call.
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.notificationCalls=[];window.permissionRequests=0;window.denyDemoPermission=true;
  Object.defineProperty(Notification,'permission',{configurable:true,get:()=>window.denyDemoPermission?'denied':'granted'});
  Notification.requestPermission=async()=>{window.permissionRequests++;return Notification.permission;};
  // The real browser service worker must be registered and active; intercept only
  // the last device-delivery boundary because headless cannot display Android's tray.
  ServiceWorkerRegistration.prototype.showNotification=async function(title,options){
   if(!this.active)throw Error('Missing active service worker');
   window.notificationCalls.push({title,body:options.body,tag:options.tag,icon:options.icon});
  };
 });
 // Open the demo directly on a fresh origin, not via an already registered live page.
 await page.goto(base+'?demo=1');assert.equal(await page.locator('#demoSettings').getAttribute('open'),null);await page.locator('#demoSettings > summary').click();
 await page.locator('#myTanksPanel > summary').click();await page.locator('#demoPause').click();
 await page.locator('#demoSamples').click();
 const fresh=page.locator('[data-tank-id="demo-fresh"]');
 const gray=page.locator('[data-tank-id="demo-gray"]');
 const toggle=page.locator('#notification');
 const calls=()=>page.evaluate(()=>window.notificationCalls);
 const step=()=>page.locator('#demoStep').click();
 const openAlerts=async tank=>{await tank.getByRole('button',{name:'Alerts',exact:true}).click();await page.locator('#alertsDialog').waitFor();};
 const closeAlerts=async()=>{await page.locator('#cancelAlerts').click();await page.locator('#alertsDialog').waitFor({state:'hidden'});};
 await openAlerts(fresh);
 assert.equal(await page.locator('#alertForm input[name="confirm"]').inputValue(),'1');
 assert.equal(await toggle.isVisible(),true);
 await toggle.click();
 await page.waitForFunction(()=>!document.getElementById('notification').disabled&&window.permissionRequests===1);
 assert.equal(await toggle.innerText(),'Enable Phone Notifications');
 assert.match(await page.locator('#alertsDialog .dialog-status').innerText(),/not allowed or supported/);
 // Configure an immediate alert for one tank; the other sample thresholds remain unchanged.
 await page.locator('#alertForm input[name="threshold"]').fill('100');
 await page.locator('#alertForm input[name="confirm"]').fill('1');
 await page.locator('#alertForm').getByRole('button',{name:'Save',exact:true}).click();
 await step();
 assert.deepEqual(await calls(),[]);
 assert.equal(await page.locator('#alertNotices').isVisible(),true);
 await page.evaluate(()=>{window.denyDemoPermission=false;});
 await openAlerts(gray);
 await toggle.click();
 await page.waitForFunction(()=>document.getElementById('notification').textContent==='Disable Phone Notifications');
 assert.match(await page.locator('#phoneNotificationStatus').innerText(),/Real phone notifications/);
 assert.equal(await page.evaluate(()=>window.permissionRequests),2);
 assert.equal(await page.locator('#alertNotices').isHidden(),true);
 assert.equal(await page.locator('#demoAlertHistory').evaluate(e=>e.open),false);
 await closeAlerts();
 await openAlerts(fresh);assert.equal(await toggle.innerText(),'Disable Phone Notifications');await closeAlerts();
 // Cooldown has not been reset by opting in. No fresh-water alert until +70 min.
 for(let i=0;i<5;i++)await step();
 assert.equal((await calls()).filter(x=>/Fresh water/i.test(x.body)).length,0);
 await step();
 await page.waitForFunction(()=>window.notificationCalls.some(x=>/Fresh water/i.test(x.body)&&x.title==='DEMO · Repeat Tank Alert'));
 const freshCount=(await calls()).filter(x=>/Fresh water/i.test(x.body)).length;
 assert.equal(freshCount,1);
 assert.ok((await calls()).every(x=>x.title.startsWith('DEMO · ')&&x.tag.startsWith('mytanks-')&&x.icon.endsWith('/icon-192.png')));
 assert.equal(await page.locator('#alertNotices').isHidden(),true);
 assert.match(await page.locator('#phoneNotificationResult').textContent(),/Last phone notification submitted/);
 assert.doesNotMatch(await page.locator('#status').textContent(),/Fresh water.*%/i);
 // Opting out stops future real notifications but simulated alerts continue.
 await openAlerts(fresh);await toggle.click();await closeAlerts();
 const total=(await calls()).length;
 for(let i=0;i<6;i++)await step();
 assert.equal((await calls()).length,total);
 await page.locator('#demoAlertHistory > summary').click();
 assert.match(await page.locator('#demoEvents').innerText(),/\+130 min · REPEAT · Fresh water/i);
 assert.equal(await page.locator('#alertNotices').isVisible(),true);
 // Relay takes over alerts: phone opt-in alone cannot generate relay alerts.
 await openAlerts(gray);await toggle.click();
 await page.waitForFunction(()=>document.getElementById('notification').textContent==='Disable Phone Notifications');
 await closeAlerts();
 await page.locator('#demoSampleRelay').click();
 await page.locator('#relayDialog').waitFor();
 await page.locator('#relayClaimCode').fill('DEMO-0010');
 await page.locator('#relayForm input[name="account"]').fill('notify-demo');
 await page.locator('#relayForm input[name="password"]').fill('demo-only');
 await page.locator('#relayForm').getByRole('button',{name:'Provision'}).click();
 await page.locator('#relayDialog').waitFor({state:'hidden'});
 await page.locator('#cloudDetails > summary').click();
 assert.equal(await page.locator('#cloudDetails > summary').innerText(),'Cloud Notifications');
 assert.equal(await page.locator('#cloudAlerts input[name=enablePush]').isChecked(),true);
 assert.equal(await page.locator('#cloudAlerts input[name=enableEmail]').isChecked(),false);
 await page.locator('#cloudAlerts input[name=enablePush]').uncheck();
 await page.locator('#cloudAlerts').getByRole('button',{name:'Save Alert Settings'}).click();
 await page.waitForFunction(()=>!document.getElementById('cloudDetails').open);
 await page.locator('#demoPhoneRange').uncheck();
 assert.equal(await page.locator('#dashboardScanState').isHidden(),true);
 const beforeRelayFresh=(await calls()).filter(x=>/Fresh water/i.test(x.body)).length;
 for(let i=0;i<6;i++)await step();
 assert.equal((await calls()).filter(x=>/Fresh water/i.test(x.body)).length,beforeRelayFresh);
 // Enable the cloud's push channel; a new cloud event can appear on the phone
 // in foreground demo mode. No independent phone evaluation can emit an alert.
 await page.locator('#cloudDetails > summary').click();
 assert.equal(await page.locator('#cloudDetails > summary').innerText(),'Cloud Notifications');
 await page.locator('#cloudAlerts input[name=enablePush]').check();
 await page.locator('#cloudAlerts').getByRole('button',{name:'Save Alert Settings'}).click();
 await page.waitForFunction(()=>!document.getElementById('cloudDetails').open);
 assert.match(await page.locator('#cloudSaveResult').innerText(),/Phone notifications enabled/);
 await step();
 await page.waitForFunction(n=>window.notificationCalls.filter(x=>/Fresh water/i.test(x.body)).length===n+1,beforeRelayFresh);
 const relayPush=(await calls()).filter(x=>/Fresh water/i.test(x.body)).at(-1);
 assert.match(relayPush.title,/DEMO · Cloud /);
 assert.match(await page.locator('#demoEvents').textContent(),/CLOUD DELIVERY · Fresh water/i);
 assert.equal(await page.locator('#tanks').getByText('Gateway/cloud (Simulated)',{exact:false}).count(),3);
 await step();await step();
 assert.equal((await calls()).filter(x=>/Fresh water/i.test(x.body)).length,beforeRelayFresh+1);
 assert.equal(await page.locator('#alertNotices').isHidden(),true);
 // A suspended browser catches up its data without sending a burst of historical phone alerts.
 const beforeCatchup=(await calls()).length;
 await page.evaluate(()=>{
  const originalNow=Date.now;let hidden=true;
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
  try{document.dispatchEvent(new Event('visibilitychange'));Date.now=()=>originalNow()+40000;hidden=false;document.dispatchEvent(new Event('visibilitychange'));}
  finally{Date.now=originalNow;delete document.hidden;}
 });
 assert.equal((await calls()).length,beforeCatchup);
 assert.equal(await page.locator('#browserReadingHelp').isHidden(),true);
 assert.equal(await page.locator('#dashboardScanState').isHidden(),true);
 const afterRelayTotal=(await calls()).length;
 // Existing explicit sample notification works even after turning automatic alerts off.
 await openAlerts(fresh);await toggle.click();await closeAlerts();
 await page.locator('#demoNotify').click();
 await page.waitForFunction(n=>window.notificationCalls.length===n+1,afterRelayTotal);
 assert.match((await calls()).at(-1).body,/demonstration/i);
 await openAlerts(fresh);await page.locator('#testPhoneNotification').click();
 await page.waitForFunction(n=>window.notificationCalls.length===n+2,afterRelayTotal);
 assert.match(await page.locator('#phoneNotificationResult').textContent(),/swipe down/i);
 // A delivery failure must never create a duplicate browser message.
 await toggle.click();await page.waitForFunction(()=>document.getElementById('notification').textContent==='Disable Phone Notifications');
 await closeAlerts();
 await page.locator('#demoPhoneRange').check();
 await page.locator('#demoRelayWiFi').click();
 await page.locator('#demoPause').click();
 await page.evaluate(()=>{window.denyDemoPermission=true;});
 for(let i=0;i<8;i++)await step();
 assert.equal(await page.locator('#alertNotices').isHidden(),true);
 assert.doesNotMatch(await page.locator('#status').textContent(),/Phone notification (?:not sent|failed):/i);
 // Reload retains the explicit demo opt-in without touching live preferences.
 assert.equal(await page.evaluate(()=>localStorage.getItem('localNotifications')),null);
 assert.equal(await page.evaluate(()=>localStorage.getItem('mytanks.demo.phoneNotifications')),'true');
 await page.reload();assert.equal(await page.locator('#demoSettings').getAttribute('open'),null);await page.locator('#demoSettings > summary').click();await page.locator('#myTanksPanel > summary').click();await page.locator('#demoPause').click();await page.locator('#demoSamples').click();
 await openAlerts(fresh);
 assert.equal(await toggle.innerText(),'Disable Phone Notifications');
 assert.equal(await page.locator('#demoAlertHistory').evaluate(e=>e.open),false);
 await toggle.click();assert.equal(await toggle.innerText(),'Enable Phone Notifications');
 assert.equal(await page.evaluate(()=>localStorage.getItem('mytanks.demo.phoneNotifications')),'false');
 assert.deepEqual(errors,[]);
 console.log('Demo notification browser regression passed: permission denial, explicit opt-in, cooldown, opt-out, relay-only cloud push, no background replay, sample, no duplicate in-page alert, reset and direct-page service worker.');
}finally{await browser?.close();server.kill();}

