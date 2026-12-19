// Android Cloud Push uses FCM; iOS remains explicitly unsupported until APNs is configured.
import {Capacitor} from '@capacitor/core';
import {PushNotifications} from '@capacitor/push-notifications';
const ownerKey='troutsense.fcm.owner',installationKey='troutsense.fcm.installation';
let listeners=[],active=null,registration=null;
export const isNativePush=()=>Capacitor.isNativePlatform();
export function nativeInstallation(){let id=localStorage.getItem(installationKey);if(!id){id=crypto.randomUUID();localStorage.setItem(installationKey,id);}return id;}
async function removeListeners(){for(const l of listeners.splice(0))await l.remove();}
export async function reconcileNativeOwner(cloud){
 if(Capacitor.getPlatform()!=='android')return;
 const prior=localStorage.getItem(ownerKey);
 if(prior&&(prior!==cloud.active||!cloud.account?.alerts.enablePush))await disableNativePush(prior===cloud.active?cloud:undefined);
}
export async function nativePermissionGranted(){return Capacitor.getPlatform()==='android'&&(await PushNotifications.checkPermissions()).receive==='granted';}
export async function enableNativePush(cloud){
 if(Capacitor.getPlatform()!=='android')throw Error('Native Cloud Push is currently available for Android only.');
 const owner=cloud.active;if(!owner)throw Error('Sign in to your Cloud account.');
 if(registration)return registration;
 registration=(async()=>{
  // Never keep an old account's token enabled when signing into a different account.
  if(localStorage.getItem(ownerKey)&&localStorage.getItem(ownerKey)!==owner)await disableNativePush();
  if((await PushNotifications.requestPermissions()).receive!=='granted')throw Error('Allow phone notifications in Android Settings.');
  if(!(await cloud.nativePushReady()).ready)throw Error('Android Cloud Push needs Firebase configuration before it can receive notifications.');
  await PushNotifications.createChannel({id:'tank-alerts',name:'Tank Alerts',description:'Tank level and relay alerts',importance:4,visibility:0,vibration:true});
  await removeListeners();
  active={owner,cloud};
  let timer,settled=false;
  const registered=new Promise((resolve,reject)=>{
   const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve();};
   timer=setTimeout(()=>finish(Error('Android push registration timed out. Check the Firebase configuration and internet connection.')),15000);
   (async()=>{
    listeners.push(await PushNotifications.addListener('registration',async ({value})=>{
     if(active?.owner!==owner||cloud.active!==owner){finish(Error('Cloud account changed. Try again.'));return;}
     try{await cloud.saveNativePush(nativeInstallation(),value);if(active?.owner!==owner||cloud.active!==owner)throw Error('Cloud account changed. Try again.');localStorage.setItem(ownerKey,owner);finish();}
     catch(error){finish(error);}
    }));
    listeners.push(await PushNotifications.addListener('registrationError',()=>finish(Error('Android push registration failed. Check the Firebase configuration.'))));
    await PushNotifications.register();
   })().catch(finish);
  });
  try{await registered;}
  catch(error){active=null;await removeListeners();try{await PushNotifications.unregister();}catch{}throw error;}
 })().finally(()=>{registration=null;});
 return registration;
}
export async function disableNativePush(cloud){
 if(Capacitor.getPlatform()!=='android')return;
 const wasRegistered=!!localStorage.getItem(ownerKey)||!!active;
 active=null;await removeListeners();
 if(!wasRegistered)return;
 // Delete the FCM token locally before discarding account credentials. Old
 // background notifications must not continue to appear on a switched phone.
 await PushNotifications.unregister();
 if(cloud?.signedIn)try{await cloud.removeNativePush(nativeInstallation());}catch{/* FCM retires the locally deleted token. */}
 await PushNotifications.removeAllDeliveredNotifications();
 localStorage.removeItem(ownerKey);
}
export async function testNativePush(cloud){await enableNativePush(cloud);return cloud.testNativePush(nativeInstallation());}
