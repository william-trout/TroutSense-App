import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pbkdf2Sync,createHmac,createDecipheriv} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {hotspotPassword,verifyHotspotTicket,buildHotspotPackage,parseHotspotTicket} from '../src/relay-hotspot.js';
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
 assert.doesNotMatch(wizard,/realBle\.|navigator\.bluetooth|saveRelaySettings\(/);
 assert.match(wizard,/last<pending.after/);
 assert.match(wizard,/forgetPhysicalCredential\(id\)/);
});
