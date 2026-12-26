import test from 'node:test';
import assert from 'node:assert/strict';
import {DemoCloud,DEFAULT_CLOUD_URL,cloudUrl,DEMO_CLAIM_CODE,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,SAMPLE_EMAIL} from '../src/demo-cloud.js';
import {assignSensor,restoreAssignments} from '../src/relay.js';
import {MockCloudApi,API_PREFIX} from '../src/mock-cloud-api.js';
import {DEMO_RELAY_ID,DEMO_SENSORS} from '../src/demo-hardware.js';
const r={id:DEMO_RELAY_ID,provisioned:true,tankIds:['t']};
const t={id:'t',name:'Tank',sensorMac:DEMO_SENSORS[0].mac,fullMm:30,emptyMm:330,alert:{enabled:true,direction:'over',threshold:80,confirm:1,repeatMinutes:60,hysteresis:2}};
const reading=n=>({observedAt:n*60000,packetId:n,fingerprint:n.toString(16).padStart(2,'0'),distanceMm:30});
const upload=(c,n)=>c.upload(r.id,t.id,t.sensorMac,reading(n),n*60000);
test('cloud URL and mock account sign-in/registration',async()=>{
 const c=new DemoCloud();
 assert.throws(()=>cloudUrl('http://test.local'),/HTTPS/);
 assert.throws(()=>cloudUrl('https://user:pwd@test.local'),/HTTPS/);
 await c.authenticate(DEFAULT_CLOUD_URL,'Test','fake-password',true,null,'fixture@example.invalid');
 assert.equal(c.account.name,'Test');assert.equal(c.covered([r]),false);
 assert.equal(c.account.digest,undefined);
 c.signOut();
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'Test','bad-password',false),/Invalid/);
 await c.authenticate(DEFAULT_CLOUD_URL,'test','fake-password',false);
 assert.equal(c.signedIn,true);
});
test('relay ownership requires an account, correct code, and cannot be stolen',async()=>{
 const c=new DemoCloud();
 assert.throws(()=>c.claim(r.id,DEMO_CLAIM_CODE),/Sign in/);
 await c.sample();assert.equal(c.account.name,SAMPLE_ACCOUNT);
 assert.throws(()=>c.claim(r.id,'wrong'),/Invalid ownership/);
 assert.throws(()=>c.claim('not-a-mac',DEMO_CLAIM_CODE),/Invalid relay MAC/);
 c.claim(r.id,DEMO_CLAIM_CODE);
 assert.throws(()=>c.claim('010203040506',DEMO_CLAIM_CODE),/already been used/);
 assert.equal(c.covered([r]),true);assert.equal(c.covered([{...r,tankIds:[]}]),false);
 assert.equal(c.covered([{...r,provisioned:false}]),false);
 c.signOut();assert.equal(c.covered([r]),false);
 await c.authenticate(DEFAULT_CLOUD_URL,'Other','fake-password',true,null,'fixture@example.invalid');
 assert.throws(()=>c.claim(r.id,DEMO_CLAIM_CODE),/already registered/);
});
test('cloud receives relay data while phone signed out, with independent alert delivery and cooldown',async()=>{
 const c=new DemoCloud();await c.sample();
 assert.equal(upload(c,1),false);
 c.claim(r.id,DEMO_CLAIM_CODE);c.syncConfiguration(r,[t]);
 assert.throws(()=>c.saveAlerts({enableEmail:true,email:'invalid'},[r]),/valid alert email/);
 c.saveAlerts({enableEmail:true,email:'example@example.invalid',enablePush:true},[r]);
 c.signOut();
 assert.equal(upload(c,1),true);
 assert.equal(upload(c,1),false);
 upload(c,2);
 assert.equal(c.visibleEvents().length,0);
 await c.sample();assert.equal(c.pull().t.observedAt,120000);
 assert.deepEqual(c.refreshEvents(),[]);assert.equal(c.visibleEvents().length,1);
 assert.equal(c.alertState(t.id).active,true);
 upload(c,61);c.refreshEvents();
 assert.equal(c.visibleEvents().length,2);
 assert.equal(c.visibleEvents()[0].email,true);assert.equal(c.visibleEvents()[0].push,true);
 c.saveAlerts({enableEmail:false,email:'',enablePush:false},[r]);
 upload(c,121);c.refreshEvents();assert.equal(c.visibleEvents().length,2);
});
test('cloud cooldown starts only when an alert has a delivery channel',async()=>{
 const c=new DemoCloud();await c.sample();c.claim(r.id,DEMO_CLAIM_CODE);c.syncConfiguration(r,[t]);
 c.saveAlerts({enableEmail:false,email:'',enablePush:false},[r]);
 upload(c,1);c.pull();c.refreshEvents();
 assert.equal(c.alertState(t.id).active,true);assert.equal(c.alertState(t.id).lastSent,null);assert.equal(c.visibleEvents().length,0);
 c.saveAlerts({enableEmail:false,email:'',enablePush:true},[r]);upload(c,11);c.pull();
 assert.equal(c.refreshEvents()[0].kind,'initial');assert.equal(c.alertState(t.id).lastSent,11*60000);
 upload(c,21);assert.deepEqual(c.refreshEvents(),[]);
});
test('atomic provisioning does not create an account for an invalid claim; outage can recover',async()=>{
 const c=new DemoCloud();
 await assert.rejects(c.provision(DEFAULT_CLOUD_URL,'new','fake-password',r.id,'bad','fixture@example.invalid'),/Invalid ownership/);
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'new','fake-password',false),/Invalid demo account/);
 c.online=false;
 await assert.rejects(c.provision(DEFAULT_CLOUD_URL,'new','fake-password',r.id,DEMO_CLAIM_CODE,'fixture@example.invalid'),/unavailable/);
 c.online=true;
 await c.provision(DEFAULT_CLOUD_URL,'new','fake-password',r.id,DEMO_CLAIM_CODE,'fixture@example.invalid');
 c.syncConfiguration(r,[t]);assert.equal(upload(c,1),true);
 c.online=false;assert.deepEqual(c.pull(),{});assert.throws(()=>upload(c,2),/unavailable/);
 c.online=true;assert.equal(upload(c,2),true);assert.equal(c.pull().t.observedAt,120000);
 assert.ok(c.activity.some(x=>x.status===503));assert.ok(c.activity.every(x=>Object.keys(x).length===3));
});
test('wire API enforces user versus device authorization, assignment, account isolation and logout',async()=>{
 const api=new MockCloudApi();
 const req=(method,path,body=null,bearer='',now=60000)=>api.request({url:DEFAULT_CLOUD_URL,method,path:API_PREFIX+path,body,bearer,now});
 const a=await req('POST','/provision',{username:'owner',password:'fake-password',email:'fixture@example.invalid',relayId:r.id,ownershipCode:DEMO_CLAIM_CODE});
 assert.equal(a.status,201);
 const user=a.body.sessionToken,device=a.body.claim.deviceToken;
 assert.notEqual(user,device);assert.equal(a.body.account.digest,undefined);
 const path='/relays/'+r.id;
 assert.equal(req('PUT',path+'/configuration',{tanks:[t]},device).status,401);
 assert.equal(req('PUT',path+'/configuration',{tanks:[t]},user).status,200);
 const payload={tankId:t.id,sensorMac:t.sensorMac,reading:reading(1)};
 assert.equal(req('POST',path+'/readings',payload,user).status,401);
 assert.equal(req('POST',path+'/readings',{...payload,sensorMac:DEMO_SENSORS[1].mac},device).status,403);
 assert.equal(req('POST',path+'/readings',payload,device).body.accepted,true);
 assert.equal(req('POST',path+'/readings',payload,device).body.accepted,false);
 assert.equal(req('GET','/readings/latest',null,device).status,401);
 const other=await req('POST','/accounts',{username:'other',password:'fake-password',email:'fixture@example.invalid'});
 assert.deepEqual(req('GET','/readings/latest',null,other.body.sessionToken).body.readings,{});
 assert.equal(req('PUT',path+'/configuration',{tanks:[t]},other.body.sessionToken).status,403);
 assert.equal(req('DELETE','/sessions/current',null,user).status,200);
 assert.equal(req('GET','/readings/latest',null,user).status,401);
 assert.equal(req('POST',path+'/readings',{...payload,reading:reading(2)},device,120000).body.accepted,true);
});
test('single provisioning route signs in to an existing account and never overwrites its password',async()=>{
 const api=new MockCloudApi();
 const req=(path,body)=>api.request({url:DEFAULT_CLOUD_URL,method:'POST',path:API_PREFIX+path,body});
 const existing=await req('/accounts',{username:'Existing',password:'fake-password',email:'fixture@example.invalid'});
 const claim={username:'existing',password:'wrong-password',email:'fixture@example.invalid',relayId:r.id,ownershipCode:DEMO_CLAIM_CODE};
 assert.equal((await req('/provision',claim)).status,401);
 assert.equal((await req('/provision',{...claim,password:'fake-password',ownershipCode:'incorrect'})).status,403);
 const result=await req('/provision',{...claim,password:'fake-password',email:'',ownershipCode:'  demo-0010  '});
 assert.equal(result.status,200);
 assert.equal(result.body.account.id,existing.body.account.id);
 assert.ok(result.body.claim.deviceToken);
 assert.equal((await req('/sessions',{username:'Existing',password:'wrong-password'})).status,401);
 const stolen=await req('/provision',{...claim,username:'other',password:'other-password'});
 assert.equal(stolen.status,409);
 assert.equal((await req('/sessions',{username:'other',password:'other-password'})).status,401);
});
test('one-time pool binds a code to the first successful MAC, not a factory-known ID',async()=>{
 const api=new MockCloudApi();
 const provision=(relayId,ownershipCode,username='owner')=>api.request({url:DEFAULT_CLOUD_URL,method:'POST',path:API_PREFIX+'/provision',body:{username,password:'fake-password',email:'fixture@example.invalid',relayId,ownershipCode}});
 const [first,second]=await Promise.all([provision('ABCDEF123456',DEMO_CLAIM_CODE),provision('123456ABCDEF',DEMO_CLAIM_CODE,'other')]);
 const results=[first,second];
 assert.deepEqual(results.map(x=>x.status).sort(),[201,409]);
 const winner=results.find(x=>x.status===201),loser=results.find(x=>x.status===409);
 assert.equal(loser.body.error.code,'OWNERSHIP_CODE_USED');assert.equal(loser.body.error.field,'code');
 const winningMac=winner.body.claim.relayId,otherMac=winningMac==='ABCDEF123456'?'123456ABCDEF':'ABCDEF123456';
 assert.equal((await provision(winningMac,'DEMO-0011')).status,409);
 assert.equal((await provision(otherMac,'DEMO-0011',winner.body.account.name)).status,200);
 const invalid=await provision('FEDCBA987654','invalid');
 assert.equal(invalid.status,403);assert.equal(invalid.body.error.field,'code');
});

test('account-only configuration backup is isolated, revisioned and contains no readings',async()=>{
 const api=new MockCloudApi(),first=new DemoCloud(api),second=new DemoCloud(api),other=new DemoCloud(api);
 await first.authenticate(DEFAULT_CLOUD_URL,'shared','fake-password',true,null,'fixture@example.invalid');
 assert.deepEqual(first.readAccountConfiguration(),{tanks:null,revision:0});
 const definition={...t,color:'purple',reading:reading(1),browserId:'private'};
 const saved=first.saveAccountConfiguration([definition],0);
 assert.equal(saved.revision,1);
 assert.equal(saved.tanks[0].color,'purple');
 assert.equal(saved.tanks[0].sensorMac,t.sensorMac);
 assert.equal(saved.tanks[0].reading,undefined);
 assert.equal(saved.tanks[0].browserId,undefined);
 assert.deepEqual(first.pull(),{});
 await second.authenticate(DEFAULT_CLOUD_URL,'shared','fake-password',false);
 assert.deepEqual(second.readAccountConfiguration(),saved);
 const changed=second.saveAccountConfiguration([{...definition,name:'Renamed'}],1);
 assert.equal(changed.revision,2);
 assert.throws(()=>first.saveAccountConfiguration([definition],1),/changed/);
 assert.equal(first.readAccountConfiguration().tanks[0].name,'Renamed');
 await other.authenticate(DEFAULT_CLOUD_URL,'other','fake-password',true,null,'fixture@example.invalid');
 assert.deepEqual(other.readAccountConfiguration(),{tanks:null,revision:0});
 first.signOut();
 assert.throws(()=>first.readAccountConfiguration(),/Sign in/);
});

test('new account defaults to phone push, not email, and preserves explicit opt-out after sign in',async()=>{
 const c=new DemoCloud();await c.sample();
 assert.deepEqual(c.account.alerts,{enableEmail:false,email:'',enablePush:true});
 c.claim(r.id,DEMO_CLAIM_CODE);c.syncConfiguration(r,[t]);
 assert.equal(c.account.alerts.enablePush,true);
 c.saveAlerts({enableEmail:false,email:'',enablePush:false},[r]);
 c.signOut();await c.sample();
 assert.equal(c.account.alerts.enablePush,false);
 c.claim(r.id,DEMO_CLAIM_CODE);
 assert.equal(c.account.alerts.enablePush,false);
});
test('switching accounts preserves the current session on failure and protects relay ownership',async()=>{
 const api=new MockCloudApi(),c=new DemoCloud(api);
 await c.authenticate(DEFAULT_CLOUD_URL,'first','fake-password',true,null,'fixture@example.invalid');c.claim(r.id,DEMO_CLAIM_CODE);
 const first=c.active;
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'first','wrong-password',false),/Invalid/);
 assert.equal(c.active,first);
 await c.authenticate(DEFAULT_CLOUD_URL,'second','fake-password',true,null,'fixture@example.invalid');
 const second=c.active;
 assert.notEqual(first,second);assert.equal(c.owned(r.id),false);
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'second','fake-password',false,r.id),/different account/);
 assert.equal(c.active,second);
 await c.authenticate(DEFAULT_CLOUD_URL,'first','fake-password',false,r.id);
 assert.equal(c.active,first);assert.equal(c.owned(r.id),true);
});

test('account and provisioning validation agree with staging cloud credential policy',async()=>{
 const c=new DemoCloud();
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'Bill Trout','12345678',true,null,'fixture@example.invalid'),/Username must/);
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'ab','12345678',true,null,'fixture@example.invalid'),/Username must/);
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'Bill.Trout','1234567',true,null,'fixture@example.invalid'),/at least 8/);
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'Bill.Trout','x'.repeat(257),true,null,'fixture@example.invalid'),/256 UTF-8 bytes/);
 await c.authenticate(DEFAULT_CLOUD_URL,'Bill.Trout','12345678',true,null,'fixture@example.invalid');
 c.signOut();
 await c.authenticate(DEFAULT_CLOUD_URL,'bill.trout','12345678',false);
 assert.equal(c.account.name,'Bill.Trout');
 c.signOut();
 await assert.rejects(c.provision(DEFAULT_CLOUD_URL,'New User','12345678',r.id,DEMO_CLAIM_CODE,'fixture@example.invalid'),/Username must/);
 await assert.rejects(c.provision(DEFAULT_CLOUD_URL,'NewUser','1234567',r.id,DEMO_CLAIM_CODE,'fixture@example.invalid'),/at least 8/);
 await c.provision(DEFAULT_CLOUD_URL,'NewUser','12345678',r.id,DEMO_CLAIM_CODE,'fixture@example.invalid');
 assert.equal(c.account.name,'NewUser');
});

test('new account requires a valid recovery email; it stays independent of notification email',async()=>{
 const c=new DemoCloud();
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'email-test','password',true),/valid email/);
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'email-test','password',true,null,'invalid'),/valid email/);
 await c.authenticate(DEFAULT_CLOUD_URL,'email-test','password',true,null,'owner@example.invalid');
 assert.equal(c.account.email,'owner@example.invalid');assert.equal(c.account.emailVerified,true);
 assert.equal(c.account.alerts.email,'');assert.equal(c.account.alerts.enableEmail,false);
});

test('fresh emulated API accepts the built-in demo login but not arbitrary or incorrect credentials',async()=>{
 const c=new DemoCloud();
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,'incorrect',false),/Invalid demo account/);
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,'unknown-account',SAMPLE_PASSWORD,false),/Invalid demo account/);
 await c.authenticate(DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,false);
 assert.equal(c.account.email,SAMPLE_EMAIL);
 const owner=c.active;
 c.claim(r.id,DEMO_CLAIM_CODE);
 c.signOut();
 await c.authenticate(DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,false);
 assert.equal(c.active,owner);
 assert.equal(c.owned(r.id),true);
});
test('the fixture does not override an existing account password',async()=>{
 const c=new DemoCloud();
 await c.authenticate(DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,'custom-password',true,null,SAMPLE_EMAIL);
 c.signOut();
 await assert.rejects(c.authenticate(DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,false),/Invalid demo account/);
 await c.authenticate(DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,'custom-password',false);
});

test('notification preferences belong to the account before and after relay registration',async()=>{
 const api=new MockCloudApi(),a=new DemoCloud(api),b=new DemoCloud(api);
 const login=client=>client.authenticate(DEFAULT_CLOUD_URL,'account-one','demo-password',false);
 await a.authenticate(DEFAULT_CLOUD_URL,'account-one','demo-password',true,null,'recovery@example.invalid');
 await login(b);
 const prefs={enableEmail:true,email:'alerts@example.invalid',enablePush:false};
 a.saveAlerts(prefs);assert.deepEqual(b.refreshAlerts(),prefs);
 assert.equal(a.account.email,'recovery@example.invalid');
 assert.equal(b.covered([]),false);
 b.saveAlerts({...prefs,enableEmail:false});
 assert.deepEqual(a.refreshAlerts(),{...prefs,enableEmail:false});
 a.claim(r.id,DEMO_CLAIM_CODE);
 assert.deepEqual(a.account.alerts,{...prefs,enableEmail:false});
 b.signOut();assert.throws(()=>b.saveAlerts(prefs),/Sign in/);
 await b.authenticate(DEFAULT_CLOUD_URL,'account-two','demo-password',true,null,'recovery@example.invalid');
 assert.deepEqual(b.account.alerts,{enableEmail:false,email:'',enablePush:true});
 b.signOut();await login(b);assert.deepEqual(b.account.alerts,{...prefs,enableEmail:false});
});

test('adding a sensor updates only selected relays and routes its readings without a second setup',async()=>{
 const c=new DemoCloud();
 await c.provision(DEFAULT_CLOUD_URL,'owner','demo-password',r.id,DEMO_CLAIM_CODE,'owner@example.invalid');
 const relay={...r,tankIds:[]},other={id:'020000000011',tankIds:['previous']};
 const choices=new Map([[r.id,true],[other.id,false]]);
 const selected=assignSensor([relay,other],t.id,choices);
 assert.deepEqual(selected[0].tankIds,[t.id]);assert.equal(selected[1],other);
 assert.deepEqual(assignSensor(selected,t.id,choices),selected);
 assert.deepEqual(assignSensor(selected,t.id,new Map([[r.id,false]]))[0].tankIds,[]);
 assert.deepEqual(restoreAssignments(selected,{[t.id]:t.sensorMac},[{...t,id:'cloud-id'}])[0].tankIds,['cloud-id']);
 c.saveAccountConfiguration([t],0);
 c.syncConfiguration(selected[0],[t]);
 upload(c,1);assert.ok(c.pull()[t.id]);
 c.syncConfiguration(relay,[]);assert.equal(c.pull()[t.id],undefined);
});

test('relay registration takes notification choices and uses the authenticated account email by default',async()=>{
 const api=new MockCloudApi(),client=new DemoCloud(api);
 const provision=alerts=>client.provision(DEFAULT_CLOUD_URL,'customer','password1',r.id,DEMO_CLAIM_CODE,'customer@example.invalid',alerts);
 await assert.rejects(provision({enableEmail:true,email:'bad'}),{code:'INVALID_NOTIFICATION_SETTINGS'});
 assert.equal(client.signedIn,false);
 await provision({});
 assert.deepEqual(client.account.alerts,{enablePush:true,enableEmail:false,email:'customer@example.invalid'});
 const custom={enablePush:false,enableEmail:true,email:'other@example.invalid'};
 client.claim('020000000011','DEMO-0011',custom);
 assert.deepEqual(client.account.alerts,custom);
 const second=new DemoCloud(api);
 await second.provision(DEFAULT_CLOUD_URL,'customer','password1','020000000012','DEMO-0012','ignored@example.invalid',{});
 assert.deepEqual(second.account.alerts,custom);
 assert.equal(second.account.email,'customer@example.invalid');
});

 test('real app session survives a restart, validates with the Cloud, and clears on sign out',async()=>{
 const token='ab'.repeat(32),account={id:'owner',name:'Owner',url:'https://cloud.example',relayIds:['112233445566'],alerts:{}};
 let saved=null,expired=false;
 const storage={load:async()=>saved,save:async v=>{saved=v;},clear:async()=>{saved=null;}};
 const requests=[],api={online:true,activity:[],request:async r=>{requests.push(r);if(r.method==='POST')return {status:200,body:{sessionToken:token,account}};if(r.method==='DELETE')return {status:200,body:{}};return expired?{status:401,body:{error:{message:'Expired'}}}:{status:200,body:{account}};}};
 const first=new DemoCloud(api,storage);await first.authenticate(account.url,'Owner','Password123',false);
 assert.equal(saved,token);
 const reopened=new DemoCloud(api,storage);assert.equal(await reopened.restoreSession(account.url),true);assert.equal(reopened.owned('112233445566'),true);
 assert.equal(requests.at(-1).bearer,token);assert.equal(requests.at(-1).method,'GET');
 reopened.signOut();await Promise.resolve();assert.equal(saved,null);
 saved=token;expired=true;const rejected=new DemoCloud(api,storage);assert.equal(await rejected.restoreSession(account.url),false);assert.equal(saved,null);assert.equal(rejected.signedIn,false);
 });

test('relay registry ignores in-flight responses from before a new claim and remains authoritative',async()=>{
 const id='1CDBD4401234',account={id:'owner',name:'Owner',url:DEFAULT_CLOUD_URL,relayIds:[],alerts:{}};
 const relay={relayId:id,name:'My Relay',claimedAt:100,tankIds:[]};
 const pending=[];
 const api={online:true,activity:[],request({path}){
  if(path===API_PREFIX+'/sessions')return Promise.resolve({status:200,body:{sessionToken:'session',account:{...account}}});
  if(path===API_PREFIX+'/relay-claims')return Promise.resolve({status:200,body:{account:{...account,relayIds:[id]},claim:{relayId:id,networkPaired:true}}});
  if(path===API_PREFIX+'/relays')return new Promise(resolve=>pending.push(resolve));
  throw Error('Unexpected request '+path);
 }};
 const c=new DemoCloud(api);await c.authenticate(account.url,'Owner','test-password',false);
 const older=c.refreshRelays();
 await c.networkButtonClaim(id,'BCDFGHJK','a'.repeat(32));
 const current=c.refreshRelays();
 pending[1]({status:200,body:{relays:[relay]}});
 assert.deepEqual(await current,[relay]);assert.equal(c.relayState(id),relay);
 pending[0]({status:200,body:{relays:[]}});
 assert.equal(await older,null);assert.equal(c.owned(id),true);assert.deepEqual(c.account.relayIds,[id]);
 const removed=c.refreshRelays();pending[2]({status:200,body:{relays:[]}});
 assert.deepEqual(await removed,[]);assert.equal(c.owned(id),false);
});
