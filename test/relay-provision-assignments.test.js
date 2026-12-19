import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const helper=app.slice(app.indexOf('async function commitLiveRelaySetup('),app.indexOf('function restoreAccountTanks('));
test('provisioning keeps checked sensors when cloud tank IDs differ and verifies assignments',async()=>{
 const local=[{id:'localA',sensorMac:'02:00:00:00:00:01',name:'Fresh'},{id:'localB',sensorMac:'02:00:00:00:00:02',name:'Gray'}];
 let remote=[{id:'cloudA',sensorMac:local[0].sensorMac,name:'Existing Fresh'}],assigned=[],name='My Relay',revision=4,rendered;
 const cloud={active:'account',readAccountConfiguration:async()=>({revision,tanks:remote}),saveAccountConfiguration:async(tanks,expected)=>{assert.equal(expected,4);remote=tanks;return {revision:++revision};},refreshRelays:async()=>{},relayState:()=>({tankIds:assigned,name}),saveRelaySettings:async(id,tanks,newName,old,oldName)=>{assert.equal(id,'020000123456');assert.equal(oldName,name);assigned=tanks.map(t=>t.id);name=newName;}};
 const ctx={demoCloud:cloud,tankMacs:Object.fromEntries(local.map(t=>[t.id,t.sensorMac])),accountTankDefinitions:()=>local,restoreAccountTanks:()=>{},accountConfigSync:null,accountConfigurationOwner:null,liveAssignmentBaseline:new Map(),saveDemoRelay:(id,n,ids)=>{rendered=ids;}};
 runInNewContext(helper,ctx);
 await ctx.commitLiveRelaySetup('020000123456','My Relay',['localA','localB'],'Virtual WiFi');
 assert.deepEqual(Array.from(assigned),['cloudA','localB']);
 assert.deepEqual(Array.from(rendered),['cloudA','localB']);
 assert.equal(remote[0].name,'Existing Fresh');
 assert.equal(ctx.accountConfigSync.revision,5);
});
test('virtual relay MAC is stable across reloads and uses the previously resumed MAC',()=>{
 const fn=app.slice(app.indexOf('function persistentVirtualRelayMac('),app.indexOf('let demo=demoMode?'));
 const localStorage=new Map(),sessionStorage=new Map(),store=m=>({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)});
 let seed=0;const ctx={localStorage:store(localStorage),sessionStorage:store(sessionStorage),crypto:{getRandomValues:a=>a.fill(++seed)}};
 runInNewContext(fn,ctx);
 const first=ctx.persistentVirtualRelayMac();assert.equal(ctx.persistentVirtualRelayMac(),first);assert.equal(seed,1);
 localStorage.clear();sessionStorage.set('tankMonitor.virtualInstaller',JSON.stringify({account:'a',id:'020000123456'}));
 assert.equal(ctx.persistentVirtualRelayMac(),'020000123456');
});
