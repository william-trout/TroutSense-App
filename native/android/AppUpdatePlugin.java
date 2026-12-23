package com.xm126.tankmonitor;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.io.*;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name="AppUpdater")
public class AppUpdatePlugin extends Plugin {
    private static final String REPO="william-trout/TroutSense-App";
    private static final String APK="TroutSense-Tank-Monitor.apk";
    private static final String PREFIX="tank-monitor-v";
    private static final long MAX_APK=64L*1024*1024;
    private final AtomicBoolean busy=new AtomicBoolean(false);

    private static long code(String version) throws IOException {
        if(version==null||!version.matches("[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}"))throw new IOException("Invalid app version.");
        String[] p=version.split("\\.");
        return Long.parseLong(p[0])*1000000+Long.parseLong(p[1])*1000+Long.parseLong(p[2]);
    }
    private PackageInfo installed() throws Exception {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(),signatureFlags());
    }
    private static long versionCode(PackageInfo p){return Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode;}
    private static int signatureFlags(){return Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;}
    private static Set<String> signers(PackageInfo p) throws IOException {
        Signature[] s=Build.VERSION.SDK_INT>=28?(p.signingInfo==null?null:p.signingInfo.getApkContentsSigners()):p.signatures;
        if(s==null||s.length==0)throw new IOException("Missing APK signature.");
        Set<String> set=new HashSet<>();for(Signature x:s)set.add(x.toCharsString());return set;
    }
    private static boolean allowed(URL url){
        String host=url.getHost().toLowerCase(Locale.ROOT);
        return "https".equals(url.getProtocol())&&url.getUserInfo()==null&&(url.getPort()==-1||url.getPort()==443)&&
            Arrays.asList("api.github.com","github.com","release-assets.githubusercontent.com","objects.githubusercontent.com","github-releases.githubusercontent.com").contains(host);
    }
    private static HttpsURLConnection connect(String address) throws Exception {
        URL url=new URL(address);
        for(int i=0;i<6;i++){
            if(!allowed(url))throw new IOException("Unexpected download destination.");
            HttpsURLConnection c=(HttpsURLConnection)url.openConnection();
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(20000);
            c.setRequestProperty("User-Agent","TroutSense-Tank-Monitor");
            int status=c.getResponseCode();
            if(status==200)return c;
            String target=c.getHeaderField("Location");c.disconnect();
            if(status>=300&&status<400&&target!=null){url=new URL(url,target);continue;}
            throw new IOException("Update server returned HTTP "+status+". Try again later.");
        }
        throw new IOException("Too many download redirects.");
    }
    private static byte[] small(String url,int limit) throws Exception {
        HttpsURLConnection c=connect(url);
        try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] b=new byte[8192];int n;
            while((n=in.read(b))!=-1){if(out.size()+n>limit)throw new IOException("Update metadata too large.");out.write(b,0,n);}
            return out.toByteArray();
        }finally{c.disconnect();}
    }
    private static String latest() throws Exception {
        JSONObject json=new JSONObject(new String(small("https://api.github.com/repos/"+REPO+"/releases/latest",512*1024),StandardCharsets.UTF_8));
        String tag=json.optString("tag_name","");
        if(json.optBoolean("draft")||json.optBoolean("prerelease")||!tag.startsWith(PREFIX))throw new IOException("No approved app release.");
        String version=tag.substring(PREFIX.length());code(version);return version;
    }
    private static String asset(String version,String filename){return "https://github.com/"+REPO+"/releases/download/"+PREFIX+version+"/"+filename;}
    private static String hex(byte[] b){StringBuilder out=new StringBuilder();for(byte x:b)out.append(String.format(Locale.ROOT,"%02x",x&255));return out.toString();}
    private File download(String version,PackageInfo current) throws Exception {
        String checksum=new String(small(asset(version,APK+".sha256"),2048),StandardCharsets.UTF_8).trim();
        if(!checksum.matches("[a-fA-F0-9]{64}\\s+\\*?TroutSense-Tank-Monitor\\.apk"))throw new IOException("Invalid APK checksum.");
        File dir=new File(getContext().getCacheDir(),"app-update");
        if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("Cannot prepare update download.");
        File file=new File(dir,APK);
        if(file.exists()&&!file.delete())throw new IOException("Cannot replace previous download.");
        boolean verified=false;
        try {
            MessageDigest hash=MessageDigest.getInstance("SHA-256");
            HttpsURLConnection c=connect(asset(version,APK));
            long total=0,start=android.os.SystemClock.elapsedRealtime();
            try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(file)){
                byte[] b=new byte[32768];int n;
                while((n=in.read(b))!=-1){total+=n;if(total>MAX_APK||android.os.SystemClock.elapsedRealtime()-start>180000)throw new IOException("Update download exceeded its limit.");hash.update(b,0,n);out.write(b,0,n);}
            }finally{c.disconnect();}
            if(total==0||!hex(hash.digest()).equalsIgnoreCase(checksum.substring(0,64)))throw new IOException("APK checksum verification failed.");
            PackageInfo candidate=getContext().getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(),signatureFlags());
            if(candidate==null||!current.packageName.equals(candidate.packageName)||!version.equals(candidate.versionName)||code(version)!=versionCode(candidate)||versionCode(candidate)<=versionCode(current)||!signers(current).equals(signers(candidate)))throw new IOException("APK identity, version or signing certificate does not match.");
            verified=true;return file;
        }finally{if(!verified)file.delete();}
    }
    @PluginMethod public void check(PluginCall call){
        new Thread(()->{
            try{PackageInfo current=installed();String version=latest();JSObject r=new JSObject();r.put("installed",current.versionName);r.put("latest",version);r.put("available",code(version)>versionCode(current));call.resolve(r);}
            catch(Exception e){call.reject("Unable to check for app updates. "+e.getMessage());}
        },"troutsense-app-check").start();
    }
    @PluginMethod public void install(PluginCall call){
        if(!busy.compareAndSet(false,true)){call.reject("An app update is already running.");return;}
        Activity activity=getActivity();
        if(activity==null||activity.isFinishing()){busy.set(false);call.reject("Open Tank Monitor to install an update.");return;}
        if(Build.VERSION.SDK_INT>=26&&!getContext().getPackageManager().canRequestPackageInstalls()){
            activity.runOnUiThread(()->{
                try{Intent intent=new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getContext().getPackageName()));activity.startActivity(intent);JSObject r=new JSObject();r.put("status","permission");call.resolve(r);}
                catch(Exception e){call.reject("Allow installation from Tank Monitor in Android settings, then try again.");}
                finally{busy.set(false);}
            });return;
        }
        new Thread(()->{
            try{
                String version=call.getString("version","");
                PackageInfo current=installed();
                if(code(version)<=versionCode(current)||!version.equals(latest()))throw new IOException("The available release changed. Check for updates again.");
                File file=download(version,current);
                activity.runOnUiThread(()->{
                    try{
                        if(activity.isFinishing()||activity.isDestroyed())throw new IOException("Reopen Tank Monitor and retry.");
                        Uri uri=FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".fileprovider",file);
                        Intent intent=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        activity.startActivity(intent);JSObject r=new JSObject();r.put("status","installer");call.resolve(r);
                    }catch(Exception e){call.reject("Unable to open Android's installer. "+e.getMessage());}
                    finally{busy.set(false);}
                });
            }catch(Exception e){busy.set(false);call.reject("Update not installed. "+e.getMessage());}
        },"troutsense-app-install").start();
    }
}
