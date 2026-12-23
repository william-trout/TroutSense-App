import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8').replace('__BUILD__','test').replace('__PRECACHE__',JSON.stringify(['./','./index.html']));
function worker({offline=false}={}){
 const handlers={},fetches=[],writes=[],precache=[];
 const shell=new Response('latest'),fallback=new Response('offline');
 const self={location:{origin:'https://app.example'},registration:{scope:'https://app.example/tank/'},addEventListener:(name,fn)=>{handlers[name]=fn;}};
 const caches={open:async()=>({put:async(...args)=>writes.push(args),addAll:async requests=>precache.push(...requests)}),match:async()=>fallback};
 runInNewContext(source,{self,caches,URL,Request,fetch:async(req,options)=>{fetches.push({req,options});if(offline)throw Error('offline');return shell;}});
 return {handlers,fetches,writes,precache,shell,fallback};
}
test('service worker navigation bypasses stale HTTP cache and refreshes offline app shell',async()=>{
 const w=worker(),request={method:'GET',url:'https://app.example/tank/?demo=1&demoApi=live',mode:'navigate'};
 let result;w.handlers.fetch({request,respondWith:p=>result=p});
 assert.equal(await result,w.shell);assert.equal(w.fetches[0].options.cache,'no-store');assert.equal(w.writes[0][0],'./');
 const offline=worker({offline:true});offline.handlers.fetch({request,respondWith:p=>result=p});
 assert.equal(await result,offline.fallback);
});
test('launcher manifest uses fresh online metadata and retains an offline copy',async()=>{
 const w=worker(),request={method:'GET',url:'https://app.example/tank/manifest.webmanifest',mode:'cors'};
 let result;w.handlers.fetch({request,respondWith:p=>result=p});
 assert.equal(await result,w.shell);assert.equal(w.fetches[0].options.cache,'no-store');assert.equal(w.writes[0][0],request);
 const offline=worker({offline:true});offline.handlers.fetch({request,respondWith:p=>result=p});
 assert.equal(await result,offline.fallback);
});
test('precache fetches fresh resources and never intercepts cloud API traffic',async()=>{
 const w=worker();let p;w.handlers.install({waitUntil:result=>p=result});await p;
 assert.equal(w.precache.length,2);assert.ok(w.precache.every(r=>r.cache==='reload'));
 w.handlers.fetch({request:{method:'GET',url:'https://api.example/api/v1/readings',mode:'cors'},respondWith:()=>assert.fail('intercepted remote traffic')});
 assert.equal(w.fetches.length,0);
});

test('service worker displays a real cloud push without an open app',async()=>{
 const handlers={},notifications=[];let paused=false;
 const self={registration:{scope:'https://app.example/tank/',showNotification:async(...args)=>notifications.push(args)},location:{origin:'https://app.example'},addEventListener:(name,fn)=>handlers[name]=fn};
 runInNewContext(source,{self,URL,Request,caches:{open:async name=>{assert.equal(name,'troutsense-installation-settings');return {match:async key=>{assert.equal(key,'https://app.example/tank/installation-monitoring');return paused?new Response('paused'):undefined;}}}}});
 let pending;
 handlers.push({data:{json:()=>({title:'TroutSense · Staging Test',body:'Cloud push notification test.',tag:'test'})},waitUntil:p=>pending=p});
 await pending;
 assert.equal(notifications.length,1);assert.equal(notifications[0][0],'TroutSense · Staging Test');assert.equal(notifications[0][1].body,'Cloud push notification test.');assert.equal(notifications[0][1].tag,'test');
 paused=true;handlers.push({data:{json:()=>({title:'TroutSense',body:'Queued push'})},waitUntil:p=>pending=p});await pending;assert.equal(notifications.length,1);
 paused=false;handlers.push({data:{json:()=>({title:'TroutSense',body:'Re-enabled push'})},waitUntil:p=>pending=p});await pending;assert.equal(notifications.length,2);
});
