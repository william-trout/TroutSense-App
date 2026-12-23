const CACHE='xm126-__BUILD__';
const ASSETS=__PRECACHE__;
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(
 ASSETS.map(asset=>new Request(new URL(asset,self.registration.scope),{cache:'reload'}))
))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('xm126-')&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==self.location.origin||!u.pathname.startsWith(new URL(self.registration.scope).pathname)||u.pathname.includes('/api/'))return;
 if(e.request.mode==='navigate'){
  // The HTML shell selects an API at startup. Never use a stale HTTP-cached
  // shell after switching modes; preserve the dedicated offline cache.
  e.respondWith(fetch(e.request,{cache:'no-store'}).then(async r=>{
   if(r.ok)try{const c=await caches.open(CACHE);await c.put('./',r.clone());}catch{}
   return r;
  }).catch(()=>caches.match('./')));
  return;
 }
 // Launcher metadata must be refreshed online rather than pinned to an old label.
 if(u.pathname.endsWith('.webmanifest')){
  e.respondWith(fetch(e.request,{cache:'no-store'}).then(async r=>{
   if(r.ok)try{const c=await caches.open(CACHE);await c.put(e.request,r.clone());}catch{}
   return r;
  }).catch(()=>caches.match(e.request)));
  return;
 }
 if(!/\.(js|css|svg|png)$/.test(u.pathname))return;
 e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{if(res.ok)caches.open(CACHE).then(c=>c.put(e.request,res.clone()));return res;})));
});


// Web Push is displayed by the OS even when the Tank app is not open.
self.addEventListener('push',e=>{
 let data;try{data=e.data?.json();}catch{return;}
 if(!data||typeof data.title!=='string'||typeof data.body!=='string')return;
 e.waitUntil((async()=>{
  const settings=await caches.open('troutsense-installation-settings');
  if(await settings.match(new URL('./installation-monitoring',self.registration.scope).href))return;
  await self.registration.showNotification(data.title.slice(0,100),{
   body:data.body.slice(0,500),tag:typeof data.tag==='string'?data.tag.slice(0,80):'troutsense-alert',
   icon:new URL('./icon-192.png',self.registration.scope).href
  });
 })());
});
self.addEventListener('notificationclick',e=>{
 e.notification.close();
 const url=new URL(self.registration.scope);
 e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{
  const app=clients.find(c=>c.url.startsWith(self.registration.scope));
  if(app)return app.focus();
  return self.clients.openWindow(url.href);
 }));
});
