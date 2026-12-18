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
 if(!/\.(js|css|svg|png|webmanifest)$/.test(u.pathname))return;
 e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{if(res.ok)caches.open(CACHE).then(c=>c.put(e.request,res.clone()));return res;})));
});
