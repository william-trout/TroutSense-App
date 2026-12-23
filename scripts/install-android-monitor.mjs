import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
// Android 12+: Tank Monitor never derives physical location from BLE data.
// Wi-Fi scan results require fine location even on newer Android versions.
// Request that permission only when the user asks for nearby Wi-Fi networks.
export function bluetoothPermissions(manifest){
 const permissions=[
  ['ACCESS_COARSE_LOCATION',''],
  ['ACCESS_FINE_LOCATION',''],
  ['ACCESS_WIFI_STATE',''],
  ['CHANGE_WIFI_STATE',''],
  ['BLUETOOTH_SCAN','android:usesPermissionFlags="neverForLocation"']
 ];
 for(const [name,attributes] of permissions){
  const full='android.permission.'+name;
  const tag='<uses-permission android:name="'+full+'"'+(attributes?' '+attributes:'')+' />';
  const existing=new RegExp('<uses-permission\\s[^>]*android:name=["\\\']'+full.replaceAll('.','\\.')+'["\\\'][^>]*/\\s*>','g');
  if(existing.test(manifest))manifest=manifest.replace(existing,tag);
  else manifest=manifest.replace('</manifest>',tag+'\n</manifest>');
 }
 return manifest;
}
export function installAndroidMonitor(){
 const root='android/app/src/main',java=root+'/java/com/xm126/tankmonitor/';
 copyFileSync('native/android/TankMonitorPlugin.java',java+'TankMonitorPlugin.java');
 copyFileSync('native/android/AppUpdatePlugin.java',java+'AppUpdatePlugin.java');
 copyFileSync('native/android/TankAlertState.java',java+'TankAlertState.java');
 copyFileSync('native/android/TankScanIdentity.java',java+'TankScanIdentity.java');
 const activity=java+'MainActivity.java';
 let source=readFileSync(activity,'utf8');
 if(!source.includes('registerPlugin(TankMonitorPlugin.class)')){
  source=source.replace(/extends BridgeActivity\s*\{/,'extends BridgeActivity {\n  @Override public void onCreate(android.os.Bundle state) {\n    registerPlugin(TankMonitorPlugin.class);\n    registerPlugin(AppUpdatePlugin.class);\n    super.onCreate(state);\n  }');
  if(!source.includes('registerPlugin(TankMonitorPlugin.class)'))throw Error('Cannot register Android monitor plugin');
  writeFileSync(activity,source);
 }
 if(!source.includes('registerPlugin(AppUpdatePlugin.class)')){source=source.replace('registerPlugin(TankMonitorPlugin.class);','registerPlugin(TankMonitorPlugin.class);\n    registerPlugin(AppUpdatePlugin.class);');writeFileSync(activity,source);}
 const path=root+'/AndroidManifest.xml';
 let manifest=readFileSync(path,'utf8');
 if(!manifest.includes('TankMonitorPlugin$MonitorService')){
  manifest=manifest.replace('</application>', '<service android:name=".TankMonitorPlugin$MonitorService" android:exported="false" android:foregroundServiceType="connectedDevice" />\n<receiver android:name=".TankMonitorPlugin$BootReceiver" android:exported="false"><intent-filter><action android:name="android.intent.action.BOOT_COMPLETED" /></intent-filter></receiver>\n</application>');
  manifest=manifest.replace('</manifest>', ['FOREGROUND_SERVICE','FOREGROUND_SERVICE_CONNECTED_DEVICE','RECEIVE_BOOT_COMPLETED'].map(p=>'<uses-permission android:name="android.permission.'+p+'" />').join('\n')+'\n</manifest>');
 }
 if(!manifest.includes('TankMonitorPlugin$ScanReceiver')){
  manifest=manifest.replace('</application>', '<receiver android:name=".TankMonitorPlugin$ScanReceiver" android:exported="false" />\n</application>');
 }
 if(!manifest.includes('TankMonitorPlugin$FirmwareCheckJob')){
  manifest=manifest.replace('</application>', '<service android:name=".TankMonitorPlugin$FirmwareCheckJob" android:exported="false" android:permission="android.permission.BIND_JOB_SERVICE" />\n</application>');
 }
 if(!manifest.includes('android.permission.REQUEST_INSTALL_PACKAGES'))manifest=manifest.replace('</manifest>','<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n</manifest>');
 writeFileSync(path,bluetoothPermissions(manifest));
}
