import test from 'node:test';
import assert from 'node:assert/strict';
import {bluetoothPermissions} from '../scripts/install-android-monitor.mjs';
test('BLE permission configuration disavows location on Android 12+ and allows opt-in Wi-Fi scan permission',()=>{
 const original='<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application></application>\n<uses-permission android:name="android.permission.INTERNET" />\n<uses-permission android:name="android.permission.BLUETOOTH_SCAN" />\n</manifest>';
 const actual=bluetoothPermissions(original);
 for(const name of ['ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION','ACCESS_WIFI_STATE','CHANGE_WIFI_STATE']){
  assert.ok(actual.includes('<uses-permission android:name="android.permission.'+name+'" />'));
 }
 assert.ok(actual.includes('<uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />'));
 assert.equal(actual.match(/android.permission.BLUETOOTH_SCAN/g).length,1);
 assert.ok(actual.includes('android.permission.INTERNET'));
 assert.equal(bluetoothPermissions(actual),actual);
});
