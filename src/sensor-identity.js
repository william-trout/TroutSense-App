// The advertised identity is stable; Web Bluetooth IDs are transport handles.
export function sensorMac(name){
 const m=/^XM126\s+(?:-\s*)?([0-9a-f]{2}(?::[0-9a-f]{2}){5})$/i.exec(String(name??'').trim());
 return m?m[1].toUpperCase():null;
}
export function knownMac(id,names){
 const n=names[id]??{},a=sensorMac(n.advertisedName),p=sensorMac(n.pairName);
 return a&&p&&a!==p?null:a||p;
}
export function sameSensor(a,b,names){
 if(!a||!b)return false;
 if(a===b)return true;
 const mac=knownMac(a,names);return !!mac&&mac===knownMac(b,names);
}
export function matchingTanks(id,aliases,names,tankMacs={}){
 const mac=knownMac(id,names);
 return Object.keys(aliases).filter(t=>{
  const old=aliases[t],stable=tankMacs[t]||knownMac(old,names);
  if(stable&&mac)return stable===mac;
  return old===id&&(!stable||!mac);
 });
}
export function reconcile(id,aliases,names,tankMacs){
 const hits=matchingTanks(id,aliases,names,tankMacs);
 if(hits.length!==1)return {tankId:null,conflict:hits.length>1,changed:false};
 const t=hits[0],mac=knownMac(id,names);
 let changed=false;
 if(mac&&!tankMacs[t]){tankMacs[t]=mac;changed=true;}
 if(aliases[t]!==id){aliases[t]=id;changed=true;}
 return {tankId:t,conflict:false,changed};
}
export function pendingKey(id,names){return knownMac(id,names)||id;}
export function pendingRecord(id,names,records){
 const key=pendingKey(id,names);
 if(records[key])return records[key];
 if(records[id])return records[id];
 const matches=Object.keys(records).filter(k=>sameSensor(k,id,names)).map(k=>records[k]);
 return matches.length&&matches.every(x=>x.hash===matches[0].hash&&x.version===matches[0].version)?matches[0]:undefined;
}

// Dashboard identity is a persisted physical MAC, never a browser handle.
// Keep legacy sensors recognizable without pretending their MAC is known.
export function tankSensorLabel(storedMac,id,names,fallbackName='XM126'){
 const mac=/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(storedMac??'')?storedMac.toUpperCase():knownMac(id,names);
 if(mac)return 'XM126 - '+mac;
 return id?(sensorMac(fallbackName)&&knownMac(id,names)===null?'XM126':fallbackName)+' · MAC Not Available':'';
}
