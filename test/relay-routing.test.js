import test from 'node:test';
import assert from 'node:assert/strict';
import {relayRequired} from '../src/relay-routing.js';
import {readFileSync} from 'node:fs';
test('registered relay wins on native and web; phone-only accounts retain direct BLE',()=>{
 for(const native of [true,false]){
  const base={native,realAccountMode:true,demoMode:false};
  assert.equal(relayRequired({...base,registry:[]}),false);
  assert.equal(relayRequired({...base,registry:[{relayId:'relay'}]}),true);
  assert.equal(relayRequired({...base,account:['relay']}),true);
  assert.equal(relayRequired({...base,cached:true,registry:[]}),true);
  assert.equal(relayRequired({...base,demoMode:true,cached:true}),false);
 }
 const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 assert.match(app,/function relayMode\(\)\{return relayRequired\(/);
 assert.match(app,/if\(relayMode\(\)\|\|phoneIsIOS\(\)\)throw Error/);
 assert.match(app,/monitor:installationEnabled&&monitoringWanted!==false&&!relayCoversAllTanks\(\)/);
});
