// Relay IDs are stable across browsers; Web Bluetooth device IDs are not.
export function relayId(name){const m=/^TankRelay-([0-9a-f]{12})$/i.exec(name??'');return m?m[1].toUpperCase():null;}
export function relayName(id){return 'Tank Relay - '+id.match(/.{2}/g).join(':');}
export function assignTanks(ids,tanks){const allowed=new Set(tanks.map(t=>t.id));return [...new Set(ids)].filter(id=>allowed.has(id));}

// A tank can be covered by multiple relays. Keep every other assignment.
export function assignSensor(relays,tankId,choices){
 return relays.map(r=>{
  if(!choices.has(r.id)||r.tankIds.includes(tankId)===choices.get(r.id))return r;
  return {...r,tankIds:choices.get(r.id)?[...r.tankIds,tankId]:r.tankIds.filter(id=>id!==tankId)};
 });
}

// A restored account can use different local tank IDs for the same sensors.
export function restoreAssignments(relays,priorMacs,definitions){
 const byMac=new Map(definitions.map(t=>[t.sensorMac.toUpperCase(),t.id]));
 return relays.map(r=>({...r,tankIds:[...new Set(r.tankIds.map(id=>byMac.get(priorMacs[id]?.toUpperCase())).filter(Boolean))]}));
}
