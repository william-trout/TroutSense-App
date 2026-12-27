import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {packet,MODEL,SMP_SERVICE,OTA_SERVICE} from '../src/smp.js';
const base='http://127.0.0.1:4177/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4177','--strictPort'],{stdio:'inherit'});
let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({headless:true,...(process.env.DEMO_CHROMIUM?{executablePath:process.env.DEMO_CHROMIUM,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:384,height:680},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const scrollY=()=>page.evaluate(()=>window.scrollY);
 const waitLock=async locked=>page.waitForFunction(x=>document.documentElement.classList.contains('modal-open')===x,locked);
 const modalTop=selector=>page.locator(selector).evaluate(e=>e.scrollTop);
 const wheel=async(x,y,delta)=>{await page.mouse.move(x,y);await page.mouse.wheel(0,delta);await page.waitForTimeout(120);};
 const assertModalWheel=async selector=>{
  await waitLock(true);
  const y=await scrollY(),dialog=page.locator(selector);
  await dialog.evaluate(e=>e.scrollTop=0);
  const max=await dialog.evaluate(e=>e.scrollHeight-e.clientHeight);assert.ok(max>0);
  await wheel(3,3,250);assert.ok(await modalTop(selector)>0);assert.equal(await scrollY(),y);
  await dialog.evaluate(e=>e.scrollTop=e.scrollHeight);
  await wheel(3,3,1000);assert.ok(Math.abs(await modalTop(selector)-max)<=1);assert.equal(await scrollY(),y);
  await wheel(3,3,-2000);assert.equal(await modalTop(selector),0);assert.equal(await scrollY(),y);
  const rect=await dialog.boundingBox();await wheel(rect.x+rect.width/2,rect.y+rect.height/2,200);
  assert.ok(await modalTop(selector)>0);assert.equal(await scrollY(),y);
 };
 await page.goto(base+'?demo=1');assert.equal(await page.locator('#demoSettings').getAttribute('open'),null);await page.locator('#demoSettings > summary').click();await page.locator('#myTanksPanel > summary').click();await page.locator('#demoPause').click();await page.locator('#demoSamples').click();
 await page.locator('#demoSampleRelay').click();assert.equal(await page.locator('#relayForm input[name=name]').inputValue(),'My Relay');
 await assertModalWheel('#relayDialog');
 // Touch drag inside the dialog, also with the underlying page locked.
 await page.locator('#relayDialog').evaluate(e=>e.scrollTop=0);
 const y=await scrollY(),r=await page.locator('#relayDialog').boundingBox(),x=Math.round(r.x+r.width/2),start=Math.round(r.y+r.height*.76);
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:start}]});
 for(let i=1;i<=6;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:start-i*35}]});await page.waitForTimeout(18);}
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await page.waitForTimeout(200);assert.ok(await modalTop('#relayDialog')>0);assert.equal(await scrollY(),y);
 await page.locator('#cancelRelay').click();await waitLock(false);
 await page.evaluate(()=>window.scrollTo(0,0));await wheel(3,300,400);assert.ok(await scrollY()>0);
 // Open a different type of modal while the dashboard is already scrolled.
 await page.locator('#tanks article').first().getByRole('button',{name:'Alerts',exact:true}).click();
 await waitLock(true);const alertY=await scrollY();await wheel(3,3,300);assert.equal(await scrollY(),alertY);
 await page.keyboard.press('Escape');await waitLock(false);
 // Exercise the live sensor firmware UI using a stub SMP response. No hardware writes.
 const response=Array.from(packet(1,1,0,0,{images:[{slot:0,version:'0.1.7',hash:new Uint8Array(32).fill(1),active:true,confirmed:true,bootable:true}]}));
 await page.addInitScript(({response,model,ota,smp})=>{
  if(location.search.includes('demo=1'))return;
  const ch=new EventTarget();ch.startNotifications=async()=>ch;
  ch.writeValueWithoutResponse=async bytes=>{
   if(bytes[0]!==0||bytes[4]!==0||bytes[5]!==1||bytes[7]!==0)throw Error('Unexpected firmware write');
   ch.value=new DataView(Uint8Array.from(response).buffer);ch.dispatchEvent(new Event('characteristicvaluechanged'));
  };
  const modelChar={readValue:async()=>new DataView(new TextEncoder().encode(model).buffer)};
  const server={getPrimaryService:async id=>{if(id!==ota&&id!==smp)throw new DOMException('Service not found','NotFoundError');return {getCharacteristic:async()=>id===ota?modelChar:ch};}};
  const device=new EventTarget();Object.assign(device,{id:'test-sensor',name:'XM126 - 02:00:00:00:AA:01',gatt:{connect:async()=>server,disconnect(){}}});
  const bt=new EventTarget();bt.requestDevice=async()=>device;bt.requestLEScan=async()=>({active:true,stop(){this.active=false;}});
  Object.defineProperty(navigator,'bluetooth',{value:bt,configurable:true});
 },{response,model:MODEL,ota:OTA_SERVICE,smp:SMP_SERVICE});
 const manifest=JSON.parse(readFileSync('public/firmware/manifest.json','utf8'));
 let catalog={...manifest,model:MODEL,version:'0.1.7'},downloads=0;
 await page.route('**/firmware/manifest.json',route=>route.fulfill({json:catalog}));
 await page.route('**/firmware/*.bin',route=>{downloads++;return route.abort();});
 await page.addInitScript(()=>{if(location.search.includes('demo=1'))return;localStorage.setItem('tanks',JSON.stringify([{id:'firmware-test',name:'Firmware Test',fullMm:40,emptyMm:254,alert:{enabled:false},radarMinutes:15}]));localStorage.setItem('tankSensorMacs',JSON.stringify({'firmware-test':'02:00:00:00:AA:01'}));localStorage.setItem('aliases',JSON.stringify({'firmware-test':'test-sensor'}));});
 await page.goto(base);
 await page.locator('#myTanksPanel').evaluate(e=>e.open=true);
 await page.locator('#tanks article').filter({hasText:'Firmware Test'}).getByRole('button',{name:'Setup',exact:true}).click();
 await page.locator('#tankFirmware').click();await waitLock(true);
 await assertModalWheel('#fwDialog');
 await page.locator('#fwSelect').click();
 await page.locator('#fwCheck').click();
 await page.locator('#noUpdatesDialog').waitFor();assert.match(await page.locator('#noUpdatesMessage').innerText(),/0\.1\.7.*No newer approved firmware/);
 assert.equal(await page.locator('#fwInstall').isDisabled(),true);
 // Closing the nested message must not unlock the dashboard while firmware stays open.
 await page.locator('#noUpdatesOK').click();await waitLock(true);assert.equal(await page.locator('#fwDialog').isVisible(),true);
 catalog={available:false};
 await page.locator('#fwCheck').click();await page.locator('#noUpdatesDialog').waitFor();
 assert.match(await page.locator('#noUpdatesMessage').innerText(),/No approved firmware update has been published yet/);
 await page.keyboard.press('Escape');await waitLock(true);
 assert.equal(await page.locator('#fwDialog').isVisible(),true);
 catalog={...manifest,model:'legacy-incompatible-model'};
 await page.locator('#fwCheck').click();await page.locator('#noUpdatesDialog').waitFor();
 assert.match(await page.locator('#noUpdatesMessage').innerText(),/No compatible approved firmware/);
 await page.locator('#noUpdatesOK').click();assert.equal(downloads,0);
 await page.locator('#fwClose').click();await waitLock(false);
 assert.deepEqual(errors,[]);
 console.log('Modal regression passed: wheel over panel/backdrop, touch drag, scroll bounds, Escape, page unlock, default relay name and sensor no-update nested dialog.');
}finally{await browser?.close();server.kill();}

