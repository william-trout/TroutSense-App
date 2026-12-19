import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const dir=mkdtempSync(join(tmpdir(),'tank-alert-test-'));
const engine=readFileSync(new URL('../native/android/TankAlertState.java',import.meta.url),'utf8').replace(/^package .*?;\s*/,'');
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
  System.out.println("Android shared alert state tests passed.");
 }
}
`;
try{
 const file=join(dir,'TankAlertStateTest.java');writeFileSync(file,test+'\n'+engine);
 const run=spawnSync('java',[file],{encoding:'utf8'});process.stdout.write(run.stdout??'');process.stderr.write(run.stderr??'');assert.equal(run.status,0);
}finally{rmSync(dir,{recursive:true,force:true});}
