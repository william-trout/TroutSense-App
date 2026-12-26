// A recent empty report is different from a missing/stale report. Only the
// relay's report tells us whether its BLE scanner has contacted the Cloud.
export function relayDiscoveryMessage(data,{now=Date.now(),done=false,elapsed=0,error=null}={}){
 const count=data?.sensors?.length??0,at=Number(data?.observedAt);
 const recent=Number.isFinite(at)&&at>0&&now-at<=60000;
 const prefix='Searching through relay… '+elapsed+' seconds. ';
 if(count)return count+' nearby sensor(s)'+(recent?' · Relay scan received just now or within the last minute.':'');
 if(error&&!data)return (done?'Could not retrieve relay scan results. ':prefix+'Waiting for the Cloud response. ')+error;
 if(!data)return done?'No relay scan report received. Check My Relays → Health.':prefix+'Checking for a relay scan report.';
 if(recent)return done?'Relay scan received, but no XM126 sensors detected. Power-cycle the sensor and keep it near the relay, then search again.':prefix+'Relay scan received; waiting for a sensor to advertise.';
 return done?'No recent Bluetooth scan report from the relay. Check My Relays → Health and keep the relay powered.':prefix+'No recent relay scan report yet.';
}
