import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {submitSupportMessage} from '../src/support-message.js';

test('support matches the dashboard disclosure style and recovery links appear in all account panels',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/<section class="dashboard-section"><details class="dashboard-panel"><summary id="openSupport" aria-haspopup="dialog" aria-controls="supportDialog">Support<\/summary><\/details><\/section>/);
  assert.equal((html.match(/data-forgot-username/g)||[]).length,(html.match(/data-forgot-password/g)||[]).length);
  assert.match(html,/data-forgot-username[^>]*>Forgot Username\?<\/a>/);
});
test('successful support send alerts before closing; real failures preserve the form',async()=>{
  const events=[],notify=m=>events.push(m),close=()=>events.push('close');
  await submitSupportMessage({simulated:false,send:async()=>{events.push('send');return {ok:true,json:async()=>({success:true})};},notify,close});
  assert.deepEqual(events,['send','Email sent successfully!','close']);
  events.length=0;
  await assert.rejects(submitSupportMessage({simulated:false,send:async()=>({ok:false,json:async()=>({error:{message:'Delivery unavailable'}})}),notify,close}),/Delivery unavailable/);
  assert.deepEqual(events,[]);
  await assert.rejects(submitSupportMessage({simulated:false,send:async()=>{throw Error('offline');},notify,close}),/offline/);
  assert.deepEqual(events,[]);
});
test('emulated support never sends email, confirms simulation and closes',async()=>{
  const events=[];
  await submitSupportMessage({simulated:true,send:async()=>{throw Error('Must not send');},notify:m=>events.push(m),close:()=>events.push('close')});
  assert.match(events[0],/No email was sent/);assert.equal(events[1],'close');
});
