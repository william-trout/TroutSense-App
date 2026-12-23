package com.xm126.tankmonitor;

import android.Manifest;
import android.app.*;
import android.app.job.*;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import android.net.wifi.WifiManager;
import android.location.LocationManager;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;

@CapacitorPlugin(name="TankMonitor",permissions={@Permission(alias="wifiLocation",strings={Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION})})
public class TankMonitorPlugin extends Plugin {
    private static final String PREF="tank_background_monitor", CONFIG="config";
    private static final String STATUS="tank_monitor_status", ALERTS="tank_monitor_alerts";
    private static final int FOREGROUND_ID=12601;
    private static final String SCAN_ACTION="com.xm126.tankmonitor.BACKGROUND_SCAN";
    private static final String SCAN_TOKEN="scanToken";
    private static volatile MonitorService activeMonitor;
    private static final Map<String,TankAlertState> states=new HashMap<>();
    private static final ParcelUuid BTHOME=ParcelUuid.fromString("0000fcd2-0000-1000-8000-00805f9b34fb");
    private static android.content.SharedPreferences prefs(Context c){return c.getSharedPreferences(PREF,Context.MODE_PRIVATE);}
    // Opaque Cloud session storage, encrypted with a non-exportable Android Keystore key.
    private static final String SESSION_KEY="troutsense-cloud-session";
    private static javax.crypto.SecretKey cloudSessionKey() throws Exception {
        java.security.KeyStore ks=java.security.KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        java.security.Key key=ks.getKey(SESSION_KEY,null);
        if(key instanceof javax.crypto.SecretKey)return (javax.crypto.SecretKey)key;
        javax.crypto.KeyGenerator g=javax.crypto.KeyGenerator.getInstance("AES","AndroidKeyStore");
        g.init(new android.security.keystore.KeyGenParameterSpec.Builder(SESSION_KEY,
            android.security.keystore.KeyProperties.PURPOSE_ENCRYPT|android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }
    private static String cloudSessionPref(PluginCall call){
        String origin=call.getString("origin","");
        if(!origin.matches("https://[A-Za-z0-9.-]+"))throw new IllegalArgumentException("Invalid Cloud origin");
        String purpose=call.getString("purpose","session");
        if(!purpose.equals("session")&&!purpose.equals("monitor"))throw new IllegalArgumentException("Invalid Cloud credential purpose");
        return SESSION_KEY+":"+origin+(purpose.equals("session")?"":":monitor");
    }
    @PluginMethod public void saveCloudSession(PluginCall call){
        try{
            String token=call.getString("token","");if(!token.matches("[a-f0-9]{64}"))throw new IllegalArgumentException("Invalid session");
            String pref=cloudSessionPref(call);
            javax.crypto.Cipher cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");cipher.init(javax.crypto.Cipher.ENCRYPT_MODE,cloudSessionKey());cipher.updateAAD(pref.getBytes(StandardCharsets.UTF_8));
            String value=android.util.Base64.encodeToString(cipher.getIV(),android.util.Base64.NO_WRAP)+":"+android.util.Base64.encodeToString(cipher.doFinal(token.getBytes(StandardCharsets.UTF_8)),android.util.Base64.NO_WRAP);
            if(!prefs(getContext()).edit().putString(pref,value).commit())throw new IOException("Store failed");
            call.resolve();
        }catch(Exception e){call.reject("Unable to remember Cloud session.");}
    }
    @PluginMethod public void readCloudSession(PluginCall call){
        try{
            String pref=cloudSessionPref(call),saved=prefs(getContext()).getString(pref,null);JSObject result=new JSObject();
            if(saved!=null){try{
                String[] parts=saved.split(":",2);javax.crypto.Cipher cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(javax.crypto.Cipher.DECRYPT_MODE,cloudSessionKey(),new javax.crypto.spec.GCMParameterSpec(128,android.util.Base64.decode(parts[0],android.util.Base64.NO_WRAP)));
                cipher.updateAAD(pref.getBytes(StandardCharsets.UTF_8));
                String token=new String(cipher.doFinal(android.util.Base64.decode(parts[1],android.util.Base64.NO_WRAP)),StandardCharsets.UTF_8);
                if(token.matches("[a-f0-9]{64}"))result.put("token",token);
            }catch(Exception e){prefs(getContext()).edit().remove(pref).apply();}}
            call.resolve(result);
        }catch(Exception e){call.reject("Unable to read Cloud session.");}
    }
    private static String readMonitorToken(Context c,String origin) throws Exception {
        if(!origin.matches("https://[A-Za-z0-9.-]+"))return null;
        String pref=SESSION_KEY+":"+origin+":monitor",saved=prefs(c).getString(pref,null);
        if(saved==null)return null;
        String[] parts=saved.split(":",2);
        javax.crypto.Cipher cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(javax.crypto.Cipher.DECRYPT_MODE,cloudSessionKey(),new javax.crypto.spec.GCMParameterSpec(128,android.util.Base64.decode(parts[0],android.util.Base64.NO_WRAP)));
        cipher.updateAAD(pref.getBytes(StandardCharsets.UTF_8));
        String token=new String(cipher.doFinal(android.util.Base64.decode(parts[1],android.util.Base64.NO_WRAP)),StandardCharsets.UTF_8);
        return token.matches("[a-f0-9]{64}")?token:null;
    }
    @PluginMethod public void clearCloudSession(PluginCall call){
        try{if(!prefs(getContext()).edit().remove(cloudSessionPref(call)).commit())throw new IOException("Clear failed");call.resolve();}
        catch(Exception e){call.reject("Unable to clear Cloud session.");}
    }
    private static boolean permitted(Context c){
        return Build.VERSION.SDK_INT<31 || (c.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN)==PackageManager.PERMISSION_GRANTED &&
            c.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)==PackageManager.PERMISSION_GRANTED);
    }
    private static boolean start(Context c){
        if(Build.VERSION.SDK_INT<26||!permitted(c))return false;
        try { c.startForegroundService(new Intent(c,MonitorService.class));return true; }
        catch(RuntimeException e){return false;}
    }
    // Wait for an actual connectable advertisement from the selected sensor,
    // rather than a non-connectable BTHome telemetry burst.
    // Accessed exclusively on the main looper, alongside scan callbacks.
    private Runnable cancelWindowScan;
    @PluginMethod public void cancelSensorWindow(PluginCall call){
        new Handler(Looper.getMainLooper()).post(()->{
            if(cancelWindowScan!=null)cancelWindowScan.run();
            call.resolve();
        });
    }
    @PluginMethod public void awaitSensorWindow(PluginCall call){
        String address=call.getString("address","");
        int timeout=Math.max(1000,Math.min(120000,call.getInt("timeout",90000)));
        if(Build.VERSION.SDK_INT<26||!BluetoothAdapter.checkBluetoothAddress(address)||!permitted(getContext())){
            call.reject("Connectable scan unavailable or Bluetooth permission missing.");return;
        }
        BluetoothManager manager=getContext().getSystemService(BluetoothManager.class);
        BluetoothAdapter adapter=manager==null?null:manager.getAdapter();
        BluetoothLeScanner scanner=adapter==null?null:adapter.getBluetoothLeScanner();
        if(scanner==null){call.reject("Bluetooth scanner unavailable.");return;}
        Handler handler=new Handler(Looper.getMainLooper());
        handler.post(()->{
            if(cancelWindowScan!=null)cancelWindowScan.run();
            class WindowScan extends ScanCallback {
                boolean finished=false;
                final Runnable expire=()->finish("No connectable sensor advertisement received before timeout.");
                void finish(String error){
                    if(finished)return;finished=true;cancelWindowScan=null;handler.removeCallbacks(expire);
                    try{scanner.stopScan(this);}catch(RuntimeException ignored){}
                    if(error==null)call.resolve();else call.reject(error);
                }
                @Override public void onScanResult(int type,ScanResult result){
                    if(result!=null&&result.isConnectable()&&address.equalsIgnoreCase(result.getDevice().getAddress()))
                        handler.post(()->finish(null));
                }
                @Override public void onScanFailed(int error){handler.post(()->finish("Connectable scan failed ("+error+")."));}
            }
            WindowScan callback=new WindowScan();
            cancelWindowScan=()->callback.finish("Bluetooth operation cancelled.");
            try{
                ScanFilter filter=new ScanFilter.Builder().setDeviceAddress(address).build();
                ScanSettings settings=new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).setReportDelay(0).build();
                handler.postDelayed(callback.expire,timeout);
                scanner.startScan(Collections.singletonList(filter),settings,callback);
            }catch(RuntimeException e){callback.finish("Connectable scan could not start.");}
        });
    }

    // Android requires precise location permission for Wi-Fi scan results.
    // Only SSID, channel and RSSI are returned; no location or BSSID is transmitted.
    @PluginMethod public void scanWifi(PluginCall call){
        if(getContext().checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){
            requestPermissionForAlias("wifiLocation",call,"wifiScanPermission");return;
        }
        readWifiNetworks(call);
    }
    @PermissionCallback private void wifiScanPermission(PluginCall call){
        if(getContext().checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){
            call.reject("Wi-Fi network listing needs precise location permission on Android. You can enter the network name manually instead.");return;
        }
        readWifiNetworks(call);
    }
    private void readWifiNetworks(PluginCall call){
        try{
            LocationManager location=getContext().getSystemService(LocationManager.class);
            if(Build.VERSION.SDK_INT>=28&&location!=null&&!location.isLocationEnabled()){
                call.reject("Enable Android Location to list Wi-Fi networks, or enter the network name manually.");return;
            }
            WifiManager wifi=(WifiManager)getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if(wifi==null||!wifi.isWifiEnabled()){call.reject("Enable Wi-Fi on the phone or enter the network name manually.");return;}
            boolean started=wifi.startScan();
            new Handler(Looper.getMainLooper()).postDelayed(()->{
                try{
                    Map<String,android.net.wifi.ScanResult> strongest=new HashMap<>();
                    for(android.net.wifi.ScanResult r:wifi.getScanResults()){
                        if(r.frequency<2412||r.frequency>2484||r.SSID==null||r.SSID.isEmpty())continue;
                        android.net.wifi.ScanResult prior=strongest.get(r.SSID);
                        if(prior==null||r.level>prior.level)strongest.put(r.SSID,r);
                    }
                    List<android.net.wifi.ScanResult> sorted=new ArrayList<>(strongest.values());
                    sorted.sort((a,b)->Integer.compare(b.level,a.level));
                    JSArray rows=new JSArray();
                    for(android.net.wifi.ScanResult r:sorted){
                        JSObject row=new JSObject();row.put("ssid",r.SSID);row.put("rssi",r.level);
                        row.put("channel",r.frequency==2484?14:(r.frequency-2407)/5);rows.put(row);
                    }
                    JSObject result=new JSObject();result.put("networks",rows);result.put("scanRequested",started);call.resolve(result);
                }catch(Exception e){call.reject("Cannot read phone Wi-Fi networks. Enter the network name manually.");}
            },started?4000:0);
        }catch(Exception e){call.reject("Cannot scan phone Wi-Fi networks. Enter the network name manually.");}
    }
    // Keep the most recent validated measurement, not a history of BLE packets.
    private static synchronized void rememberReading(Context c,JSONObject tank,String fingerprint,long now,int rssi){
        String id=tank.optString("id"),mac=TankScanIdentity.mac(tank.optString("sensorMac"));
        if(id.isEmpty()||mac.isEmpty())return;
        String key="reading:"+id;
        try{
            JSONObject previous=new JSONObject(prefs(c).getString(key,"{}"));
            if(mac.equals(previous.optString("sensorMac"))&&previous.optLong("observedAt")>=now)return;
            JSONObject row=new JSONObject();
            row.put("tankId",id);row.put("sensorMac",mac);row.put("fingerprint",fingerprint);
            row.put("observedAt",now);row.put("rssi",rssi);
            prefs(c).edit().putString(key,row.toString()).apply();
        }catch(JSONException ignored){}
    }
    @PluginMethod public void latestReadings(PluginCall call){
        JSArray rows=new JSArray();
        for(Map.Entry<String,?> entry:prefs(getContext()).getAll().entrySet()){
            if(!entry.getKey().startsWith("reading:")||!(entry.getValue() instanceof String))continue;
            try{rows.put(new JSONObject((String)entry.getValue()));}catch(JSONException ignored){}
        }
        JSObject result=new JSObject();result.put("readings",rows);call.resolve(result);
    }
    @PluginMethod public void configure(PluginCall call){
        String config=call.getString("config","[]");
        try{
            JSONArray rows=new JSONArray(config);
            prefs(getContext()).edit().putString(CONFIG,config).commit();
            boolean active=rows.length()>0;
            if(!active){synchronized(TankMonitorPlugin.class){states.clear();}getContext().stopService(new Intent(getContext(),MonitorService.class));}
            else if(!start(getContext())){call.reject("Background Bluetooth monitoring could not start. Check Bluetooth permissions.");return;}
            JSObject result=new JSObject();result.put("active",active);call.resolve(result);
        }catch(Exception e){call.reject("Invalid background monitor configuration.");}
    }
    private static NotificationManager manager(Context c){
        NotificationManager n=c.getSystemService(NotificationManager.class);
        n.createNotificationChannel(new NotificationChannel(ALERTS,"Tank level alerts",NotificationManager.IMPORTANCE_HIGH));
        return n;
    }
    private static boolean postAlert(Context c,String tag,String title,String body){
        if(Build.VERSION.SDK_INT<26)return false;
        NotificationManager n=manager(c);
        if(Build.VERSION.SDK_INT>=33&&c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return false;
        if(!n.areNotificationsEnabled()||n.getNotificationChannel(ALERTS).getImportance()==NotificationManager.IMPORTANCE_NONE)return false;
        Intent i=c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent open=i==null?null:PendingIntent.getActivity(c,0,i,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification notification=new Notification.Builder(c,ALERTS).setSmallIcon(android.R.drawable.stat_notify_more)
            .setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
            .setContentIntent(open).setAutoCancel(true).build();
        try{n.notify(tag,12602,notification);return true;}catch(RuntimeException e){return false;}
    }
    // Foreground WebView and background scanner share ONE alert state, delivery
    // channel and persistent cooldown. Receiving the same radio packet twice
    // must not count as two confirmations or send two notifications.
    private static synchronized JSObject evaluateReading(Context c,JSONObject t,double mm,String fingerprint,long now){
        JSObject result=new JSObject();result.put("delivered",false);result.put("blocked",false);
        String id=t.optString("id");
        JSONObject a=t.optJSONObject("alert");
        double full=t.optDouble("fullMm"),empty=t.optDouble("emptyMm");
        if(id.isEmpty()||a==null||!a.optBoolean("enabled")||!(empty>full)||fingerprint.isEmpty())return result;
        TankAlertState s=states.get(id);
        if(s==null){s=new TankAlertState(prefs(c).getLong("sent:"+id,0));states.put(id,s);}
        double threshold=a.optDouble("threshold"),h=a.optDouble("hysteresis",2);
        boolean over="over".equals(a.optString("direction"));
        int confirm=a.optInt("confirm",1);
        long repeat=(long)(a.optDouble("repeatMinutes",60)*60000);
        String settings=full+":"+empty+":"+over+":"+threshold+":"+confirm+":"+repeat+":"+h;
        double percent=Double.isFinite(mm)&&mm>=0?Math.max(0,Math.min(100,100*(empty-mm)/(empty-full))):Double.NaN;
        boolean due=s.sample(settings,fingerprint,now,percent,over,threshold,h,confirm,repeat);
        if(due){
            String message=String.format(Locale.US,"%s: %.1f%% (%s %.0f%%)",t.optString("name"),percent,over?"over":"under",threshold);
            if(postAlert(c,id,"Tank Alert",message)){
                s.delivered(now);prefs(c).edit().putLong("sent:"+id,now).apply();result.put("delivered",true);
            }else result.put("blocked",true);
        }
        result.put("lastSent",s.lastSent);result.put("active",s.active);result.put("count",s.count);
        return result;
    }
    @PluginMethod public void ingest(PluginCall call){
        try{
            JSObject t=call.getObject("tank");JSObject reading=call.getObject("reading");
            if(t==null||reading==null){call.reject("Missing tank or reading");return;}
            call.resolve(evaluateReading(getContext(),t,reading.optDouble("distanceMm"),reading.optString("fingerprint").toLowerCase(Locale.US).replaceFirst("^d2fc",""),System.currentTimeMillis()));
        }catch(Exception e){call.reject("Tank alert delivery failed: "+e.getMessage());}
    }
    @PluginMethod public void testAlert(PluginCall call){
        try{JSObject result=new JSObject();result.put("delivered",postAlert(getContext(),"test","Tank Monitor · Test","This is a test phone notification from My Tanks."));call.resolve(result);}
        catch(Exception e){call.reject("Test notification failed: "+e.getMessage());}
    }

    private static final String FW_CONFIG="firmwareInventory", FW_CHANNEL="firmware_updates";
    private static final int FW_DAILY_JOB=12610, FW_NOW_JOB=12611, FW_NOTIFICATION=12612;
    private static final String[] FW_URLS={"https://william-trout.github.io/TroutSense-App/firmware/manifest.json","https://william-trout.github.io/xm126-bthome-tank/firmware/manifest.json"};
    private static final long FW_HOUR=3600000L;
    private static boolean fwEnabled(Context c){
        try{return prefs(c).getBoolean("firmwareEnabled",false)&&new JSONArray(prefs(c).getString(FW_CONFIG,"[]")).length()>0;}
        catch(JSONException e){return false;}
    }
    private static void scheduleFirmware(Context c,boolean immediate){
        JobScheduler scheduler=c.getSystemService(JobScheduler.class);
        if(scheduler==null)return;
        if(!fwEnabled(c)){scheduler.cancel(FW_DAILY_JOB);scheduler.cancel(FW_NOW_JOB);NotificationManager n=c.getSystemService(NotificationManager.class);if(n!=null)n.cancel(FW_NOTIFICATION);return;}
        ComponentName name=new ComponentName(c,FirmwareCheckJob.class);
        try{
            if(scheduler.getPendingJob(FW_DAILY_JOB)==null)scheduler.schedule(new JobInfo.Builder(FW_DAILY_JOB,name)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).setPeriodic(86400000L).build());
            if(immediate&&scheduler.getPendingJob(FW_NOW_JOB)==null)scheduler.schedule(new JobInfo.Builder(FW_NOW_JOB,name)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(1000L).build());
        }catch(RuntimeException ignored){}
    }
    @PluginMethod public void configureFirmwareChecks(PluginCall call){
        try{
            JSONArray inventory=new JSONArray(call.getString("inventory","[]"));
            if(inventory.length()>100)throw new JSONException("Too many sensors");
            boolean enabled=Boolean.TRUE.equals(call.getBoolean("enabled",false));
            String json=inventory.toString();boolean changed=!json.equals(prefs(getContext()).getString(FW_CONFIG,"[]"))||enabled!=prefs(getContext()).getBoolean("firmwareEnabled",false);
            prefs(getContext()).edit().putString(FW_CONFIG,json).putBoolean("firmwareEnabled",enabled).commit();
            scheduleFirmware(getContext(),changed||System.currentTimeMillis()-prefs(getContext()).getLong("firmwareCheckedAt",0)>=FW_HOUR);
            call.resolve();
        }catch(Exception e){call.reject("Unable to configure firmware update checks.");}
    }
    private static boolean version(String v){return v!=null&&v.matches("[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,5}");}
    private static int versionCompare(String a,String b){
        String[] x=a.split("\\."),y=b.split("\\.");
        for(int i=0;i<3;i++){int n=Integer.compare(Integer.parseInt(x[i]),Integer.parseInt(y[i]));if(n!=0)return n;}
        return 0;
    }
    private static JSONObject approvedSensorRelease() throws Exception{
        Exception last=null;
        for(String url:FW_URLS){
            try{return readSensorRelease(url);}catch(Exception e){last=e;}
        }
        throw new IOException("Catalog unavailable",last);
    }
    private static JSONObject readSensorRelease(String url) throws Exception{
        HttpURLConnection connection=(HttpURLConnection)new URL(url).openConnection();
        connection.setConnectTimeout(12000);connection.setReadTimeout(12000);
        connection.setInstanceFollowRedirects(false);connection.setUseCaches(false);
        try{
            if(connection.getResponseCode()!=200)throw new IOException("Catalog unavailable");
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            try(InputStream in=connection.getInputStream()){
                byte[] buffer=new byte[1024];int n;
                while((n=in.read(buffer))!=-1){if(bytes.size()+n>4096)throw new IOException("Catalog too large");bytes.write(buffer,0,n);}
            }
            return new JSONObject(new String(bytes.toByteArray(),StandardCharsets.UTF_8));
        }finally{connection.disconnect();}
    }
    private static synchronized void checkFirmware(Context c) throws Exception{
        if(!fwEnabled(c))return;
        JSONObject m=approvedSensorRelease();
        String available=m.optString("version");
        if(!m.optBoolean("available")||m.optInt("schema")!=1||!"xm126-rv-factory-layout-v1".equals(m.optString("model"))||
          !"pilot".equals(m.optString("channel"))||!"xm126_bthome_tank.signed.bin".equals(m.optString("url"))||
          !version(available)||!m.optString("sha256").matches("[a-f0-9]{64}")||!m.optString("imageHash").matches("[a-f0-9]{64}")||
          m.optInt("size")<32||m.optInt("size")>=0x67000)return;
        if(!fwEnabled(c))return;
        JSONArray inventory=new JSONArray(prefs(c).getString(FW_CONFIG,"[]"));int older=0,unknown=0;
        for(int i=0;i<inventory.length();i++){
            JSONObject row=inventory.optJSONObject(i);if(row==null)continue;
            String installed=row.optString("version");if(!version(installed))unknown++;else if(versionCompare(available,installed)>0)older++;
        }
        prefs(c).edit().putLong("firmwareCheckedAt",System.currentTimeMillis()).apply();
        NotificationManager n=c.getSystemService(NotificationManager.class);
        if(n==null)return;
        if(older==0&&unknown==0){n.cancel(FW_NOTIFICATION);return;}
        if(Build.VERSION.SDK_INT>=33&&c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return;
        n.createNotificationChannel(new NotificationChannel(FW_CHANNEL,"Firmware updates",NotificationManager.IMPORTANCE_DEFAULT));
        if(!n.areNotificationsEnabled()||n.getNotificationChannel(FW_CHANNEL).getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        if(available.equals(prefs(c).getString("firmwareNotifiedVersion","")))return;
        String title=older>0?"Sensor firmware update available":"Sensor firmware release available";
        String body=older>0?"Firmware "+available+" is newer than the last known version on "+older+" sensor(s). Open Tank Monitor to check and install.":"Firmware "+available+" is published. Open Tank Monitor to check your sensor's installed version.";
        Intent i=c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent open=i==null?null:PendingIntent.getActivity(c,12612,i,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification alert=new Notification.Builder(c,FW_CHANNEL).setSmallIcon(android.R.drawable.stat_notify_more)
          .setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body)).setContentIntent(open).setAutoCancel(true).build();
        n.notify(FW_NOTIFICATION,alert);
        prefs(c).edit().putString("firmwareNotifiedVersion",available).apply();
    }
    public static class FirmwareCheckJob extends JobService {
        @Override public boolean onStartJob(JobParameters params){
            new Thread(()->{boolean retry=false;try{checkFirmware(getApplicationContext());}catch(Exception e){retry=true;}jobFinished(params,retry);},"tank-firmware-catalog").start();
            return true;
        }
        @Override public boolean onStopJob(JobParameters params){return true;}
    }

    public static class BootReceiver extends BroadcastReceiver {
        @Override public void onReceive(Context context,Intent intent){
            if(!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()))return;
            scheduleFirmware(context,true);
            try{if(new JSONArray(prefs(context).getString(CONFIG,"[]")).length()>0)start(context);}catch(Exception ignored){}
        }
    }
    public static class ScanReceiver extends BroadcastReceiver {
        @Override public void onReceive(Context context,Intent intent){
            if(!SCAN_ACTION.equals(intent.getAction()))return;
            MonitorService service=activeMonitor;
            if(service!=null)service.onScanIntent(intent);
            else try{if(new JSONArray(prefs(context).getString(CONFIG,"[]")).length()>0)start(context);}catch(Exception ignored){}
        }
    }
    public static class MonitorService extends Service {
        private BluetoothLeScanner scanner;
        private PendingIntent scanIntent;
        private long scanToken;
        private int scanAttempts;
        private String scanStatus="Starting";
        private final Handler handler=new Handler(Looper.getMainLooper());
        private JSONArray config=new JSONArray();
        private NotificationManager notifications;
        private boolean scanning, foregroundStarted;
        private long lastCallbackElapsed, scanStartedElapsed, lastStatusElapsed, lastReadingAt;
        private long callbacks, payloads, matchedReadings;
        private String lastReadingTank="";
        private Set<String> activeAddresses=new HashSet<>();
        private final Map<String,String> lastFingerprints=new HashMap<>();
        private final Map<String,Long> lastMatchedAt=new HashMap<>();
        private final Map<String,String> knownAddresses=new HashMap<>();
        private final ExecutorService cloudWorker=Executors.newSingleThreadExecutor();
        private boolean cloudUploading;
        private volatile boolean cloudStopped;
        private static final String OUTBOX="phone-outbox:";
        private void enqueueCloud(JSONObject tank,byte[] data,String fingerprint,long at,int rssi){
            String owner=tank.optString("cloudAccountId"),origin=tank.optString("cloudOrigin"),id=tank.optString("id");
            if(owner.isEmpty()||origin.isEmpty()||id.isEmpty())return;
            try{
                String prefix=OUTBOX+owner+":"+id+":",lastKey="phone-last:"+owner+":"+id;
                JSONObject last=new JSONObject(prefs(this).getString(lastKey,"{}"));
                long cadence=Math.max(1,tank.optInt("radarMinutes",15))*60000L;
                if(fingerprint.equals(last.optString("fingerprint"))&&at-last.optLong("observedAt")<cadence)return;
                JSONObject reading=new JSONObject();reading.put("observedAt",at);reading.put("fingerprint",fingerprint);reading.put("rssi",rssi);
                int first=data.length>=3&&u(data[0])==0xd2&&u(data[1])==0xfc?2:0;
                for(int i=first+1;i<data.length;){
                    int field=u(data[i++]),value=u(data[i]);int n=field==0||field==1?1:field==85?4:2;
                    if(n==2)value|=u(data[i+1])<<8;
                    switch(field){
                        case 0:reading.put("packetId",value);break;
                        case 1:reading.put("batteryPct",value);break;
                        case 2:reading.put("temperatureC",((short)value)/100.0);break;
                        case 12:reading.put("voltageV",value/1000.0);break;
                        case 64:reading.put("distanceMm",value);break;
                    }i+=n;
                }
                JSONObject row=new JSONObject();row.put("tankId",id);row.put("sensorMac",tank.optString("sensorMac"));row.put("reading",reading);
                row.put("owner",owner);row.put("origin",origin);
                android.content.SharedPreferences.Editor edit=prefs(this).edit().putString(prefix+at,row.toString()).putString(lastKey,reading.toString());
                List<String> keys=new ArrayList<>();for(String key:prefs(this).getAll().keySet())if(key.startsWith(prefix))keys.add(key);
                Collections.sort(keys);for(int i=0;i<keys.size()-99;i++)edit.remove(keys.get(i));
                edit.apply();flushCloud();
            }catch(Exception ignored){}
        }
        private boolean cloudConfigured(JSONObject row){
            try{
                JSONArray current=new JSONArray(prefs(this).getString(CONFIG,"[]"));
                for(int i=0;i<current.length();i++){
                    JSONObject t=current.getJSONObject(i);
                    if(t.optString("id").equals(row.optString("tankId"))&&t.optString("sensorMac").equals(row.optString("sensorMac"))&&t.optString("cloudAccountId").equals(row.optString("owner"))&&t.optString("cloudOrigin").equals(row.optString("origin")))return true;
                }
            }catch(Exception ignored){}return false;
        }
        private void flushCloud(){
            if(cloudUploading||cloudStopped)return;
            cloudUploading=true;
            cloudWorker.execute(()->{
                try{
                    List<Map.Entry<String,JSONObject>> rows=new ArrayList<>();
                    for(Map.Entry<String,?> entry:prefs(this).getAll().entrySet()){
                        if(entry.getKey().startsWith(OUTBOX)&&entry.getValue() instanceof String){
                            try{rows.add(new AbstractMap.SimpleEntry<>(entry.getKey(),new JSONObject((String)entry.getValue())));}catch(JSONException ignored){}
                        }
                    }
                    rows.sort(Comparator.comparingLong(e->e.getValue().optJSONObject("reading").optLong("observedAt")));
                    for(Map.Entry<String,JSONObject> entry:rows){
                        JSONObject row=entry.getValue();if(cloudStopped)break;if(!cloudConfigured(row))continue;
                        String origin=row.optString("origin"),token=readMonitorToken(this,origin);if(token==null)continue;
                        if(cloudStopped||!cloudConfigured(row))continue;
                        JSONObject body=new JSONObject();body.put("accountId",row.optString("owner"));body.put("tankId",row.optString("tankId"));body.put("sensorMac",row.optString("sensorMac"));body.put("reading",row.getJSONObject("reading"));
                        HttpURLConnection conn=(HttpURLConnection)new URL(origin+"/api/v1/monitoring/readings").openConnection();
                        try{
                            conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(8000);conn.setReadTimeout(8000);conn.setRequestMethod("POST");conn.setDoOutput(true);
                            conn.setRequestProperty("Authorization","Bearer "+token);conn.setRequestProperty("Content-Type","application/json");
                            try(OutputStream out=conn.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}
                            int status=conn.getResponseCode();
                            if(status>=200&&status<300)prefs(this).edit().remove(entry.getKey()).apply();
                            else break;
                        }finally{conn.disconnect();}
                    }
                }catch(Exception ignored){}finally{handler.post(()->cloudUploading=false);}
            });
        }

        private void onScanIntent(Intent intent){
            if(!scanning||intent.getLongExtra(SCAN_TOKEN,0)!=scanToken)return;
            int error=intent.getIntExtra(BluetoothLeScanner.EXTRA_ERROR_CODE,0);
            if(error!=0){stopScan();scanStatus="Scan error "+error+"; retrying";refreshStatus(true);return;}
            ArrayList<ScanResult> results;
            if(Build.VERSION.SDK_INT>=33)results=intent.getParcelableArrayListExtra(BluetoothLeScanner.EXTRA_LIST_SCAN_RESULT,ScanResult.class);
            else results=intent.getParcelableArrayListExtra(BluetoothLeScanner.EXTRA_LIST_SCAN_RESULT);
            if(results!=null)for(ScanResult result:results)receive(result);
        }
        private final Runnable retry=new Runnable(){public void run(){
            long now=SystemClock.elapsedRealtime();
            // Sensors can sleep for an hour. Silence alone is not a fault; a
            // bounded rescan recovers silent scan failures; retry more quickly
            // during initial startup, then back off for sleeping sensors.
            long quietLimit=callbacks==0&&scanAttempts<4?60000:300000;
            if(scanning&&now-Math.max(scanStartedElapsed,lastCallbackElapsed)>=quietLimit){stopScan();}
            if(!scanning)startScan();else refreshStatus(true);
            flushCloud();handler.postDelayed(this,30000);
        }};
        @Override public IBinder onBind(Intent i){return null;}
        @Override public void onCreate(){
            super.onCreate();activeMonitor=this;notifications=getSystemService(NotificationManager.class);
            notifications.createNotificationChannel(new NotificationChannel(STATUS,"Tank monitoring",NotificationManager.IMPORTANCE_LOW));
            manager(this);
        }
        private PendingIntent openApp(){
            Intent i=getPackageManager().getLaunchIntentForPackage(getPackageName());
            return i==null?null:PendingIntent.getActivity(this,0,i,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        }
        private Notification notification(String channel,String title,String body,boolean ongoing){
            String compact=body.split("\\n",2)[0];
            return new Notification.Builder(this,channel).setSmallIcon(android.R.drawable.stat_notify_more)
                .setContentTitle(title).setContentText(compact).setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(openApp()).setOngoing(ongoing).setOnlyAlertOnce(true).setAutoCancel(!ongoing).build();
        }
        // Keep the required foreground notification static: do not recreate a dismissed card on each reading.
        private void refreshStatus(boolean force) { /* scan telemetry remains internal */ }
        private Set<String> configuredAddresses(){
            Set<String> out=new HashSet<>();
            for(int i=0;i<config.length();i++){
                JSONObject t=config.optJSONObject(i);if(t==null)continue;
                for(String address:new String[]{t.optString("radioAddress"),t.optString("sensorMac")}){
                    address=TankScanIdentity.mac(address);if(!address.isEmpty())out.add(address);
                }
            }
            return out;
        }
        @Override public int onStartCommand(Intent intent,int flags,int startId){
            if(!foregroundStarted){startForeground(FOREGROUND_ID,notification(STATUS,"TroutSense","Bluetooth monitoring",true));foregroundStarted=true;}
            try{config=new JSONArray(prefs(this).getString(CONFIG,"[]"));}catch(Exception e){config=new JSONArray();}
            if(config.length()==0){stopSelf();return START_NOT_STICKY;}
            Set<String> keep=new HashSet<>();
            for(int i=0;i<config.length();i++){JSONObject t=config.optJSONObject(i);if(t!=null)keep.add(t.optString("id"));}
            synchronized(TankMonitorPlugin.class){states.keySet().retainAll(keep);}
            handler.removeCallbacks(retry);
            if(scanning&&!configuredAddresses().equals(activeAddresses))stopScan();
            if(!scanning)startScan();else refreshStatus(true);
            flushCloud();handler.postDelayed(retry,30000);
            return START_STICKY;
        }
        private void startScan(){
            scanAttempts++;
            try{
                if(!permitted(this))throw new IllegalStateException("Bluetooth permission missing");
                BluetoothManager mgr=getSystemService(BluetoothManager.class);
                BluetoothAdapter adapter=mgr.getAdapter();
                if(adapter==null||!adapter.isEnabled())throw new IllegalStateException("Bluetooth not ready");
                scanner=adapter.getBluetoothLeScanner();if(scanner==null)throw new IllegalStateException("Bluetooth scanner unavailable");
                // Keep real filters so Android can continue scanning with the display off.
                // Address filters also catch short-name telemetry and separate full-name
                // advertisements without depending on service-data filter offloading.
                activeAddresses=configuredAddresses();
                List<ScanFilter> filters=new ArrayList<>();
                for(String address:activeAddresses)filters.add(new ScanFilter.Builder().setDeviceAddress(address).build());
                filters.add(new ScanFilter.Builder().setServiceData(BTHOME,new byte[]{0x40}).build());
                filters.add(new ScanFilter.Builder().setServiceData(BTHOME,new byte[]{(byte)0xd2,(byte)0xfc,0x40}).build());
                // Match the short-name telemetry advertisement as well as known
                // addresses and BTHome service data. Identity is still verified
                // before a reading is evaluated.
                filters.add(new ScanFilter.Builder().setDeviceName("XM126").build());
                scanToken=SystemClock.elapsedRealtimeNanos();
                Intent delivery=new Intent(this,ScanReceiver.class).setAction(SCAN_ACTION).putExtra(SCAN_TOKEN,scanToken);
                int flags=Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0;
                // A previous process may have died without unregistering its
                // system scan. Remove that registration before creating a new one.
                PendingIntent previous=PendingIntent.getBroadcast(this,12603,delivery,flags|PendingIntent.FLAG_NO_CREATE);
                if(previous!=null){
                    try{scanner.stopScan(previous);}catch(RuntimeException ignored){}
                    previous.cancel();
                }
                scanIntent=PendingIntent.getBroadcast(this,12603,delivery,flags|PendingIntent.FLAG_UPDATE_CURRENT);
                // Use system-delivered scan results rather than process-bound
                // ScanCallback delivery. Android can deliver these while no
                // Activity or WebView has been opened since boot.
                int error=scanner.startScan(filters,new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                    .setCallbackType(ScanSettings.CALLBACK_TYPE_ALL_MATCHES).setReportDelay(0).build(),scanIntent);
                if(error!=0)throw new IllegalStateException("Scan registration error "+error);
                scanning=true;scanStartedElapsed=SystemClock.elapsedRealtime();scanStatus="System scan registered";refreshStatus(true);
            }catch(RuntimeException e){stopScan();scanStatus=e.getMessage()==null?"Bluetooth unavailable":e.getMessage();refreshStatus(true);}
        }
        private void stopScan(){
            scanning=false;
            if(scanner!=null&&scanIntent!=null)try{scanner.stopScan(scanIntent);}catch(RuntimeException ignored){}
            if(scanIntent!=null)scanIntent.cancel();
            scanIntent=null;scanner=null;scanToken=0;
        }
        @Override public void onDestroy(){if(activeMonitor==this)activeMonitor=null;cloudStopped=true;cloudWorker.shutdownNow();handler.removeCallbacksAndMessages(null);stopScan();super.onDestroy();}
        private static int u(byte b){return b&255;}
        private static int distance(byte[] b){
            if(b==null||b.length<2)return -1;
            int first=b.length>=3&&u(b[0])==0xd2&&u(b[1])==0xfc?2:0;
            if(u(b[first])!=0x40)return -1;
            int seen=0,mm=-1; boolean liters=false;Set<Integer> ids=new HashSet<>();
            for(int i=first+1;i<b.length;){int id=u(b[i++]),n;if(!ids.add(id))return -1;
                switch(id){case 0:n=1;seen|=1;break;case 1:n=1;seen|=2;break;case 2:n=2;seen|=4;break;case 12:n=2;seen|=8;break;case 64:n=2;break;case 85:n=4;liters=true;break;default:return -1;}
                if(i+n>b.length)return -1;if(id==1&&u(b[i])>100)return -1;if(id==64)mm=u(b[i])+(u(b[i+1])<<8);i+=n;
            }return seen==15&&(liters==(mm>=0))?(mm>=0?mm:-2):-1;
        }
        private void receive(ScanResult r){
            if(!scanning||r.getScanRecord()==null)return;
            callbacks++;lastCallbackElapsed=SystemClock.elapsedRealtime();
            String address="",advertised=r.getScanRecord().getDeviceName();
            try{
                address=TankScanIdentity.mac(r.getDevice().getAddress());
                // Android may have cached the full local name from a separate advertisement.
                if(TankScanIdentity.advertisedMac(advertised).isEmpty()){
                    String cached=r.getDevice().getName();
                    if(!TankScanIdentity.advertisedMac(cached).isEmpty())advertised=cached;
                }
            }catch(SecurityException ignored){}
            String named=TankScanIdentity.advertisedMac(advertised);
            if(!address.isEmpty()&&!named.isEmpty())knownAddresses.put(address,named);
            String learned=knownAddresses.getOrDefault(address,"");
            byte[] data=r.getScanRecord().getServiceData(BTHOME);int mm=distance(data);
            if(mm==-1){refreshStatus(false);return;}
            payloads++;
            StringBuilder hex=new StringBuilder();
            int first=data.length>=3&&u(data[0])==0xd2&&u(data[1])==0xfc?2:0;
            for(int i=first;i<data.length;i++)hex.append(String.format(Locale.US,"%02x",u(data[i])));
            String fingerprint=hex.toString();
            JSONObject match=null;
            for(int i=0;i<config.length();i++){
                JSONObject t=config.optJSONObject(i);
                if(t!=null&&TankScanIdentity.matches(t.optString("sensorMac"),t.optString("radioAddress"),address,named,learned)){
                    if(match!=null){refreshStatus(false);return;} // Ambiguous identity: never alert the wrong tank.
                    match=t;
                }
            }
            if(match!=null){
                String id=match.optString("id");long now=System.currentTimeMillis();
                // Count measurements, not every repeated radio packet within a burst.
                if(!fingerprint.equals(lastFingerprints.get(id))||now-lastMatchedAt.getOrDefault(id,0L)>=10000){
                    lastFingerprints.put(id,fingerprint);lastMatchedAt.put(id,now);
                    lastReadingAt=now;lastReadingTank=match.optString("name");matchedReadings++;
                    rememberReading(this,match,fingerprint,now,r.getRssi());
                    enqueueCloud(match,data,fingerprint,now,r.getRssi());
                    evaluateReading(this,match,mm,fingerprint,now);
                }
            }
            refreshStatus(false);
        }
    }
}
