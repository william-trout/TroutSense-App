package com.xm126.tankmonitor;

import android.Manifest;
import android.app.*;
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
    private static boolean permitted(Context c){
        return Build.VERSION.SDK_INT<31 || (c.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN)==PackageManager.PERMISSION_GRANTED &&
            c.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)==PackageManager.PERMISSION_GRANTED);
    }
    private static boolean start(Context c){
        if(Build.VERSION.SDK_INT<26||!permitted(c))return false;
        try { c.startForegroundService(new Intent(c,MonitorService.class));return true; }
        catch(RuntimeException e){return false;}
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
    public static class BootReceiver extends BroadcastReceiver {
        @Override public void onReceive(Context context,Intent intent){
            if(!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()))return;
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
            handler.postDelayed(this,30000);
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
            handler.postDelayed(retry,30000);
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
        @Override public void onDestroy(){if(activeMonitor==this)activeMonitor=null;handler.removeCallbacksAndMessages(null);stopScan();super.onDestroy();}
        private static int u(byte b){return b&255;}
        private static int distance(byte[] b){
            if(b==null||b.length<2)return -1;
            int first=b.length>=3&&u(b[0])==0xd2&&u(b[1])==0xfc?2:0;
            if(u(b[first])!=0x40)return -1;
            int seen=0,mm=-1; boolean liters=false;Set<Integer> ids=new HashSet<>();
            for(int i=first+1;i<b.length;){int id=u(b[i++]),n;if(!ids.add(id))return -1;
                switch(id){case 0:n=1;seen|=1;break;case 1:n=1;seen|=2;break;case 2:n=2;seen|=4;break;case 12:n=2;seen|=8;break;case 64:n=2;break;case 85:n=4;liters=true;break;default:return -1;}
                if(i+n>b.length)return -1;if(id==1&&u(b[i])>100)return -1;if(id==64)mm=u(b[i])+(u(b[i+1])<<8);i+=n;
            }return seen==15&&liters&&mm>=0?mm:-1;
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
            if(mm<0){refreshStatus(false);return;}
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
                    evaluateReading(this,match,mm,fingerprint,now);
                }
            }
            refreshStatus(false);
        }
    }
}
