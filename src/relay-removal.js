// Keep the entire ownership transfer within one foreground Bluetooth lease.
// The relay closes each connection before the reboot/reconnection begins.
export async function removeRelaySensor({scope,auth,mac,withSession,finish,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 scope.check();
 scope.report('Checking sensor ownership…');
 if(!auth.owns(mac))await scope.guard(()=>auth.syncAccount([mac]))();
 if(!auth.owns(mac))throw Error('This sensor is not linked to your Cloud account.');
 if(!auth.factoryConfirmed(mac)){
  if(!auth.factoryResetPending(mac)){
   await withSession(async io=>{
    scope.check();scope.report('Connected. Verifying sensor ownership…');
    await auth.factoryReset(mac,io,{beforeReset:()=>{
     // Do not let Cancel race a destructive write or leave Cloud ownership
     // half released. Cancellation is available up to this boundary.
     scope.lockCancel();scope.report('Sending factory reset. Please wait…');
    }});
   });
   scope.finishing();
   scope.report('Waiting for sensor factory reboot…');
   await wait(5000);scope.check();
  }else scope.report('Resuming confirmation of the sensor factory reboot…');
  scope.report('Reconnecting to confirm the sensor factory reset…');
  await withSession(async io=>{
   scope.check();scope.report('Connected. Confirming the sensor factory reboot…');
   await auth.confirmFactoryReset(mac,io);
  },true);
 }
 scope.lockCancel();scope.finishing();
 scope.report('Releasing sensor ownership in Cloud…');
 await auth.release(mac);
 scope.report('Removing tank from Cloud…');
 await finish();
}
