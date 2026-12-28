// A registered relay is the exclusive sensor radio for both native and web
// installations. A cached positive observation survives transient outages;
// only an authoritative account registry can clear it.
export function relayRequired({realAccountMode,demoMode,cached,registry,account}){
 return !demoMode&&!!realAccountMode&&(!!cached||!!registry?.length||!!account?.length);
}
