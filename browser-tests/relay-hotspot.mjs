import assert from 'node:assert/strict';
import {pbkdf2Sync,createHmac,createDecipheriv} from 'node:crypto';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
const base='http://127.0.0.1:4191/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4191','--strictPort'],{stdio:'inherit'});
const code='BCDF-GHJK',id='AABBCCDDEEFF',nonce='0123456789abcdef0123456789abcdef';
const key=pbkdf2Sync(code.replace('-',''),'TroutSense relay hotspot v1',120000,32,'sha256');
const mac=s=>createHmac('sha256',key).update(s).digest();
const ticket='TS1.'+id+'.'+nonce+'.'+mac('TroutSense hotspot ticket v1|'+id+'|'+nonce).toString('hex');
const origin='https://tank-monitor.trout-william-p.workers.dev',token='a'.repeat(64);
const account={id:'hotspot-test',name:'hotspot-test',url:origin,email:'test@example.test',relayIds:[],alerts:{enablePush:false,enableEmail:false}};
let relay=null,browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch({headless:true,...(process.env.DEMO_CHROMIUM?{executablePath:process.env.DEMO_CHROMIUM,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:384,height:832},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const requests=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{Object.defineProperty(navigator,'bluetooth',{value:undefined,configurable:true});});
 await page.route(origin+'/api/v1/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1',''),m=req.method();
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'};
  if(m==='OPTIONS'){await route.fulfill({status:204,headers});return;}
  requests.push(m+' '+path);
  let data;
  if(path==='/relay-account'&&m==='POST')data={sessionToken:'session',account};
  else if(path==='/relay-claims'&&m==='POST'){
   const body=req.postDataJSON();assert.equal(body.relayId,id);assert.equal(body.ownershipCode,'BCDFGHJK');assert.equal(body.physical,true);
   account.relayIds=[id];relay={relayId:id,name:'My Relay',tankIds:[],health:null,lastSeen:null};
   data={account,claim:{relayId:id,deviceToken:token}};
  }else if(path==='/relays'&&m==='GET')data={relays:relay?[relay]:[]};
  else if(path==='/configuration'&&m==='GET')data={revision:1,tanks:[]};
  else if(path==='/readings/latest'&&m==='GET')data={readings:{},alertStates:{}};
  else if(path==='/monitoring'&&m==='POST')data={monitorToken:'b'.repeat(64),accountId:account.id};
  else if(path==='/monitoring'&&m==='GET')data={accountId:account.id,configuration:{revision:1,tanks:[]},readings:{},alertStates:{},relays:relay?[relay]:[]};
  else if(path==='/sessions/current'&&m==='GET')data={account};
  else if(path==='/device-versions'&&m==='POST')data={ok:true};
  else if(path==='/notifications/events'&&m==='GET')data={events:[]};
  else {await route.fulfill({status:403,headers,json:{error:{message:'Unexpected test request'}}});return;}
  await route.fulfill({status:200,headers,json:data});
 });
 await page.goto(base);
 await page.locator('#myRelaysPanel > summary').click();
 await page.locator('#addRelayHotspot').click();
 await page.locator('#hotspotFactory').uncheck();
 await page.locator('#hotspotLegacyCode').fill(code);
 await page.locator('#hotspotPassword').click();
 await page.waitForFunction(()=>!document.getElementById('hotspotPasswordLabel').hidden);
 assert.equal(await page.locator('#hotspotPasswordValue').inputValue(),mac('TroutSense hotspot WiFi v1').subarray(0,10).toString('hex'));
 await page.locator('#hotspotTicket').fill(ticket.replace(id,'AABBCCDDEEFE'));
 await page.locator('#hotspotPrepare').click();
 await page.waitForFunction(()=>document.getElementById('hotspotStatus').textContent.includes('does not match'));
 assert.ok(!requests.includes('POST /relay-claims'));
 await page.locator('#hotspotTicket').fill(ticket);
 await page.locator('#hotspotUsername').fill('hotspot-test');
 await page.locator('#hotspotAccountPassword').fill('test-only');
 await page.locator('#hotspotPrepare').click();
 await page.waitForFunction(()=>!document.getElementById('hotspotBundleLabel').hidden);
 const [prefix,n,iv,tag,cipher]= (await page.locator('#hotspotBundle').inputValue()).split('.');
 assert.equal(prefix,'TSB1');assert.equal(n,nonce);
 const d=createDecipheriv('aes-256-gcm',mac('TroutSense hotspot bundle v1'),Buffer.from(iv,'hex'));
 d.setAAD(Buffer.from(id+'|'+nonce));d.setAuthTag(Buffer.from(tag,'hex'));
 assert.equal(Buffer.concat([d.update(Buffer.from(cipher,'hex')),d.final()]).toString(),'CLOUD '+token+' '+origin);
 await page.locator('#hotspotCheck').click();
 await page.waitForFunction(()=>document.getElementById('hotspotStatus').textContent.includes('Waiting for a fresh'));
 relay.health={firmwareVersion:'0.1.15',lastCloudContact:Date.now(),wifiConnected:true};
 relay.lastSeen=Date.now();
 await page.locator('#hotspotCheck').click();
 await page.waitForFunction(()=>document.getElementById('hotspotStatus').textContent.includes('Relay online'));
 assert.equal(await page.locator('#hotspotBundle').inputValue(),'');
 assert.ok(!requests.some(x=>x.startsWith('PUT /configuration')||x.includes('/configuration')&&x.startsWith('PUT /relays/')));
 assert.deepEqual(errors,[]);
 console.log('Hotspot browser test passed without Web Bluetooth.');
}finally{await browser?.close();server.kill();}
