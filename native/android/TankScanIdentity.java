package com.xm126.tankmonitor;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

// The advertised MAC identifies a tank; the Android scan address is a
// persisted, locally observed transport identity for that same sensor.
final class TankScanIdentity {
    private static final Pattern MAC=Pattern.compile("(?i)^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$");
    private static final Pattern NAME=Pattern.compile("(?i)^XM126\\s*(?:-\\s*)?([0-9a-f]{2}(?::[0-9a-f]{2}){5})$");
    static String mac(String value){
        return value!=null&&MAC.matcher(value.trim()).matches()?value.trim().toUpperCase(Locale.US):"";
    }
    static String advertisedMac(String name){
        Matcher m=NAME.matcher(name==null?"":name.trim());
        return m.matches()?mac(m.group(1)):"";
    }
    static boolean matches(String sensor,String savedRadio,String radio,String named,String learned){
        sensor=mac(sensor);savedRadio=mac(savedRadio);radio=mac(radio);named=mac(named);learned=mac(learned);
        if(sensor.isEmpty())return false;
        if(!named.isEmpty())return sensor.equals(named);
        if(!learned.isEmpty())return sensor.equals(learned);
        return !radio.isEmpty()&&(sensor.equals(radio)||radio.equals(savedRadio));
    }
}
