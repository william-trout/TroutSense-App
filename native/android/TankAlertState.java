package com.xm126.tankmonitor;

// One state machine for both BLE sources. A cooldown starts only when
// Android accepts a notification; duplicate packets never count twice.
final class TankAlertState {
    String settings="",fingerprint="";
    long observed=0,lastSent;
    int count=0;
    boolean active=false;
    TankAlertState(long lastSent){this.lastSent=lastSent;}
    boolean sample(String settings,String fingerprint,long now,double percent,boolean over,double threshold,double hysteresis,int confirm,long repeat){
        if(!settings.equals(this.settings)){
            this.settings=settings;count=0;active=false;this.fingerprint="";observed=0;
        }
        if(!Double.isFinite(percent)){count=0;return false;}
        if(fingerprint.equals(this.fingerprint)&&Math.abs(now-observed)<10000)return false;
        if(now<observed)return false;
        this.fingerprint=fingerprint;observed=now;
        boolean hit=over?percent>=threshold:percent<=threshold;
        boolean clear=!hit&&(over?percent<=Math.max(0,threshold-hysteresis):percent>=Math.min(100,threshold+hysteresis));
        if(active&&clear){active=false;count=0;return false;}
        if(!active){count=hit?count+1:0;if(count>=confirm)active=true;}
        return active&&(lastSent<=0||now-lastSent>=repeat);
    }
    void delivered(long now){lastSent=now;}
}
