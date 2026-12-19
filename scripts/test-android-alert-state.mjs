import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const dir=mkdtempSync(join(tmpdir(),'tank-alert-test-'));
const engine=readFileSync(new URL('../native/android/TankAlertState.java',import.meta.url),'utf8').replace(/^package .*?;\s*/,'');
const identity=readFileSync(new URL('../native/android/TankScanIdentity.java',import.meta.url),'utf8').replace(/^package .*?;\s*/,'');
const test=`
class TankAlertStateTest {
 static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
 static boolean sample(TankAlertState s,String fp,long time,double pct){return s.sample("setting1",fp,time,pct,true,40,2,2,60000);}
 public static void main(String[] args){
  TankAlertState s=new TankAlertState(0);
  check(!sample(s,"packet1",100000,43),"first reading not enough");
  check(!sample(s,"packet1",100100,43),"foreground/background duplicate does not confirm");
  check(s.count==1,"duplicate not counted");
  check(sample(s,"packet2",110000,43),"second distinct reading triggers");
  check(s.lastSent==0,"blocked delivery must not start cooldown");
  check(sample(s,"packet3",120000,43),"retry next reading");
  s.delivered(120000);
  check(!sample(s,"packet3",120100,43),"duplicate cannot deliver");
  check(!sample(s,"packet4",130000,43),"cooldown applies");
  check(!sample(s,"packet5",140000,37),"hysteresis clears");
  check(!sample(s,"packet6",150000,43),"reconfirm first");
  check(!sample(s,"packet7",160000,43),"reconfirm during cooldown");
  check(sample(s,"packet8",180000,43),"repeat after cooldown");
  TankAlertState resumed=new TankAlertState(180000);
  check(!sample(resumed,"packet9",181000,43),"restart confirmation");
  check(!sample(resumed,"packet10",191000,43),"restart retains cooldown");
  TankAlertState fast=new TankAlertState(0);
  check(!fast.sample("fast","a",100000,90,true,40,2,3,120000),"first five-second reading");
  check(!fast.sample("fast","b",105000,90,true,40,2,3,120000),"second five-second reading");
  check(fast.sample("fast","c",110000,90,true,40,2,3,120000),"third five-second reading alerts");
  fast.delivered(110000);
  check(!fast.sample("fast","d",229999,90,true,40,2,3,120000),"before repeat deadline");
  check(fast.sample("fast","e",230000,90,true,40,2,3,120000),"repeat at two minutes");
  String sensor="AA:BB:CC:DD:EE:FF", radio="11:22:33:44:55:66", other="12:22:33:44:55:66";
  check(TankScanIdentity.advertisedMac("XM126 - aa:bb:cc:dd:ee:ff").equals(sensor),"full advertised name");
  check(TankScanIdentity.advertisedMac("XM126").isEmpty(),"short telemetry name");
  check(TankScanIdentity.matches(sensor,radio,radio,"",""),"persisted address works after reboot without name");
  check(TankScanIdentity.matches(sensor,"",sensor,"",""),"physical MAC fallback");
  check(TankScanIdentity.matches(sensor,"",radio,"",sensor),"separately learned identity");
  check(!TankScanIdentity.matches(sensor,radio,radio,other,""),"explicit conflicting identity rejected");
  check(!TankScanIdentity.matches(sensor,radio,other,"",""),"unconfigured address rejected");
  System.out.println("Android shared alert state and background identity tests passed.");
 }
}
`;
try{
 const file=join(dir,'TankAlertStateTest.java');writeFileSync(file,'import java.util.Locale;\nimport java.util.regex.Matcher;\nimport java.util.regex.Pattern;\n'+test+'\n'+engine+'\n'+identity.replace(/^import .*?;\s*/gm,''));
 const run=spawnSync('java',[file],{encoding:'utf8'});process.stdout.write(run.stdout??'');process.stderr.write(run.stderr??'');assert.equal(run.status,0);
}finally{rmSync(dir,{recursive:true,force:true});}
