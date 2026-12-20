import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const functions=app.slice(app.indexOf('function resetEmailControls('), app.indexOf("$('testCloudEmail').onclick="));
function setup(result){
 const elements=Object.fromEntries(['alertEmailVerification','sendAlertEmailCode','testCloudEmail','alertEmailCodeFields','alertEmailCode','cloudEmailDeliveryStatus'].map(key=>[key,{hidden:false,value:'',textContent:''}]));
 elements.cloudAlerts={elements:{enableEmail:{checked:true},email:{value:'alerts@example.com'}}};
 const context={realCloud:true,demoCloud:{signedIn:true,active:'user',emailStatus:async()=>result},alertDraft:false,emailStatusRequest:0,$:key=>elements[key]};
 runInNewContext(functions,context);
 context.resetEmailControls();
 return {elements,context};
}
test('verified email skips confirmation and exposes the email test',async()=>{
 const {elements:e,context:c}=setup({enabled:true,verified:true,ready:true,simulated:false});
 assert.equal(e.sendAlertEmailCode.hidden,true);
 assert.equal(e.testCloudEmail.hidden,true);
 await c.refreshEmailDeliveryStatus();
 assert.equal(e.sendAlertEmailCode.hidden,true);
 assert.equal(e.testCloudEmail.hidden,false);
 assert.match(e.cloudEmailDeliveryStatus.textContent,/Email confirmed/);
});
test('unverified email offers confirmation only; code entry survives status refresh',async()=>{
 const {elements:e,context:c}=setup({enabled:true,verified:false,ready:true,simulated:false});
 await c.refreshEmailDeliveryStatus();
 assert.equal(e.sendAlertEmailCode.hidden,false);
 assert.equal(e.testCloudEmail.hidden,true);
 assert.equal(e.alertEmailCodeFields.hidden,false);e.alertEmailCode.value='123';
 await c.refreshEmailDeliveryStatus();
 assert.equal(e.alertEmailCodeFields.hidden,false);
 assert.equal(e.alertEmailCode.value,'123');
 c.demoCloud.emailStatus=async()=>({enabled:true,verified:true,ready:true,simulated:false});
 await c.refreshEmailDeliveryStatus();
 assert.equal(e.sendAlertEmailCode.hidden,true);
 assert.equal(e.alertEmailCodeFields.hidden,true);
 assert.equal(e.testCloudEmail.hidden,false);
});
test('disabled, simulated, unavailable or unsaved email cannot expose confirmation or test',async()=>{
 for(const result of [
  {enabled:false,verified:true,ready:true},
  {enabled:true,verified:false,ready:true,simulated:true},
  {enabled:true,verified:true,ready:false},
 ]){
  const {elements:e,context:c}=setup(result);
  await c.refreshEmailDeliveryStatus();
  assert.equal(e.sendAlertEmailCode.hidden,true);
  assert.equal(e.testCloudEmail.hidden,true);
 }
 const {elements:e,context:c}=setup({enabled:true,verified:true,ready:true});
 await c.refreshEmailDeliveryStatus();
 e.cloudAlerts.elements.enableEmail.checked=false;c.resetEmailControls();
 assert.equal(e.alertEmailVerification.hidden,true);
 assert.equal(e.testCloudEmail.hidden,true);
});
test('outdated email status cannot expose controls after editing or switching accounts',async()=>{
 const {elements:e,context:c}=setup(null);
 let resolve; c.demoCloud.emailStatus=()=>new Promise(r=>{resolve=r;});
 const pending=c.refreshEmailDeliveryStatus();
 c.alertDraft=true;e.cloudAlerts.elements.email.value='other@example.com';c.resetEmailControls();
 resolve({enabled:true,verified:true,ready:true});await pending;
 assert.equal(e.testCloudEmail.hidden,true);
 assert.equal(e.sendAlertEmailCode.hidden,true);
});
test('save initiates verification once and pending or verified addresses do not resend',async()=>{
 for(const [verified,pending,expected] of [[false,false,1],[false,true,0],[true,false,0]]){
  const {elements:e,context:c}=setup({enabled:true,verified,pending,ready:true,simulated:false});
  let sent=0;c.demoCloud.requestAlertEmail=async()=>{sent++;return {status:'sent'};};
  await c.initiateAlertEmail();
  assert.equal(sent,expected);
  assert.equal(e.alertEmailCodeFields.hidden,verified);
 }
});
test('verification send failure keeps the code and resend controls available',async()=>{
 const {elements:e,context:c}=setup({enabled:true,verified:false,ready:true,simulated:false});
 c.demoCloud.requestAlertEmail=async()=>{throw Error('Mail unavailable');};
 assert.match(await c.initiateAlertEmail(),/Mail unavailable/);
 assert.equal(e.sendAlertEmailCode.hidden,false);
 assert.equal(e.alertEmailCodeFields.hidden,false);
});
