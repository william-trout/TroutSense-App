import test from 'node:test';
import assert from 'node:assert/strict';
import {appUpdateAvailable,setupAppUpdates} from '../src/app-updates.js';
test('app update versions are numeric, strict and forward only',()=>{
 assert.equal(appUpdateAvailable('0.1.139','0.1.140'),true);
 assert.equal(appUpdateAvailable('0.1.140','0.1.140'),false);
 assert.equal(appUpdateAvailable('0.1.140','0.1.139'),false);
 assert.equal(appUpdateAvailable('0.9.99','0.10.0'),true);
 assert.equal(appUpdateAvailable('0.1.139','0.1.140-rc1'),false);
});
function fixture(){
 const els=new Map();const doc={hidden:false,getElementById:id=>{if(!els.has(id))els.set(id,{hidden:true,open:false,addEventListener(){},showModal(){this.open=true},close(){this.open=false}});return els.get(id);},addEventListener(){}};
 return {doc,get:doc.getElementById};
}
test('app update checks on launch, shows available update, and requires explicit install',async()=>{
 const {doc,get}=fixture();let checks=0,installs=0,time=1000;
 const plugin={async check(){checks++;return {installed:'0.1.140',latest:'0.1.141',available:true}},async install(arg){installs++;assert.equal(arg.version,'0.1.141');return {status:'permission'}}};
 const controller=setupAppUpdates({native:true,plugin,doc,now:()=>time,schedule:()=>{}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(checks,1);assert.equal(installs,0);assert.equal(get('appUpdateBanner').hidden,false);assert.equal(get('appUpdateDialog').open,false);
 await controller.check();assert.equal(checks,1);
 get('openAppUpdate').onclick();assert.equal(get('appUpdateDialog').open,true);
 await get('installAppUpdate').onclick();assert.equal(installs,1);assert.match(get('appUpdateStatus').textContent,/Android settings/);
 time+=86400001;await controller.check();assert.equal(checks,2);
});
test('browser and demo do not call native updater',()=>{
 assert.equal(setupAppUpdates({native:false,plugin:{check(){throw Error('unexpected')}}}),null);
});
