export const DISCOVERY_WAIT_MS=75000;
export function scanStatus({active,starting,startedAt,rawCount,qualifiedCount,now=Date.now()}){
 if(starting)return {title:'Waiting for Bluetooth Permission',detail:'Allow nearby devices to start scanning.'};
 if(!active)return {title:startedAt?'Bluetooth Scan Stopped':'Bluetooth Scan Not Started',detail:startedAt?'Start Bluetooth Scan again to discover nearby devices. Previous readings are retained.':'Start Bluetooth Scan to discover XM126 sensors and tank relays.'};
 if(qualifiedCount)return {title:qualifiedCount+' Qualified Device'+(qualifiedCount===1?'':'s')+' Found',detail:'Scanning continues for new readings and devices.'};
 const remaining=Math.max(0,Math.ceil((DISCOVERY_WAIT_MS-Math.max(0,now-startedAt))/1000));
 if(remaining)return {title:'Searching for Nearby Devices…',detail:'Waiting for XM126 or Tank Relay advertisements · '+remaining+' seconds remaining before reporting no results.'};
 return {title:'No Qualified Devices Found Yet',detail:rawCount?'Other Bluetooth advertisements are being received. No compatible XM126 sensor or tank relay has been identified yet. Scanning continues.':'No Bluetooth advertisements have been received yet. Check that Bluetooth is enabled and the sensor is powered and nearby. Scanning continues.'};
}

// Active monitoring stays green, even while waiting for telemetry. Reading
// freshness remains visible in the label and individual tank statuses.
export function liveMonitoringStatus({active,starting,age,error,wanted}){
 const label=starting?'Starting Bluetooth Monitoring…':active?(age===null?'Bluetooth Monitoring Active · Waiting for Readings':age<=20?'Bluetooth Monitoring Active · Receiving Readings':'Bluetooth Monitoring Active · No Recent Readings'):error?'Enable Bluetooth Monitoring':wanted?'Bluetooth Monitoring Not Active':'Bluetooth Monitoring Off';
 return {label,warn:!active};
}
