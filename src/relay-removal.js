// Keep the entire ownership transfer within one foreground Bluetooth lease.
// The relay closes each connection before the reboot/reconnection begins.
export async function removeRelaySensor({scope,auth,mac,withSession,finish,removeTank=false,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 let stage='checking sensor ownership';
 try{
 scope.check();
 scope.report('Checking sensor ownership…');
 if(!auth.owns(mac))await scope.guard(()=>auth.syncAccount([mac]))();
 if(!auth.owns(mac))throw Error('This sensor is not linked to your Cloud account.');
 if(!auth.factoryConfirmed(mac)){
  if(!auth.factoryResetPending(mac)){
   stage='connecting to the sensor';
   await withSession(async io=>{
    scope.check();stage='authorizing the sensor reset';scope.report('Connected. Verifying sensor ownership…');
    await auth.factoryReset(mac,io,{beforeReset:()=>{
     // Do not let Cancel race a destructive write or leave Cloud ownership
     // half released. Cancellation is available up to this boundary.
     scope.lockCancel();stage='sending the factory reset';scope.report('Sending factory reset. Please wait…');
    }});
   });
   if(!auth.factoryConfirmed(mac)){scope.finishing();stage='waiting for the sensor reboot';
    scope.report('Waiting for sensor factory reboot…');
    await wait(5000);scope.check();}
  }else scope.report('Resuming confirmation of the sensor factory reboot…');
  if(!auth.factoryConfirmed(mac)){stage='reconnecting after the factory reset';scope.report('Reconnecting to confirm the sensor factory reset…');
  await withSession(async io=>{
   scope.check();stage='verifying the sensor reboot';scope.report('Connected. Confirming the sensor factory reboot…');
   await auth.confirmFactoryReset(mac,io);
  },true);}
 }
 scope.lockCancel();scope.finishing();
 stage='releasing ownership in Cloud';scope.report('Releasing sensor ownership and tank configuration in Cloud…');
 const result=await auth.release(mac,{removeTank});
 stage='refreshing the tank configuration';scope.report('Removing tank from Cloud…');
 await finish(result);
 }catch(error){if(error.name==='AbortError')throw error;const timeout=error.code==='BLE_TIMEOUT'||/connection window timed out|did not connect to the sensor before timeout/i.test(error.message);throw Object.assign(Error('Removal stopped while '+stage+': '+error.message+(timeout?' Check sensor power and proximity to the relay.':'')),{code:error.code??(timeout?'BLE_TIMEOUT':undefined)});}
}
