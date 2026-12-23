import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
const base=process.env.DEMO_TEST_URL??'http://127.0.0.1:4187/';
const server=process.env.DEMO_TEST_URL?null:spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4187','--strictPort'],{stdio:'inherit'});
let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({headless:true,...(process.env.DEMO_CHROMIUM?{executablePath:process.env.DEMO_CHROMIUM,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'?demo=1');assert.equal(await page.locator('#demoSettings').getAttribute('open'),null);await page.locator('#demoSettings > summary').click();
 const settings=page.locator('#cloudAccountSettings');
 const helpDialog=page.locator('#demoAccountActionDialog');
 const explanations=[
  ['[data-forgot-username]','Forgot Username',/Recovery Email.*username\(s\)/],
  ['[data-forgot-password]','Forgot Password',/password reset link.*Recovery Email/],
  ['[data-account-settings]','Account Settings',/username, password, devices, and notification settings, but not Sensor Alerts/],
  ['[data-account-delete]','Delete Account',/Removes all information.*usernames, passwords, devices, and notification settings/]
 ];
 const explain=async panel=>{
  for(const [selector,title,message] of explanations){
   await panel.locator(selector).click();
   await helpDialog.waitFor();
   assert.equal(await helpDialog.locator('h2').innerText(),title);
   assert.match(await helpDialog.locator('#demoAccountActionMessage').innerText(),message);
   assert.equal(await page.locator('#deleteAccountDialog').isVisible(),false);
   await helpDialog.getByRole('button',{name:'Close',exact:true}).click();
   await helpDialog.waitFor({state:'hidden'});
  }
 };
 await settings.locator('summary').click();
 await explain(settings);
 assert.match(await settings.locator('summary').innerText(),/Not Signed In/);
 await settings.locator('summary').click();
 await page.locator('#cloudDetails > summary').click();
 assert.equal(await page.locator('#cloudSignIn').isVisible(),true);
 assert.equal(await page.locator('#cloudAlerts').isHidden(),true);
 await page.locator('#cloudDetails > summary').click();
 assert.equal(await settings.getAttribute('open'),null);
 await page.locator('#demoSamples').click();
 assert.match(await page.locator('#tanks article').first().innerText(),/Bluetooth: XM126 - 02:00:00:00:00:01/);
 assert.doesNotMatch(await page.locator('#tanks article').first().innerText(),/demo-sensor-1|Device ID:| · ID:/);
 // A fresh emulator creates the prefilled sample account and relay in one action.
 await page.locator('#demoSampleRelay').click();
 assert.equal(await page.locator('#relayCloudDetails button').filter({hasText:/Sign In|Create Account|Verify Email/}).count(),0);
 await page.locator('#provisionRelay').click();
 await page.locator('#relayDialog').waitFor({state:'hidden'});
 await page.locator('#cloudDetails > summary').click();
 assert.match(await page.locator('#cloudStatus').innerText(),/demo-account/);
 await page.reload();assert.equal(await page.locator('#demoSettings').getAttribute('open'),null);await page.locator('#demoSettings > summary').click();
 await page.locator('#demoSamples').click();
 await page.locator('#tanks article').first().getByRole('button',{name:'Setup'}).click();
 const tankPanel=page.locator('#tankCloudAccount');
 assert.equal(await tankPanel.getAttribute('open'),null);
 const waitCollapsed=async panel=>page.waitForFunction(id=>!document.getElementById(id).open,await panel.getAttribute('id'));
 const signIn=async(panel,name,password,create=false)=>{
  await panel.locator('[data-account-name]').fill(name);
  await panel.locator('[data-account-password]').fill(password);
  if(create) await panel.locator('[data-account-email]').fill(name+'@example.invalid');
  assert.equal(await panel.getByRole('button',{name:'Create Account',exact:true}).count(),0);
  await panel.getByRole('button',{name:'Connect to Cloud',exact:true}).click();
  await waitCollapsed(panel);
  assert.match(await panel.locator('summary').innerText(),new RegExp(name));
 };
 await tankPanel.locator('summary').click();
 await signIn(tankPanel,'shared-demo','example-demo-password',true);
 assert.equal(await tankPanel.locator('[data-account-password]').inputValue(),'');
 assert.equal(await page.locator('#editor').isVisible(),true);
 // A signed-in panel still offers account fields; the password is never populated.
 await tankPanel.locator('summary').click();
 assert.equal(await tankPanel.locator('[data-account-name]').inputValue(),'shared-demo');
 await explain(tankPanel);
 assert.match(await tankPanel.locator('summary').innerText(),/shared-demo/);
 assert.equal(await tankPanel.locator('[data-account-password]').isVisible(),true);
 assert.equal(await tankPanel.locator('[data-account-password]').inputValue(),'');
 const password=tankPanel.locator('[data-account-password]');
 await password.fill('not-stored');
 await tankPanel.getByRole('button',{name:'Show Password',exact:true}).click();
 assert.equal(await password.getAttribute('type'),'text');
 await tankPanel.getByRole('button',{name:'Hide Password',exact:true}).click();
 assert.equal(await password.getAttribute('type'),'password');
 await tankPanel.locator('summary').click();
 await page.waitForFunction(()=>document.getElementById('tankCloudAccountPassword').value==='');
 await tankPanel.getByRole('button',{name:'Sign Out',exact:true}).click();
 assert.equal(await tankPanel.getAttribute('open'),null);
 assert.match(await tankPanel.locator('summary').innerText(),/Not Signed In/);
 await tankPanel.locator('summary').click();
 await signIn(tankPanel,'shared-demo','example-demo-password');
 await page.locator('#cancel').click();
 assert.match(await settings.locator('summary').innerText(),/shared-demo/);
 assert.equal(await settings.getAttribute('open'),null);
 assert.equal(await settings.getByRole('button',{name:'Sign Out',exact:true}).isVisible(),true);
 assert.equal(await page.locator('#cloudSetup').isVisible(),true);
 await page.locator('#cloudDetails > summary').click();
 assert.equal(await page.locator('#pull,#refreshCloudSettings,#disconnectMonitoring,#revokeMonitoring').count(),0);
 assert.equal(await page.locator('#cloudAlerts input[name=enablePush]').isChecked(),true);
 assert.equal(await page.locator('#cloudAlerts input[name=enableEmail]').isChecked(),false);
 assert.equal(await page.locator('#cloudAlerts input[name=email]').isVisible(),true);
 await page.locator('#cloudDetails > summary').click();
 // Account-only setup stores configuration, not measurements.
 await page.locator('#demoSettings details').filter({hasText:'Cloud API Activity'}).first().locator('summary').click();
 assert.match(await page.locator('#demoApiLog').innerText(),/PUT \/api\/v1\/configuration → 200/);
 assert.doesNotMatch(await page.locator('#demoApiLog').innerText(),/POST .*\/readings/);
 // Account switch from the main panel uses the same session. Decline copying
 // the original account's tank settings to a different account.
 await settings.locator('summary').click();
 assert.equal(await settings.locator('[data-account-name]').inputValue(),'shared-demo');
 page.once('dialog',d=>d.dismiss());
 await signIn(settings,'other-demo','other-demo-password',true);
 await settings.locator('summary').click();
 await signIn(settings,'shared-demo','example-demo-password');
 await settings.getByRole('button',{name:'Sign Out',exact:true}).click();
 assert.equal(await settings.getAttribute('open'),null);
 await settings.locator('summary').click();
 await signIn(settings,'shared-demo','example-demo-password');
 await page.locator('#demoSampleRelay').click();
 assert.equal(await page.locator('#relayCloudDetails').getAttribute('open'),null);
 assert.equal(await page.locator('#relayAccountSummary').isHidden(),true);
 assert.equal(await page.locator('#relayCloudPassword').isHidden(),true);
 assert.equal(await page.locator('#relayCloudPassword').inputValue(),'');
 assert.equal(await page.locator('#relayClaimCode').isVisible(),true);
 const relayPrefs=page.locator('#relayNotifications');
 assert.equal(await relayPrefs.isVisible(),true);
 assert.equal(await relayPrefs.locator('[name=notificationEmail]').inputValue(),'shared-demo@example.invalid');
 assert.equal(await relayPrefs.locator('[name=enablePush]').isChecked(),true);
 assert.equal(await relayPrefs.locator('[name=enableEmail]').isChecked(),false);
 assert.doesNotMatch(await page.locator('#relayForm').innerText(),/Refresh Cloud Settings|Cloud URL|Sign Out/);
 await relayPrefs.locator('[name=enablePush]').uncheck();
 await relayPrefs.locator('[name=enableEmail]').check();
 await page.locator('#provisionRelay').click();
 await page.locator('#relayDialog').waitFor({state:'hidden'});
 assert.match(await page.locator('#cloudStatus').textContent(),/shared-demo.*Relay registered/);
 assert.doesNotMatch(await page.locator('#cloudStatus').textContent(),/https?:\/\/|emulated-api/);
 assert.equal(await page.locator('#cloudAccountSettings [data-account-url]').getAttribute('type'),'hidden');
 assert.equal(await page.locator('#tankCloudAccount [data-account-url]').getAttribute('type'),'hidden');
 assert.equal(await page.locator('#cloud input[name=url]').getAttribute('type'),'hidden');
 assert.equal(await page.locator('#relayCloudPassword').inputValue(),'');
 await page.locator('#cloudDetails > summary').click();
 await page.getByText('Cloud settings refreshed.',{exact:true}).waitFor();
 assert.equal(await page.locator('#cloudAlerts input[name=enablePush]').isChecked(),false);
 assert.equal(await page.locator('#cloudAlerts input[name=enableEmail]').isChecked(),true);
 assert.equal(await page.locator('#cloudAlerts input[name=email]').inputValue(),'shared-demo@example.invalid');
 assert.equal(await page.evaluate(()=>[...Object.values(localStorage),...Object.values(sessionStorage)].some(x=>x.includes('example-demo-password')||x.includes('shared-demo'))),false);
 // Install the relay first, then make both assignment choices in Tank Setup.
 await page.reload();
 await page.locator('#relayDevices').getByRole('button',{name:'Add Relay'}).click();
 await page.locator('#provisionRelay').click();
 await page.locator('#relayDialog').waitFor({state:'hidden'});
 const setupSensor=async (suffix,name,useRelay)=>{
  const nearby=page.locator('#nearbyDevicesPanel');
  if(!await nearby.evaluate(e=>e.open))await nearby.locator('summary').first().click();
  const card=page.locator('#devices .scan-device').filter({hasText:'02:00:00:00:00:'+suffix});
  const mac='02:00:00:00:00:'+suffix;
  assert.equal((await card.innerText()).split(mac).length,2,'show the MAC once in Nearby Devices');
  await card.getByRole('button',{name:'Set Up Tank'}).click();
  const identity=await page.locator('#setupSensor').innerText();
  assert.equal(identity.split(mac).length,2,'show the MAC once in Tank Setup');
  assert.doesNotMatch(identity,/Device ID:/);
  const full=await page.locator('#tankForm input[name=full]').boundingBox(),empty=await page.locator('#tankForm input[name=empty]').boundingBox();
  assert.ok(full&&empty&&Math.abs(full.y-empty.y)<1&&full.x+full.width<=empty.x,'distance fields are side by side');
  await page.locator('#tankForm input[name=name]').fill(name);
  assert.equal(await page.locator('#tankRelaySetup').evaluate(e=>e.open),false);
  await page.locator('#tankRelaySetup summary').click();
  const choice=page.locator('#tankRelayChoices input');
  assert.equal(await choice.isChecked(),true);
  if(!useRelay)await choice.uncheck();
  await page.locator('#tankForm').getByRole('button',{name:'Save',exact:true}).click();
  await page.locator('#editor').waitFor({state:'hidden'});
 };
 await setupSensor('01','Relay Water',true);
 await setupSensor('02','Phone Water',false);
 assert.match(await page.locator('#relays').innerText(),/Assigned Tanks: Relay Water/);
 assert.doesNotMatch(await page.locator('#relays').innerText(),/Phone Water/);
 await page.locator('#relays').getByRole('button',{name:'Setup',exact:true}).click();
 assert.equal(await page.locator('#relayTankChoices input:checked').count(),1);
 assert.match(await page.locator('#relayTankChoices label').filter({has:page.locator('input:checked')}).innerText(),/Relay Water/);
 await page.locator('#cancelRelay').click();
 // Live API Demo uses the actual Cloud navigation, not the explanatory dialogs.
 const live=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await live.goto(base+'?demo=1&demoApi=live');
 const livePanel=live.locator('#cloudAccountSettings');await livePanel.locator('summary').click();
 for(const [selector,path] of [['[data-forgot-username]','/forgot-username'],['[data-forgot-password]','/forgot-password'],['[data-account-settings]','/account']]){
  const link=livePanel.locator(selector);assert.equal(await link.isVisible(),true);
  assert.equal(new URL(await link.getAttribute('href')).pathname,path);
  assert.equal(await link.getAttribute('target'),'_blank');
 }
 assert.equal(await livePanel.locator('[data-account-delete]').isHidden(),true);
 assert.equal(await live.locator('#demoAccountActionDialog').isVisible(),false);
 await live.close();
 assert.deepEqual(errors,[]);
 console.log('Cloud account browser checks passed');
}finally{await browser?.close();server?.kill();}

