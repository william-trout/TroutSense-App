import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {refreshAfterPending} from '../src/foreground-refresh.js';

test('restored session refreshes after an in-flight pre-session request',async()=>{
 let finish;let pending=new Promise(resolve=>{finish=resolve;}).finally(()=>{pending=null;});
 let count=0;
 const result=refreshAfterPending(()=>pending,()=>{assert.equal(pending,null);count++;return 'fresh';});
 assert.equal(count,0);finish();assert.equal(await result,'fresh');assert.equal(count,1);
});
test('restored session refreshes immediately when there is no pending request',async()=>{
 let count=0;await refreshAfterPending(()=>null,()=>{count++;});assert.equal(count,1);
});
test('a failed pre-session request does not suppress the next refresh',async()=>{
 assert.equal(await refreshAfterPending(()=>Promise.reject(Error('offline')),()=>42),42);
});
test('startup, focus, visibility and pageshow use the foreground monitoring path',()=>{
 const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 assert.match(app,/window\.addEventListener\('focus',foregroundMonitoring\)/);
 assert.match(app,/visibilitychange[^\n]+foregroundMonitoring\(\)/);
 assert.match(app,/pageshow[^\n]+foregroundMonitoring\(\)/);
 assert.match(app,/foregroundMonitoring\(\);\s*$/);
 assert.match(app,/restoreSession[^\n]+refreshAfterPending\(\(\)=>remoteRefresh,refreshRemoteCloud\)/);
});
