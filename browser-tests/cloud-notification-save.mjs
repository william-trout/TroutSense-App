import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
const base='http://127.0.0.1:4190/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4190','--strictPort'],{stdio:'inherit'});
let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({headless:true,...(process.env.DEMO_CHROMIUM?{executablePath:process.env.DEMO_CHROMIUM,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.permissionRequests=0;window.denyPermission=false;
  Object.defineProperty(Notification,'permission',{configurable:true,get:()=>window.denyPermission?'denied':'granted'});
  Notification.requestPermission=async()=>{window.permissionRequests++;return Notification.permission;};
  ServiceWorkerRegistration.prototype.showNotification=async()=>{};
 });
 await page.goto(base+'?demo=1');
 await page.locator('#demoSamples').click();
 await page.locator('#demoSampleRelay').click();
 await page.locator('#provisionRelay').click();
 await page.locator('#relayDialog').waitFor({state:'hidden'});
 const panel=page.locator('#cloudDetails'),push=page.locator('#cloudAlerts input[name=enablePush]'),email=page.locator('#cloudAlerts input[name=enableEmail]'),address=page.locator('#cloudAlerts input[name=email]'),result=page.locator('#cloudSaveResult');
 const open=()=>panel.locator('summary').click();
 const save=()=>page.locator('#saveCloudAlerts').click();
 const closed=()=>page.waitForFunction(()=>!document.getElementById('cloudDetails').open);
 const requests=()=>page.evaluate(()=>window.permissionRequests);
 const phonePref=()=>page.evaluate(()=>localStorage.getItem('mytanks.demo.phoneNotifications'));
 await open();
 assert.equal(await push.isChecked(),true);
 assert.equal(await email.isChecked(),false);
 assert.equal(await requests(),0);
 await save();await closed();
 assert.equal(await requests(),1);
 assert.equal(await phonePref(),'true');
 assert.match(await result.innerText(),/Alert settings saved.*Cloud Push: On · Email: Off.*Phone notifications enabled/);
 // Email-only save requires no phone permission prompt and preserves the independent phone setting.
 await open();assert.equal(await push.isChecked(),true);
 await push.uncheck();await email.check();await address.fill('demo@example.invalid');
 await save();await closed();assert.equal(await requests(),1);assert.equal(await phonePref(),'true');
 assert.match(await result.innerText(),/Alert settings saved.*Cloud Push: Off · Email: On/);
 await open();assert.equal(await push.isChecked(),false);assert.equal(await email.isChecked(),true);assert.equal(await address.inputValue(),'demo@example.invalid');
 // A denied permission must not falsely claim device readiness or disable account push.
 await page.evaluate(()=>{window.denyPermission=true;});
 await push.check();await save();await closed();
 assert.equal(await requests(),2);assert.equal(await phonePref(),'false');
 assert.match(await result.innerText(),/Alert settings saved.*Cloud Push: On · Email: On.*Notifications not allowed/);
 await open();assert.equal(await push.isChecked(),true);
 // An unavailable cloud API must not collapse or claim successful persistence.
 await page.locator('#demoSettings details').filter({hasText:'Cloud API Simulation'}).first().locator('summary').click();
 await page.locator('#demoCloudOnline').uncheck();
 await push.uncheck();await save();
 await page.waitForFunction(()=>!document.getElementById('saveCloudAlerts').disabled);
 assert.notEqual(await panel.getAttribute('open'),null);
 assert.match(await result.innerText(),/Alert settings not saved.*unavailable/);
 assert.equal(await requests(),2);
 await page.locator('#demoCloudOnline').check();
 await save();await closed();assert.match(await result.innerText(),/Alert settings saved.*Cloud Push: Off · Email: On/);
 assert.deepEqual(errors,[]);
 console.log('Cloud notification save regression passed: default push requests permission, email-only, persisted settings, permission denial, offline retry, collapse.');
}finally{await browser?.close();server.kill();}
