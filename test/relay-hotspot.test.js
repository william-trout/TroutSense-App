import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pbkdf2Sync,createHmac,createDecipheriv,createECDH,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {hotspotPassword,verifyHotspotTicket,buildHotspotPackage,buildLocalSensorPackage,parseHotspotTicket,factoryHotspotPassword,factoryTicket,parseFactoryDiscovery,factorySession,factoryWifiPackage,verifyFactoryWifi,factoryClaimPackage} from '../src/relay-hotspot.js';
const code='BCDF-GHJK',id='AABBCCDDEEFF',nonce='0123456789abcdef0123456789abcdef';
const key=pbkdf2Sync(code.replace('-',''),'TroutSense relay hotspot v1',120000,32,'sha256');
const hmac=message=>createHmac('sha256',key).update(message).digest();
const ticket='TS1.'+id+'.'+nonce+'.'+hmac('TroutSense hotspot ticket v1|'+id+'|'+nonce).toString('hex');
const token='a'.repeat(64),origin='https://tank-monitor.trout-william-p.workers.dev',iv=Buffer.alloc(12,7);
function decodePackage(value,device=id,challenge=nonce){
 const [prefix,n,i,t,c]=value.split('.');
 assert.equal(prefix,'TSB1');assert.equal(n,challenge);
 const d=createDecipheriv('aes-256-gcm',hmac('TroutSense hotspot bundle v1'),Buffer.from(i,'hex'));
 d.setAAD(Buffer.from(device+'|'+challenge));d.setAuthTag(Buffer.from(t,'hex'));
 return Buffer.concat([d.update(Buffer.from(c,'hex')),d.final()]).toString();
}
test('hotspot password and challenge use compatible PBKDF2 and HMAC construction',async()=>{
 assert.equal(await hotspotPassword(code),hmac('TroutSense hotspot WiFi v1').subarray(0,10).toString('hex'));
 assert.deepEqual(await verifyHotspotTicket(ticket,code),{id,nonce});
 assert.deepEqual(await verifyHotspotTicket(' '+ticket+'\n',code),{id,nonce});
 await assert.rejects(verifyHotspotTicket(ticket,'2345-6789'),/does not match/);
 await assert.rejects(verifyHotspotTicket(ticket.replace(id,'AABBCCDDEEFE'),code),/does not match/);
 assert.throws(()=>parseHotspotTicket(ticket.replace('TS1.','TS1x')),/complete setup challenge/);
});
test('relay-only credential is encrypted and cryptographically bound to device and challenge',async()=>{
 const packageText=await buildHotspotPackage(ticket,code,origin,token,iv);
 assert.ok(!packageText.includes(token));assert.ok(!packageText.includes(origin));
 assert.equal(decodePackage(packageText),'CLOUD '+token+' '+origin);
 assert.throws(()=>decodePackage(packageText,'AABBCCDDEEFE'));
 assert.throws(()=>decodePackage(packageText,id,'0'.repeat(32)));
 const tail=packageText.at(-1);assert.throws(()=>decodePackage(packageText.slice(0,-1)+(tail==='a'?'b':'a')));
 await assert.rejects(buildHotspotPackage(ticket,code,'https://example.com',token,iv),/Invalid relay-only/);
 await assert.rejects(buildHotspotPackage(ticket,code,origin,'not-a-token',iv),/Invalid relay-only/);
});
test('hotspot app registers only after verifying ownership and never invokes Bluetooth to register',()=>{
 const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const wizard=app.slice(app.indexOf("const hotspotPendingKey"),app.indexOf("function openRelay("));
 assert.match(html,/id="addRelayHotspot"/);assert.match(html,/id="relayHotspotDialog"/);
 assert.ok(wizard.indexOf('verifyHotspotTicket(ticket,code)')<wizard.indexOf('demoCloud.claim(id,code'));
 assert.doesNotMatch(wizard,/realBle\.|navigator\.bluetooth/);
 const registration=wizard.slice(wizard.indexOf('let networkRelayBusy'),wizard.indexOf('let discoveryBusy'));
 assert.doesNotMatch(registration,/saveRelaySettings\(|physicalCredential\(/);
 assert.match(wizard,/last<pending.after/);
 assert.match(wizard,/forgetPhysicalCredential\(id\)/);
});

test('factory setup derives a public discovery password and encrypts both phases; proof required before claim',async()=>{
 const dev=createECDH('prime256v1');dev.generateKeys();
 const challenge='TS2.'+id+'.'+nonce+'.'+dev.getPublicKey('hex');
 assert.equal(await factoryHotspotPassword('TroutSense-Setup-'+id),createHash('sha256').update('TroutSense setup WiFi v2|'+id).digest('hex').slice(0,20));
 const session=await factorySession(challenge,id);
 const shared=dev.computeSecret(Buffer.from(session.client,'hex'));
 const k=createHmac('sha256',shared).update('TroutSense setup v2|'+id+'|'+nonce).digest();
 function decrypt(text,phase){const [prefix,n,pub,i,t,c]=text.split('.');assert.equal(prefix,'TS2');assert.equal(n,nonce);assert.equal(pub,session.client);const d=createDecipheriv('aes-256-gcm',k,Buffer.from(i,'hex'));d.setAAD(Buffer.from(id+'|'+nonce+'|'+phase));d.setAuthTag(Buffer.from(t,'hex'));return Buffer.concat([d.update(Buffer.from(c,'hex')),d.final()]).toString();}
 const wifi=await factoryWifiPackage(session,'My WiFi','test-password');assert.equal(decrypt(wifi,'wifi'),'WIFI 4d792057694669 746573742d70617373776f7264');assert.throws(()=>decrypt(wifi,'claim'));assert.equal(decrypt(await factoryWifiPackage(session,'','',true),'wifi'),'RESUME');
 await assert.rejects(factoryClaimPackage(session,'bad',code,origin,token),/connection proof/);
 const proof='TSW2.'+nonce+'.'+createHmac('sha256',k).update('TroutSense WiFi connected v2|'+id+'|'+nonce).digest('hex');
 assert.deepEqual(await verifyFactoryWifi(session,proof),{id});
 assert.equal(decrypt(await factoryClaimPackage(session,proof,code,origin,token),'claim'),'OWN BCDFGHJK CLOUD '+token+' '+origin);
});

test('factory discovery shows saved and available networks while retaining the challenge',async()=>{
 const device=createECDH('prime256v1');device.generateKeys();
 const challenge='TS2.'+id+'.'+nonce+'.'+device.getPublicKey('hex');
 const value=challenge+'\nNETS.4d792057694669.4d792057694669:-30:1,4f70656e:-75:0';
 assert.deepEqual(parseFactoryDiscovery(value),{current:'My WiFi',networks:[{ssid:'My WiFi',rssi:-30,secured:true},{ssid:'Open',rssi:-75,secured:false}]});
 assert.deepEqual(parseFactoryDiscovery(challenge),{current:'',networks:[]});
 assert.deepEqual(factoryTicket(value),factoryTicket(challenge));
 assert.equal((await factorySession(value,id)).id,id);
 assert.throws(()=>parseFactoryDiscovery(challenge+'\nNETS..bad'),/Invalid network list/);
});

test('registered sensor credential can be handed to a local relay without Cloud',async()=>{
 const credential={sensorMac:'123456789ABC',privateKey:'ab'.repeat(32),certificate:'cd'.repeat(64)};
 const bundle=await buildLocalSensorPackage(ticket,code,credential,iv);
 assert(!bundle.includes(credential.privateKey));assert(!bundle.includes(credential.certificate));
 assert.equal(decodePackage(bundle),'KEY '+credential.sensorMac+' '+credential.privateKey+' '+credential.certificate);
 assert.throws(()=>decodePackage(bundle,'AABBCCDDEEFE'));
 await assert.rejects(buildLocalSensorPackage(ticket,'2345-6789',credential,iv),/does not match/);
});

test('relay registration backup decrypts only with the correct relay code and imports accountless ownership without BLE',async()=>{
 const {createCipheriv}=await import('node:crypto');
 const {openSensorBackup}=await import('../src/relay-hotspot.js');
 const {sensorAuthorization}=await import('../src/sensor-auth.js');
 const owner=createECDH('prime256v1');owner.generateKeys();
 const sensor='D4C2D151CB2C',credential='12'.repeat(32);
 const clear=['TSS1',sensor,credential,owner.getPrivateKey('hex').padStart(64,'0'),owner.getPublicKey('hex'),'ab'.repeat(64)].join('.');
 const cipher=createCipheriv('aes-256-gcm',hmac('TroutSense sensor backup v1'),iv);
 cipher.setAAD(Buffer.from(id+'|sensor-backup'));
 const sealed=Buffer.concat([cipher.update(clear),cipher.final()]);
 const text=['TSR1',id,iv.toString('hex'),cipher.getAuthTag().toString('hex'),sealed.toString('hex')].join('.');
 assert.ok(!text.includes(credential));
 assert.deepEqual(await openSensorBackup(text,code),{relayId:id,backup:clear});
 await assert.rejects(openSensorBackup(text,'2345-6789'),/does not match/);
 await assert.rejects(openSensorBackup(text.replace(id,'AABBCCDDEEFE'),code),/does not match/);
 const rows=new Map(),storage={getItem:k=>rows.get(k),setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)};
 let requests=0;
 const auth=sensorAuthorization({storage,url:origin,fetcher:async(u,opts)=>{
  requests++;assert.match(u,/request-release$/);assert.equal(JSON.parse(opts.body).credential,credential);
  return new Response(JSON.stringify({ok:true,removalPending:true}));
 }});
 assert.equal(await auth.importLocalBackup(clear),sensor);
 assert.equal(auth.owns(sensor),true);assert.equal(requests,0);
 await auth.requestRelease(sensor);assert.equal(auth.owns(sensor),false);assert.equal(requests,1);
});
