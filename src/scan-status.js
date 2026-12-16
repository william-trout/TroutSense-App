export function scanStatus({active,starting,startedAt,rawCount,qualifiedCount,now=Date.now()}){
 if(starting)return {title:'Waiting for Bluetooth Permission',detail:'Allow nearby devices to start scanning.'};
 if(!active)return {title:startedAt?'Bluetooth Scan Stopped':'Bluetooth Scan Not Started',detail:startedAt?'Start Bluetooth Scan again to discover nearby devices. Previous readings are retained.':'Start Bluetooth Scan to discover XM126 sensors and TroutFin relays.'};
 if(qualifiedCount)return {title:qualifiedCount+' Qualified Device'+(qualifiedCount===1?'':'s')+' Found',detail:'Scanning continues for new readings and devices.'};
 if(now-startedAt<10000)return {title:'Searching for Nearby Devices…',detail:'Waiting for XM126 or TroutFin Relay advertisements.'};
 return {title:'No Qualified Devices Found',detail:rawCount?'Other Bluetooth advertisements are being received. No compatible XM126 sensor or TroutFin relay has been identified yet.':'No Bluetooth advertisements have been received yet. Check that Bluetooth is enabled and the sensor is powered and nearby.'};
}
