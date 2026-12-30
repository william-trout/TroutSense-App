// A registered relay is the exclusive sensor radio for both native and web
// installations. A cached positive observation survives transient outages;
// only an authoritative account registry can clear it.
export function relayRequired({realAccountMode,demoMode,cached,registry,account,local=false}){
 return !demoMode&&(!!local||!!realAccountMode&&(!!cached||!!registry?.length||!!account?.length));
}

// Route selection is independent of permission to upload. Registration does
// not authorize telemetry, and a signed-out established account may still
// have a valid account-scoped monitoring credential.
// The HTTPS PWA cannot fetch an ordinary HTTP LAN endpoint on iOS.
 // Top-level navigation is the browser-compatible local Wi-Fi fallback.
 export function relayLanUrl(id){
  const mac=String(id??'').replaceAll(':','').toUpperCase();
  if(!/^[0-9A-F]{12}$/.test(mac)||mac==='000000000000'||/^02/.test(mac))return null;
  return 'http://troutsense-'+mac.toLowerCase()+'.local/';
 }
 export function localWifiCandidate(local,cloud){
  const valid=rows=>rows.find(r=>relayLanUrl(r.id??r.relayId)&&!r.releasePending);
  return valid(local.filter(r=>r.localRegistered&&r.registrationStatus==='registered'))??valid(cloud.filter(r=>r.lanReady===true))??null;
 }
 export function readingRoute({accountEstablished=false,cloudReachable=false,relayRegistered=false,ios=false,bluetoothAvailable=true}={}){
 if(accountEstablished&&cloudReachable)return 'cloud';
 if(relayRegistered)return 'relay-wifi';
 return !ios&&bluetoothAvailable?'sensor-ble':'unavailable';
}
