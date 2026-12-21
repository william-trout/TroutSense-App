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
 await page.goto(base+'?demo=1');assert.equal(await page.locator('#demoSettings').getAttribute('open'),null);await page.locator('#demoSettings > summary').click();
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
 await page.waitForFunction(()=>window.permissionRequests===1);
 await open();
 assert.equal(await page.locator('#cloudDetails').getByRole('button',{name:'Sign Out',exact:true}).count(),0);
 assert.equal(await page.locator('#emulatedCloudNotice').isVisible(),true);
 assert.equal(await page.locator('#realCloudPush').isHidden(),true);
 assert.equal(await page.locator('#saveCloudAlerts').evaluate(button=>!!(button.compareDocumentPosition(document.getElementById('emulatedCloudNotice'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
 assert.equal(await push.isChecked(),true);
 assert.equal(await email.isChecked(),false);
 assert.equal(await requests(),1);
 await save();await closed();
 assert.equal(await requests(),2);
 assert.equal(await phonePref(),'true');
 assert.match(await result.innerText(),/Alert settings saved.*Cloud Push: On · Email: Off.*Phone notifications enabled/);
 // Email-only save requires no phone permission prompt and turns off app-level phone delivery.
 await open();assert.equal(await push.isChecked(),true);
 await push.uncheck();await email.check();await address.fill('demo@example.invalid');
 await save();await closed();assert.equal(await requests(),2);assert.equal(await phonePref(),'false');
 assert.match(await result.innerText(),/Alert settings saved.*Cloud Push: Off · Email: On/);
 await open();assert.equal(await push.isChecked(),false);assert.equal(await email.isChecked(),true);assert.equal(await address.inputValue(),'demo@example.invalid');
 // A denied permission must not falsely claim device readiness or disable account push.
 await page.evaluate(()=>{window.denyPermission=true;});
 await push.check();await save();await closed();
 assert.equal(await requests(),3);assert.equal(await phonePref(),'false');
 assert.match(await result.innerText(),/Alert settings saved.*Cloud Push: On · Email: On.*Notifications not allowed/);
 await open();assert.equal(await push.isChecked(),true);
 // An unavailable cloud API must not collapse or claim successful persistence.
 await page.locator('#demoSettings details').filter({hasText:'Cloud API Activity'}).first().locator('summary').click();
 await page.locator('#demoCloudOutage').check();
 await push.uncheck();await save();
 await page.waitForFunction(()=>!document.getElementById('saveCloudAlerts').disabled);
 assert.notEqual(await panel.getAttribute('open'),null);
 assert.match(await result.innerText(),/Alert settings not saved.*unavailable/);
 assert.equal(await requests(),3);
 await page.locator('#demoCloudOutage').uncheck();
 await save();await closed();assert.match(await result.innerText(),/Alert settings saved.*Cloud Push: Off · Email: On/);
 // Both controls operate on the same saved push setting; email is independent.
 const toggle=page.locator('#notification');
 const alerts=page.locator('#alertsDialog');
 const openAlerts=()=>page.locator('#tanks article').first().getByRole('button',{name:'Alerts',exact:true}).click();
 const closeAlerts=()=>page.locator('#cancelAlerts').click();
 const waitToggle=()=>page.waitForFunction(()=>!document.getElementById('notification').disabled);
 const verifySaved=async enabled=>{
  await open();assert.equal(await push.isChecked(),enabled);
  assert.equal(await email.isChecked(),true);assert.equal(await address.inputValue(),'demo@example.invalid');
 };
 const signBackIn=async()=>{
  const acct=page.locator('#cloudAccountSettings');
  await acct.getByRole('button',{name:'Sign Out',exact:true}).click();
  await acct.locator('summary').click();
  await acct.locator('[data-account-name]').fill('demo-account');
  await acct.locator('[data-account-password]').fill('demo-only');
  await acct.getByRole('button',{name:'Connect to Cloud',exact:true}).click();
  await page.waitForFunction(()=>!document.getElementById('cloudAccountSettings').open);
 };
 await page.evaluate(()=>{window.denyPermission=false;});
 await openAlerts();assert.equal(await toggle.innerText(),'Enable Phone Notifications');
 await toggle.click();await waitToggle();assert.equal(await toggle.innerText(),'Disable Phone Notifications');
 assert.equal(await requests(),4);assert.equal(await phonePref(),'true');
 assert.match(await alerts.locator('.dialog-status').innerText(),/Cloud push notifications enabled/);
 await closeAlerts();
 await verifySaved(true);await open();
 // Sign out and restore the session to prove API persistence, not just a checked box.
 await signBackIn();await verifySaved(true);await open();
 await openAlerts();await toggle.click();await waitToggle();
 assert.equal(await phonePref(),'false');assert.equal(await requests(),4);
 assert.match(await alerts.locator('.dialog-status').innerText(),/Cloud push notifications disabled/);
 await closeAlerts();await verifySaved(false);await open();
 await signBackIn();await verifySaved(false);await open();
 // A failed cloud update must report the mismatch, not silently change the saved checkbox.
 await page.locator('#demoCloudOutage').check();
 await openAlerts();await toggle.click();await waitToggle();
 assert.equal(await phonePref(),'true');
 assert.match(await alerts.locator('.dialog-status').innerText(),/Cloud push setting not saved.*unavailable/);
 await closeAlerts();await verifySaved(false);
 await page.locator('#demoCloudOutage').uncheck();
 await push.check();await save();await closed();
 assert.equal(await phonePref(),'true');
 assert.deepEqual(errors,[]);
 console.log('Cloud notification save regression passed: default push requests permission, email-only, persisted settings, permission denial, offline retry, collapse, bidirectional popup sync, persisted push, email preserved.');
}finally{await browser?.close();server.kill();}

