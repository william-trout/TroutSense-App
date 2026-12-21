import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
const base='http://127.0.0.1:4176/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4176','--strictPort'],{stdio:'inherit'});
let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({headless:true,...(process.env.DEMO_CHROMIUM?{executablePath:process.env.DEMO_CHROMIUM,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'?demo=1');assert.equal(await page.locator('#demoSettings').getAttribute('open'),null);await page.locator('#demoSettings > summary').click();await page.locator('#myTanksPanel > summary').click();await page.locator('#demoPause').click();await page.locator('#demoSamples').click();
 await page.locator('#demoSampleRelay').click();
 await page.locator('#relayClaimCode').fill('DEMO-0010');
 await page.locator('#relayForm input[name="account"]').fill('owner');
 await page.locator('#relayForm input[name="password"]').fill('demo-only');
 await page.locator('#provisionRelay').click();await page.locator('#relayDialog').waitFor({state:'hidden'});
 const health=async()=>{await page.locator('#relays').getByRole('button',{name:'Health',exact:true}).click();await page.locator('#relayHealthDialog').waitFor();};
 const close=async()=>{await page.locator('#relayHealthClose').click();await page.locator('#relayHealthDialog').waitFor({state:'hidden'});};
 const step=async n=>{for(let i=0;i<n;i++)await page.locator('#demoStep').click();};
 const check=async()=>{await page.locator('#relayHealthFirmware > summary').click();await page.locator('#relayCheckFirmware').click();};
 await health();
 assert.equal(await page.locator('#relayHealthSource').count(),0);
 assert.equal(await page.locator('#relayHealthReception').isVisible(),true);
 assert.match(await page.locator('#relayHealthStats').innerText(),/Firmware: 0\.1\.0[\s\S]*Uptime:/);
 assert.match(await page.locator('#relayHealthStats').innerText(),/Wi-Fi Network: Demo RV Wi-Fi/);
 assert.match(await page.locator('#relayHealthStats').innerText(),/Last Cloud Contact: Just now/);
 assert.equal(await page.locator('#relayHealthSensors .diag-known-row').count(),3);
 await close();
 // Fail the next simulated Wi-Fi connection without asking for a password or changing the current network.
 await page.locator('#demoRelaySimulation > summary').click();
 await page.locator('#demoWifiFailure').check();
 await page.locator('#relays').getByRole('button',{name:'Setup',exact:true}).click();
 await page.locator('#relayNetwork').selectOption('Demo Hotspot');
 await page.locator('#saveRelay').click();
 await page.locator('#relay-error-relayNetwork').getByText(/Wi-Fi authentication failed/).waitFor();
 assert.equal(await page.locator('#relayNetwork').getAttribute('aria-invalid'),'true');
 await page.locator('#saveRelay').click();await page.locator('#relayDialog').waitFor({state:'hidden'});
 assert.equal(await page.locator('#demoWifiFailure').isChecked(),false);
 await health();assert.match(await page.locator('#relayHealthStats').innerText(),/Wi-Fi Network: Demo Hotspot/);await close();
 await page.locator('#demoPhoneRange').uncheck();await page.locator('#demoPhoneLAN').uncheck();
 // Cloud heartbeat remains fresh when one sensor stops reporting to the relay.
 await page.locator('#demoRelaySensorRange input').first().uncheck();await step(4);
 assert.equal(await page.locator('#tanks').getByText('Last Known • Stale',{exact:true}).count(),1);
 await health();assert.equal(await page.locator('#relayHealthReception').isVisible(),true);
 assert.match(await page.locator('#relayHealthSensors').innerText(),/No Recent Reception/);
 assert.match(await page.locator('#relayHealthStats').innerText(),/Last Cloud Contact: Just now/);await close();
 await page.locator('#demoRelaySensorRange input').first().check();await step(1);
 assert.equal(await page.locator('#tanks').getByText('Last Known • Stale',{exact:true}).count(),0);
 // Remote job is queued while Wi-Fi is offline; relay later picks up command.
 await page.locator('#demoRelayFailure').selectOption('boot');
 await page.locator('#demoRelayWiFi').click();
 await health();await check();
 assert.equal(await page.locator('#relayLocalInstall').isDisabled(),true);
 assert.equal(await page.locator('#relayCloudInstall').isEnabled(),true);
 page.once('dialog',d=>d.accept());await page.locator('#relayCloudInstall').click();
 assert.match(await page.locator('#relayFirmwareStatus').innerText(),/Waiting for relay/);await close();
 await step(1);await page.locator('#demoRelayWiFi').click();await step(5);
 await health();assert.match(await page.locator('#relayHealthStats').innerText(),/Firmware: 0\.1\.0/);
 assert.match(await page.locator('#relayFirmwareStatus').textContent(),/Previous version restored/);await close();
 // Same firmware can be retried locally with cloud unavailable.
 await page.locator('#demoPhoneLAN').check();
 await page.locator('#demoSettings').getByText('Cloud API Activity',{exact:true}).click();await page.locator('#demoCloudOutage').check();
 await health();await check();
 assert.equal(await page.locator('#relayCloudInstall').isDisabled(),true);
 assert.equal(await page.locator('#relayLocalInstall').isEnabled(),true);
 page.once('dialog',d=>d.accept());await page.locator('#relayLocalInstall').click();
 assert.match(await page.locator('#relayFirmwareStatus').innerText(),/Downloading/);await close();
 await step(6);
 await health();assert.match(await page.locator('#relayHealthStats').innerText(),/Firmware: 0\.1\.1/);
 assert.match(await page.locator('#relayFirmwareStatus').textContent(),/installed successfully/);
 await check();
 await page.locator('#noUpdatesDialog').waitFor();
 assert.match(await page.locator('#noUpdatesMessage').innerText(),/0\.1\.1.*No newer approved firmware/);
 await page.locator('#noUpdatesOK').click();
 await page.locator('#noUpdatesDialog').waitFor({state:'hidden'});
 assert.equal(await page.locator('#relayHealthDialog').isVisible(),true);
 assert.equal(await page.locator('#relayLocalInstall').isDisabled(),true);await close();
 await page.locator('#demoCloudOutage').uncheck();await step(1);
 assert.equal(await page.locator('#tanks').getByText('Last Known • Stale',{exact:true}).count(),0);
 await health();page.once('dialog',d=>d.accept());await page.locator('#relayRestart').click();await close();
 assert.match(await page.locator('#demoRelayStatus').innerText(),/Restarting/);
 await step(1);await health();assert.match(await page.locator('#relayHealthStats').innerText(),/Uptime: 0 min/);
 assert.match(await page.locator('#relayHealthStats').innerText(),/Firmware: 0\.1\.1/);
 await close();assert.deepEqual(errors,[]);
 console.log('Relay management browser test passed: health, Wi-Fi credentials, per-sensor reception, queued cloud update, rollback, local OTA, recovery and restart.');
}finally{await browser?.close();server.kill();}

