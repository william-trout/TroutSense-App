import assert from 'node:assert/strict';
import {pbkdf2Sync,createHmac,createDecipheriv,createECDH,createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
const base='http://127.0.0.1:4191/';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4191','--strictPort'],{stdio:'inherit'});
const code='BCDF-GHJK',id='1CDBD4401234',nonce='0123456789abcdef0123456789abcdef';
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
   const body=req.postDataJSON();assert.equal(body.relayId,id);assert.equal(body.ownershipCode,'BCDFGHJK');assert.equal(body.physical,true);assert.equal(body.pairingCode,'0123456789abcdef');
   account.relayIds=[id];relay={relayId:id,name:'My Relay',tankIds:[],health:null,lastSeen:null};
   data={account,claim:{relayId:id,networkPaired:true}};
  }else if(path==='/relays/'+id+'/nearby'&&m==='GET')data={sensors:[{sensorMac:'AA:BB:CC:DD:EE:FF',rssi:-35,observedAt:Date.now()}]};
  else if(path==='/relays'&&m==='GET')data={relays:relay?[relay]:[]};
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
 await page.locator('#networkRelaySetupId').fill(id+'-0123456789abcdef');
 await page.locator('#networkRelayCode').fill(code);
 await page.locator('#networkRelayUser').fill('hotspot-test');
 await page.locator('#networkRelayPassword').fill('test-only');
 await page.locator('#networkRelayConnect').click();
 await page.waitForFunction(()=>document.getElementById('networkRelayStatus').textContent.includes('Waiting for the relay'));
 assert.ok(requests.includes('POST /relay-claims'));
 relay.health={firmwareVersion:'0.1.18',wifiConnected:true,lastCloudContact:Date.now()};relay.lastSeen=Date.now();
 await page.locator('#networkRelayCheck').click();
 await page.waitForFunction(()=>document.getElementById('networkRelayStatus').textContent.includes('Relay online'));
 await page.locator('#networkRelayClose').click();
 await page.locator('#nearbyDevicesPanel').evaluate(e=>e.open=true);
 await page.locator('#relayDiscoverSensors').click();
 await page.waitForFunction(()=>document.getElementById('relayDiscoveryResults').textContent.includes('AA:BB:CC:DD:EE:FF'));
 assert.ok(requests.includes('GET /relays/'+id+'/nearby'));
 assert.ok(!requests.some(x=>x.includes('/physical-credential')));
 assert.deepEqual(errors,[]);
 console.log('Network-first relay registration and discovery passed without Web Bluetooth.');
}finally{await browser?.close();server.kill();}
