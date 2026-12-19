package com.xm126.tankmonitor;

import android.Manifest;
import android.app.*;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.*;
import java.util.*;

@CapacitorPlugin(name="TankMonitor")
public class TankMonitorPlugin extends Plugin {
    private static final String PREF="tank_background_monitor", CONFIG="config";
    private static final String STATUS="tank_monitor_status", ALERTS="tank_monitor_alerts";
    private static final int FOREGROUND_ID=12601;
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
    @PluginMethod public void configure(PluginCall call){
        String config=call.getString("config","[]");
        try{
            JSONArray rows=new JSONArray(config);
            prefs(getContext()).edit().putString(CONFIG,config).commit();
            boolean active=rows.length()>0;
            if(!active)getContext().stopService(new Intent(getContext(),MonitorService.class));
            else if(!start(getContext())){call.reject("Background Bluetooth monitoring could not start. Check Bluetooth permissions.");return;}
            JSObject result=new JSObject();result.put("active",active);call.resolve(result);
        }catch(Exception e){call.reject("Invalid background monitor configuration.");}
    }
    public static class BootReceiver extends BroadcastReceiver {
        @Override public void onReceive(Context context,Intent intent){
            if(!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()))return;
            try{if(new JSONArray(prefs(context).getString(CONFIG,"[]")).length()>0)start(context);}catch(Exception ignored){}
        }
    }
    public static class MonitorService extends Service {
        private BluetoothLeScanner scanner;
        private final Handler handler=new Handler(Looper.getMainLooper());
        private JSONArray config=new JSONArray();
        private final Map<String,State> states=new HashMap<>();
        private NotificationManager notifications;
        private boolean scanning;
        private static class State {
            String settings="", fingerprint="";
            long observed=0,lastSent=0; int count=0; boolean active=false;
        }
        private final ScanCallback callback=new ScanCallback(){
            @Override public void onScanResult(int type,ScanResult result){handler.post(()->receive(result));}
            @Override public void onBatchScanResults(List<ScanResult> results){for(ScanResult r:results)handler.post(()->receive(r));}
            @Override public void onScanFailed(int error){handler.post(()->{stopScan();status("Bluetooth scan needs attention; retrying");});}
        };
        private final Runnable retry=new Runnable(){public void run(){if(!scanning)startScan();handler.postDelayed(this,30000);}};
        @Override public IBinder onBind(Intent i){return null;}
        @Override public void onCreate(){
            super.onCreate();notifications=getSystemService(NotificationManager.class);
            notifications.createNotificationChannel(new NotificationChannel(STATUS,"Tank monitoring",NotificationManager.IMPORTANCE_LOW));
            notifications.createNotificationChannel(new NotificationChannel(ALERTS,"Tank level alerts",NotificationManager.IMPORTANCE_HIGH));
        }
        private PendingIntent openApp(){
            Intent i=getPackageManager().getLaunchIntentForPackage(getPackageName());
            return i==null?null:PendingIntent.getActivity(this,0,i,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        }
        private Notification notification(String channel,String title,String body,boolean ongoing){
            return new Notification.Builder(this,channel).setSmallIcon(android.R.drawable.stat_notify_more)
                .setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(openApp()).setOngoing(ongoing).setAutoCancel(!ongoing).build();
        }
        private void status(String body){notifications.notify(FOREGROUND_ID,notification(STATUS,"TroutSense",body,true));}
        @Override public int onStartCommand(Intent intent,int flags,int startId){
            startForeground(FOREGROUND_ID,notification(STATUS,"TroutSense","Starting Bluetooth monitoring",true));
            try{config=new JSONArray(prefs(this).getString(CONFIG,"[]"));}catch(Exception e){config=new JSONArray();}
            if(config.length()==0){stopSelf();return START_NOT_STICKY;}
            Set<String> keep=new HashSet<>();
            for(int i=0;i<config.length();i++){JSONObject t=config.optJSONObject(i);if(t!=null)keep.add(t.optString("id"));}
            states.keySet().retainAll(keep);
            handler.removeCallbacks(retry);if(!scanning)startScan();else status("Monitoring "+config.length()+" tank(s) via Bluetooth");
            handler.postDelayed(retry,30000);
            return START_STICKY;
        }
        private void startScan(){
            try{
                if(!permitted(this))throw new IllegalStateException();
                BluetoothManager mgr=getSystemService(BluetoothManager.class);
                BluetoothAdapter adapter=mgr.getAdapter();
                if(adapter==null||!adapter.isEnabled())throw new IllegalStateException();
                scanner=adapter.getBluetoothLeScanner();if(scanner==null)throw new IllegalStateException();
                scanner.startScan(Collections.singletonList(new ScanFilter.Builder().setServiceData(BTHOME,new byte[]{0x40}).build()),
                    new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_POWER).setReportDelay(0).build(),callback);
                scanning=true;status("Monitoring "+config.length()+" tank(s) via Bluetooth");
            }catch(RuntimeException e){scanning=false;status("Bluetooth unavailable; open Tank Monitor to check permissions");}
        }
        private void stopScan(){if(scanner!=null)try{scanner.stopScan(callback);}catch(RuntimeException ignored){}scanner=null;scanning=false;}
        @Override public void onDestroy(){handler.removeCallbacksAndMessages(null);stopScan();super.onDestroy();}
        private static int u(byte b){return b&255;}
        private static int distance(byte[] b){
            if(b==null||b.length<2||u(b[0])!=0x40)return -1;
            int seen=0,mm=-1; boolean liters=false;Set<Integer> ids=new HashSet<>();
            for(int i=1;i<b.length;){int id=u(b[i++]),n;if(!ids.add(id))return -1;
                switch(id){case 0:n=1;seen|=1;break;case 1:n=1;seen|=2;break;case 2:n=2;seen|=4;break;case 12:n=2;seen|=8;break;case 64:n=2;break;case 85:n=4;liters=true;break;default:return -1;}
                if(i+n>b.length)return -1;if(id==1&&u(b[i])>100)return -1;if(id==64)mm=u(b[i])+(u(b[i+1])<<8);i+=n;
            }return seen==15&&liters&&mm>=0?mm:-1;
        }
        private void receive(ScanResult r){
            if(!scanning||r.getScanRecord()==null)return;
            byte[] data=r.getScanRecord().getServiceData(BTHOME);int mm=distance(data);if(mm<0)return;
            String advertised=r.getScanRecord().getDeviceName();
            String mac=advertised!=null&&advertised.matches("(?i)^XM126\\s*-\\s*[0-9a-f]{2}(?::[0-9a-f]{2}){5}$")?advertised.substring(advertised.length()-17):"";
            if(mac.isEmpty())return;
            long now=System.currentTimeMillis();String fingerprint=Arrays.toString(data);
            for(int i=0;i<config.length();i++){JSONObject t=config.optJSONObject(i);if(t==null||!mac.equalsIgnoreCase(t.optString("sensorMac")))continue;
                JSONObject a=t.optJSONObject("alert");if(a==null||!a.optBoolean("enabled"))continue;
                String id=t.optString("id");
                double full=t.optDouble("fullMm"),empty=t.optDouble("emptyMm");if(!(empty>full))continue;
                State s=states.get(id);String settings=full+":"+empty+":"+a.toString();
                if(s==null){s=new State();s.lastSent=prefs(this).getLong("sent:"+id,0);states.put(id,s);}
                if(!settings.equals(s.settings)){s.settings=settings;s.count=0;s.active=false;}
                if(fingerprint.equals(s.fingerprint)&&now-s.observed<10000)continue;
                s.fingerprint=fingerprint;s.observed=now;
                double percent=Math.max(0,Math.min(100,100*(empty-mm)/(empty-full))),threshold=a.optDouble("threshold"),h=a.optDouble("hysteresis",2);
                boolean over="over".equals(a.optString("direction")),hit=over?percent>=threshold:percent<=threshold;
                boolean clear=!hit&&(over?percent<=Math.max(0,threshold-h):percent>=Math.min(100,threshold+h));
                if(s.active&&clear){s.active=false;s.count=0;continue;}
                if(!s.active){s.count=hit?s.count+1:0;if(s.count>=a.optInt("confirm",3))s.active=true;}
                if(!s.active||now-s.lastSent<a.optDouble("repeatMinutes",60)*60000)continue;
                if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)continue;
                String message=String.format(Locale.US,"%s: %.1f%% (%s %.0f%%)",t.optString("name"),percent,over?"over":"under",threshold);
                notifications.notify(id,12602,notification(ALERTS,"Tank Alert",message,false));s.lastSent=now;
                prefs(this).edit().putLong("sent:"+id,now).apply();
            }
        }
    }
}
