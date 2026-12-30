// A registered relay is the exclusive sensor radio for both native and web
// installations. A cached positive observation survives transient outages;
// only an authoritative account registry can clear it.
export function relayRequired({realAccountMode,demoMode,cached,registry,account,local=false}){
 return !demoMode&&(!!local||!!realAccountMode&&(!!cached||!!registry?.length||!!account?.length));
}

// Route selection is independent of permission to upload. Registration does
// not authorize telemetry, and a signed-out established account may still
// have a valid account-scoped monitoring credential.
export function readingRoute({accountEstablished=false,cloudReachable=false,relayRegistered=false,ios=false,bluetoothAvailable=true}={}){
 if(accountEstablished&&cloudReachable)return 'cloud';
 if(relayRegistered)return 'relay-wifi';
 return !ios&&bluetoothAvailable?'sensor-ble':'unavailable';
}
