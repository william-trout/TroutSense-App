import test from 'node:test';
import assert from 'node:assert/strict';
import {setupPwaInstall} from '../src/pwa-install.js';
function fixture({standalone=false,ios=false}={}){
 const events={},button={hidden:true,attributes:{},setAttribute(k,v){this.attributes[k]=v;},addEventListener(k,f){events[k]=f;}},help={hidden:true};
 const win={matchMedia:()=>({matches:standalone}),navigator:{userAgent:ios?'iPhone':'Android'},addEventListener(k,f){events[k]=f;}};
 return {win,doc:{getElementById:id=>id==='installPwa'?button:help},events,button,help};
}
test('installation button is hidden in native, demo, and standalone apps',()=>{
 for(const options of [{native:true},{demo:true},{standalone:true}]){const f=fixture(options);setupPwaInstall({...options,...f});assert.equal(f.button.hidden,true);}
});
test('browser can install using the deferred native prompt',async()=>{
 const f=fixture();setupPwaInstall(f);assert.equal(f.button.hidden,false);let prevented=false,prompted=false;
 f.events.beforeinstallprompt({preventDefault(){prevented=true;},async prompt(){prompted=true;},userChoice:Promise.resolve({outcome:'accepted'})});
 await f.events.click();assert.ok(prevented&&prompted);assert.equal(f.button.hidden,true);
});
test('Safari and unsupported browsers provide manual instructions',async()=>{
 for(const ios of [false,true]){const f=fixture({ios});setupPwaInstall(f);await f.events.click();assert.equal(f.help.hidden,false);assert.match(f.help.textContent,ios?/Safari.*Add to Home Screen/:/browser menu/);await f.events.click();assert.equal(f.help.hidden,true);}
});
