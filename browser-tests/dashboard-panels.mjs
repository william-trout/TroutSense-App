import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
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
 // All four persisted configuration states on real app startup.
 for(const [hasTank,hasRelay] of [[false,false],[true,false],[false,true],[true,true]]){
  await page.evaluate(({tank,relay,hasTank,hasRelay})=>{
   localStorage.setItem('tanks',JSON.stringify(hasTank?[tank]:[]));
   localStorage.setItem('relays',JSON.stringify(hasRelay?[relay]:[]));
   localStorage.setItem('monitoringWanted','false');
  },{tank,relay,hasTank,hasRelay});
  await page.reload();
  await assertPanels(hasTank,hasRelay,!hasTank||!hasRelay);
  assert.equal(await accountState.innerText(),(hasRelay?'Required':'Optional')+' · Not Signed In');
  assert.match(await account.locator('[data-account-help]').textContent(),hasRelay?/^Required for relay Cloud Notifications/:/^Optional/);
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
  assert.deepEqual(headingSizes,[styles[0][1]],'Every collapsible heading has the same font size');
  assert.equal(await account.locator('summary').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  assert.equal(await accountState.evaluate(e=>getComputedStyle(e).whiteSpace), 'normal');
 }
 await page.setViewportSize({width:384,height:832});
 // Demo has separate state. Discovery alone must not count as a defined device.
 await page.goto(base+'?demo=1');assert.equal(await page.locator('#demoSettings').getAttribute('open'),null);await page.locator('#demoSettings > summary').click();
 await page.getByText('4 Qualified Devices Found',{exact:true}).waitFor();
 await assertPanels(false,false,true);
 await page.locator('#demoSamples').click();
 await assertPanels(true,false,true);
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
 assert.equal(await accountState.innerText(),'Required · Not Signed In');
 assert.match(await account.locator('[data-account-help]').textContent(),/^Required.*Cloud Notifications/);
 assert.equal(await account.evaluate(e=>e.open),false);
 await toggle('cloudAccountSettings');
 await account.locator('[data-account-name]').fill('demo-account');
 await account.locator('[data-account-password]').fill('demo-only');
 await account.getByRole('button',{name:'Sign In',exact:true}).click();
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
 assert.equal(await accountState.innerText(),'Optional · Not Signed In');
 // Removing all tank definitions restores the initial panel defaults.
 for(let i=0;i<3;i++){
  await page.locator('#tanks article').first().getByRole('button',{name:'Setup',exact:true}).click();
  page.once('dialog',d=>d.accept());await page.locator('#removeTank').click();
  await page.locator('#editor').waitFor({state:'hidden'});
 }
 await assertPanels(false,false,true);
 assert.deepEqual(errors,[]);
 console.log('Dashboard disclosure regression passed: startup matrix, consistent account heading, required relay account, sign-out/in, independent manual panels, discovery/reading redraws, add and remove transitions.');
}finally{await browser?.close();server.kill();}

