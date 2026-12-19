// Run after cap add android, before cap sync/Gradle. The Firebase Android
// client configuration is not the server service account.
import {writeFileSync,existsSync,readFileSync} from 'node:fs';
import {installAndroidIcons} from './app-icon.mjs';
import {installAndroidMonitor} from './install-android-monitor.mjs';
if(!existsSync('android/app'))throw Error('Run npx cap add android first.');
// Use the same source version for the APK manifest and the web app header.
const version=JSON.parse(readFileSync('package.json','utf8')).version;
const parts=/^(\d+)\.(\d+)\.(\d+)$/.exec(version);
if(!parts||parts.slice(1).some(n=>Number(n)>999))throw Error('Invalid Android app version');
const [,major,minor,patch]=parts.map(Number);
const versionCode=major*1000000+minor*1000+patch;
const gradlePath='android/app/build.gradle',gradle=readFileSync(gradlePath,'utf8');
if(!/\bversionCode\s+\d+/.test(gradle)||!/\bversionName\s+["'][^"']+["']/.test(gradle))throw Error('Android app version fields not found');
writeFileSync(gradlePath,gradle.replace(/\bversionCode\s+\d+/, 'versionCode '+versionCode).replace(/\bversionName\s+["'][^"']+["']/, 'versionName "'+version+'"'));
console.log('Android app version: '+version+' ('+versionCode+')');

installAndroidIcons('android/app/src/main/res');
// Do not explicitly request a circular launcher treatment for this design.
const launcherManifest='android/app/src/main/AndroidManifest.xml';
const manifest=readFileSync(launcherManifest,'utf8');
writeFileSync(launcherManifest,manifest.replace(/\s+android:roundIcon="[^"]+"/,''));
installAndroidMonitor();
const value=process.env.FCM_ANDROID_CONFIG_JSON;
if(!value){console.log('Firebase Android configuration not supplied; APK can build, native push cannot register until configured.');process.exit(0);}
let config;
try{config=JSON.parse(value);}catch{throw Error('FCM_ANDROID_CONFIG_JSON is not valid JSON');}
if(!config.project_info?.project_id||!config.client?.some(c=>c.client_info?.android_client_info?.package_name==='com.xm126.tankmonitor'))throw Error('Firebase Android configuration must match com.xm126.tankmonitor');
if(!existsSync('android/app'))throw Error('Run npx cap add android first.');
writeFileSync('android/app/google-services.json',JSON.stringify(config),{mode:0o600});
console.log('Firebase Android client configuration installed.');
