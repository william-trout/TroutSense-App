const DAY=86400000;
export function validAppVersion(v){return typeof v==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v);}
export function appUpdateAvailable(installed,latest){
 if(!validAppVersion(installed)||!validAppVersion(latest))return false;
 const a=installed.split('.').map(Number),b=latest.split('.').map(Number);
 for(let i=0;i<3;i++)if(a[i]!==b[i])return b[i]>a[i];return false;
}
export function setupAppUpdates({native,plugin,doc=globalThis.document,now=Date.now,schedule=setInterval}){
 if(!native||!plugin)return null;
 const get=id=>doc.getElementById(id),section=get('appUpdatesSection'),banner=get('appUpdateBanner'),bannerText=get('appUpdateBannerText'),dialog=get('appUpdateDialog'),status=get('appUpdateStatus'),install=get('installAppUpdate'),close=get('closeAppUpdate'),checkButton=get('checkAppUpdate'),bannerButton=get('openAppUpdate');
 section.hidden=false;
 let busy=false,latest=null,checkedAt=null,seenAt=null;
 const controls=()=>{install.disabled=busy||!latest;install.hidden=!latest;close.disabled=busy;checkButton.disabled=busy;bannerButton.disabled=busy;};
 const show=()=>{if(!dialog.open)dialog.showModal();};
 async function check(manual=false){
  if(busy||(!manual&&(doc.hidden||checkedAt!==null&&now()-checkedAt<DAY)))return;
  busy=true;latest=null;controls();if(manual){status.textContent='Checking for app updates…';show();}
  try{
   const r=await plugin.check();
   if(!validAppVersion(r.installed)||!validAppVersion(r.latest)||r.available!==appUpdateAvailable(r.installed,r.latest))throw Error('Update server returned invalid version information.');
   checkedAt=now();
   if(r.available){latest=r.latest;bannerText.textContent='Tank Monitor '+latest+' is available.';banner.hidden=false;status.textContent='Installed: '+r.installed+'. Available: '+r.latest+'. Your existing tanks and settings will be kept.';}
   else{banner.hidden=true;status.textContent='Tank Monitor '+r.installed+' is up to date.';}
  }catch(e){
   // Retry transient failures on a later foreground event, but not on each event burst.
   checkedAt=now()-DAY+600000;banner.hidden=true;status.textContent=e.message||'Unable to check for app updates.';
  }finally{busy=false;controls();}
 }
 checkButton.onclick=()=>void check(true);
 bannerButton.onclick=()=>{if(latest){show();controls();}else void check(true);};
 close.onclick=()=>{if(!busy)dialog.close();};
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 install.onclick=async()=>{
  if(busy||!latest)return;
  busy=true;controls();status.textContent='Downloading and verifying the signed update…';
  try{
   const r=await plugin.install({version:latest});
   if(r.status==='permission')status.textContent='Allow Tank Monitor to install apps in Android settings. Return here and tap Install Update again.';
   else if(r.status==='installer')status.textContent='Approve the update in Android’s installer. Reopen Tank Monitor after installation to resume monitoring. If you cancel, you can retry here.';
   else throw Error('Android installer did not open.');
  }catch(e){status.textContent=e.message||'Unable to install the update.';}
  finally{busy=false;controls();}
 };
 const auto=()=>{if(doc.hidden||seenAt!==null&&now()-seenAt<1000)return;seenAt=now();void check(false);};
 doc.addEventListener('visibilitychange',auto);schedule(auto,3600000);controls();auto();
 return {check};
}
