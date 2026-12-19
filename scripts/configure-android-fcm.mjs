// Run after cap add android, before cap sync/Gradle. The Firebase Android
// client configuration is not the server service account.
import {writeFileSync,existsSync} from 'node:fs';
import {installAndroidIcons} from './app-icon.mjs';
import {installAndroidMonitor} from './install-android-monitor.mjs';
if(!existsSync('android/app'))throw Error('Run npx cap add android first.');
installAndroidIcons('android/app/src/main/res');
installAndroidMonitor();
const value=process.env.FCM_ANDROID_CONFIG_JSON;
if(!value){console.log('Firebase Android configuration not supplied; APK can build, native push cannot register until configured.');process.exit(0);}
let config;
try{config=JSON.parse(value);}catch{throw Error('FCM_ANDROID_CONFIG_JSON is not valid JSON');}
if(!config.project_info?.project_id||!config.client?.some(c=>c.client_info?.android_client_info?.package_name==='com.xm126.tankmonitor'))throw Error('Firebase Android configuration must match com.xm126.tankmonitor');
if(!existsSync('android/app'))throw Error('Run npx cap add android first.');
writeFileSync('android/app/google-services.json',JSON.stringify(config),{mode:0o600});
console.log('Firebase Android client configuration installed.');
