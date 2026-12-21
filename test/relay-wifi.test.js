import test from 'node:test';import assert from 'node:assert/strict';import {wifiCommand,decodeNetworks,writeChunks,wifiTrialCommand,connectRelayWifi} from '../src/relay-wifi.js';
test('Wi-Fi command bytes and validation',()=>{assert.equal(wifiCommand('Home Net','password'),'WIFI 486f6d65204e6574 70617373776f7264\n');assert.throws(()=>wifiCommand('x','short'));assert.throws(()=>wifiCommand('x'.repeat(33),'password'));});
test('scan names, channels and signal',()=>{assert.deepEqual(decodeNetworks('54657374,-70,6,3\n'),[{ssid:'Test',rssi:-70,channel:6,security:3}]);assert.throws(()=>decodeNetworks('zz,-60,1,0'));});
test('credential writes fit minimum ATT payload and preserve order',async()=>{const writes=[];const cmd=wifiCommand('Long Network Name','password123456');await writeChunks({write:async b=>writes.push(b)},cmd);assert.ok(writes.every(b=>b.length<=20));assert.equal(writes.map(b=>new TextDecoder().decode(b)).join(''),cmd);});

test('tagged setup cannot accept stale results; authenticates before sending credentials and again after restart',async()=>{
 let time=0,sessions=0;const token='1234abcd',writes=[];
 const result=await connectRelayWifi(async(fn,reconnecting)=>{sessions++;assert.equal(!!reconnecting,sessions>1);return fn({status:async()=> 'ACCEPTED'});},'112233445566','2345-6789','Home','password',()=>{},{token,now:()=>time,sleep:async ms=>{time+=ms;},authenticate:async(io,id,code)=>{assert.equal(code,'2345-6789');return {send:async m=>writes.push(m),result:async()=>sessions===2?'C:deadbeef|192.168.1.1':'C:'+token+'|192.168.1.10'};}});
 assert.deepEqual(result,{ip:'192.168.1.10'});assert.equal(sessions,3);assert.deepEqual(writes,[wifiTrialCommand(token,'Home','password').trimEnd()]);
});
test('authenticated failure is reported without saving success',async()=>{
 let time=0;const token='abcdef12';await assert.rejects(connectRelayWifi(async(fn)=>fn({status:async()=> 'ACCEPTED'}),'112233445566','2345-6789','Home','password',()=>{},{token,now:()=>time,sleep:async ms=>{time+=ms;},authenticate:async()=>({send:async()=>{},result:async()=> 'F:'+token+'|'})}),/four Wi-Fi attempts/);
});
test('wrong ownership code never submits credentials',async()=>{
 await assert.rejects(connectRelayWifi(async(fn)=>fn({}),'112233445566','2345-6789','Home','password',()=>{},{token:'abcdef12',authenticate:async()=>{throw Error('ownership code authentication failed');}}),/ownership code authentication failed/);
});

// A retry must prove the same physical device still has authenticated Wi-Fi.
test('verified Wi-Fi retry accepts only authenticated connected results',async()=>{
 const {verifyRelayWifi}=await import('../src/relay-wifi.js');
 const auth=async()=>({result:async()=> 'C:12345678|192.168.1.51'});
 assert.deepEqual(await verifyRelayWifi({},'1CDBD44511B4','2345-6789',auth),{ip:'192.168.1.51'});
 await assert.rejects(verifyRelayWifi({},'1CDBD44511B4','2345-6789',async()=>({result:async()=> 'F:12345678|192.168.1.51'})),/not currently verified/);
 await assert.rejects(verifyRelayWifi({},'1CDBD44511B4','2345-6789',async()=>{throw Error('wrong code')}),/wrong code/);
});

test('physical relay Cloud handoff sends credential only inside an authenticated command and requires saved ACK',async()=>{
 const {installRelayCredential,readRelayDiagnostics}=await import('../src/relay-wifi.js');
 let sent=[];const io={status:async()=> 'CLOUDOK'};
 const authenticate=async()=>({send:async m=>sent.push(m)});
 const key='a'.repeat(64);
 await installRelayCredential(io,'1CDBD44511B4','2345-6789','https://test.example',key,{authenticate});
 assert.deepEqual(sent,['CLOUD '+key+' https://test.example']);
 await assert.rejects(installRelayCredential({status:async()=> 'CLOUDFAIL'},'1CDBD44511B4','2345-6789','https://test.example',key,{authenticate}),/rejected/);
 await assert.rejects(installRelayCredential(io,'1CDBD44511B4','2345-6789','http://test.example',key,{authenticate}),/Invalid/);
 const d=await readRelayDiagnostics(io,'1CDBD44511B4','2345-6789',async()=>({diagnostic:async()=> '0.1.9,1,-67,300,2,200,70000,1,3'}));
 assert.equal(d.firmwareVersion,'0.1.9');assert.equal(d.wifiRssi,-67);assert.equal(d.cloudConfigured,true);assert.equal(d.queuedReadings,2);
});

test('credential rotation occurs only after successful Bluetooth ownership authentication',async()=>{const {installRelayCredential}=await import('../src/relay-wifi.js');const order=[];const args=[{status:async()=> 'CLOUDOK'},'1CDBD44511B4','2345-6789','https://test.example',async()=>{order.push('rotate');return 'a'.repeat(64);}];await assert.rejects(installRelayCredential(...args,{authenticate:async()=>{throw Error('auth failed')}}),/auth failed/);assert.deepEqual(order,[]);await installRelayCredential(...args,{authenticate:async()=>{order.push('authenticated');return {send:async()=>order.push('sent')};}});assert.deepEqual(order,['authenticated','rotate','sent']);});

 test('public diagnostics require no authentication and match the request token',async()=>{
 const {readPublicRelayDiagnostics}=await import('../src/relay-wifi.js');
 const value='0.1.13,1,-67,300,2,200,70000,1,3',writes=[];let page=0,reads=0;
 const io={write:async b=>{const v=new TextDecoder().decode(b);writes.push(v);if(v.startsWith('P:'))page=Number(v.slice(2));},status:async()=>++reads===1?'D:deadbeef:2':'D:1234abcd:2',data:async()=>value.slice(page*20,page*20+20)};
 const d=await readPublicRelayDiagnostics(io,{token:'1234abcd',sleep:async()=>{}});
 assert.equal(d.firmwareVersion,'0.1.13');assert.equal(d.cloudConfigured,true);
 assert.deepEqual(writes,['HEALTH:1234abcd\n','P:0','P:1']);
 await assert.rejects(readPublicRelayDiagnostics({...io,status:async()=> 'AUTHFAIL'},{token:'1234abcd'}),/0.1.13/);
 });
