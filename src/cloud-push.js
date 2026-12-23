import {isNativePush,enableNativePush,disableNativePush,testNativePush,nativePermissionGranted,reconcileNativeOwner} from './native-push.js';
// Web Push is independent of the foreground local notification mechanism.
const keyStore='troutsense.webpush.installation',ownerStore='troutsense.webpush.owner';
function installation(){
 let id=localStorage.getItem(keyStore);if(!id){id=crypto.randomUUID();localStorage.setItem(keyStore,id);}return id;
}
function keyBytes(key){return Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(key.length/4)*4,'=')),c=>c.charCodeAt(0));}
// The service worker can receive an already queued push after local
// unsubscribe. Keep the installation's pause marker in its own durable cache.
export async function setInstallationPushPaused(paused){
 if(isNativePush()||!globalThis.caches||!globalThis.location)return;
 const cache=await caches.open('troutsense-installation-settings');
 const key=new URL('./installation-monitoring',location.href).href;
 if(paused)await cache.put(key,new Response('paused'));
 else await cache.delete(key);
}
async function registration(){
 if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))throw Error('Cloud push needs a supported browser or installed web app.');
 const reg=await navigator.serviceWorker.getRegistration('./');
 if(!reg?.active)throw Error('The app is still preparing its notification service. Reload and try again.');
 return reg;
}
export async function reconcileCloudPushOwner(cloud){if(isNativePush())return reconcileNativeOwner(cloud);const prior=localStorage.getItem(ownerStore);if(prior&&(prior!==cloud.active||!cloud.account?.alerts.enablePush))await disableCloudPush(prior===cloud.active?cloud:undefined);}
export async function cloudPushPermissionGranted(){return isNativePush()?nativePermissionGranted():globalThis.Notification?.permission==='granted';}
export async function enableCloudPush(cloud){
 if(isNativePush())return enableNativePush(cloud);
 const owner=cloud.active;if(!owner)throw Error('Sign in to your Cloud account.');
 // Permission must be requested directly from the user gesture.
 if(!('Notification'in window)||await Notification.requestPermission()!=='granted')throw Error('Allow notifications in this browser to receive Cloud Push.');
 const reg=await registration(),config=await cloud.pushKey();
 if(!config.ready)throw Error('Cloud push is not configured on the server yet.');
 const key=keyBytes(config.publicKey);
 let sub=await reg.pushManager.getSubscription();
 const currentKey=sub?.options?.applicationServerKey;
 if(sub&&(localStorage.getItem(ownerStore)!==owner||!currentKey||!key.every((v,i)=>new Uint8Array(currentKey)[i]===v))){
  await sub.unsubscribe();sub=null;
 }
 if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 if(cloud.active!==owner){await sub.unsubscribe();throw Error('Cloud account changed. Try again.');}
 try{await cloud.savePushSubscription(installation(),sub.toJSON());localStorage.setItem(ownerStore,owner);}
 catch(error){await sub.unsubscribe();localStorage.removeItem(ownerStore);throw error;}
}
export async function disableCloudPush(cloud){
 if(isNativePush())return disableNativePush(cloud);
 const reg=await navigator.serviceWorker?.getRegistration('./');
 const sub=await reg?.pushManager?.getSubscription();
 // Unsubscribe locally even if the cloud is unreachable, so this browser cannot
 // display another account's private alerts after sign-out/account switching.
 if(sub&&!(await sub.unsubscribe()))throw Error('Unable to remove the browser push subscription. Check site notification settings.');
 localStorage.removeItem(ownerStore);
 if(cloud?.signedIn)try{await cloud.removePushSubscription(installation());}catch{/* revoked endpoint will be retired by the server */}
}
export async function testCloudPush(cloud){
 if(isNativePush())return testNativePush(cloud);
 await enableCloudPush(cloud);
 return cloud.testPush(installation());
}
