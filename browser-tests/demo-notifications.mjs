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
 await page.goto(base+'?demo=1');
 await page.locator('#demoPause').click();
 await page.locator('#demoSamples').click();
 await page.locator('#monitorSetup > summary').click();
 await page.getByText('Phone Notifications',{exact:true}).and(page.locator('summary')).click();
 const toggle=page.locator('#notification');
 const calls=()=>page.evaluate(()=>window.notificationCalls);
 const step=()=>page.locator('#demoStep').click();
 await toggle.click();
 await page.waitForFunction(()=>!document.getElementById('notification').disabled&&window.permissionRequests===1);
 assert.equal(await toggle.innerText(),'Enable Phone Notifications');
 assert.match(await page.locator('#status').innerText(),/not allowed or supported/);
 // Configure an immediate alert for one tank; the other sample thresholds remain unchanged.
 const fresh=page.locator('[data-tank-id="demo-fresh"]');
 await fresh.getByRole('button',{name:'Alerts',exact:true}).click();
 await page.locator('#alertForm input[name="threshold"]').fill('100');
 await page.locator('#alertForm input[name="confirm"]').fill('1');
 await page.locator('#alertForm').getByRole('button',{name:'Save',exact:true}).click();
 await step();
 assert.deepEqual(await calls(),[]);
 assert.equal(await page.locator('#alertNotices').isVisible(),true);
 await page.evaluate(()=>{window.denyDemoPermission=false;});
 await toggle.click();
 await page.waitForFunction(()=>document.getElementById('notification').textContent==='Disable Phone Notifications');
 assert.match(await page.locator('#phoneNotificationStatus').innerText(),/Real phone notifications/);
 assert.equal(await page.evaluate(()=>window.permissionRequests),2);
 assert.equal(await page.locator('#alertNotices').isHidden(),true);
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
 // Opting out stops future real notifications but simulated alerts continue.
 await toggle.click();
 const total=(await calls()).length;
 for(let i=0;i<6;i++)await step();
 assert.equal((await calls()).length,total);
 assert.match(await page.locator('#demoEvents').innerText(),/\+130 min · REPEAT · Fresh water/i);
 assert.equal(await page.locator('#alertNotices').isVisible(),true);
 // Even when opt-in is enabled, simulated cloud readings do not send real messages.
 await toggle.click();
 await page.waitForFunction(()=>document.getElementById('notification').textContent==='Disable Phone Notifications');
 await page.locator('#demoSampleRelay').click();
 await page.locator('#cloudAccountDialog').waitFor();
 await page.locator('#relayClaimCode').fill('DEMO-0010');
 await page.locator('#cloud input[name="account"]').fill('notify-demo');
 await page.locator('#cloud input[name="password"]').fill('demo-only');
 await page.locator('#cloud').getByRole('button',{name:'Create Account & Provision'}).click();
 await page.locator('#cloudAccountDialog').waitFor({state:'hidden'});
 await page.locator('#demoPhoneRange').uncheck();
 for(let i=0;i<8;i++)await step();
 assert.equal((await calls()).length,total);
 // Existing explicit sample notification works even after turning automatic alerts off.
 await toggle.click();
 await page.locator('#demoNotify').click();
 await page.waitForFunction(n=>window.notificationCalls.length===n+1,total);
 assert.match((await calls()).at(-1).body,/demonstration/i);
 await page.locator('#testPhoneNotification').click();
 await page.waitForFunction(n=>window.notificationCalls.length===n+2,total);
 assert.match(await page.locator('#phoneNotificationResult').textContent(),/swipe down/i);
 // Demo never sets live opt-in; reload also revokes the in-memory demo opt-in.
 assert.equal(await page.evaluate(()=>localStorage.getItem('localNotifications')),null);
 await page.reload();
 await page.waitForFunction(()=>document.getElementById('notification')?.textContent==='Enable Phone Notifications'&&document.getElementById('phoneNotificationStatus')?.textContent==='Not enabled.');
 assert.equal(await toggle.textContent(),'Enable Phone Notifications');
 assert.deepEqual(errors,[]);
 console.log('Demo notification browser regression passed: permission denial, explicit opt-in, cooldown, opt-out, no real cloud push, sample, no duplicate in-page alert, reset and direct-page service worker.');
}finally{await browser?.close();server.kill();}
