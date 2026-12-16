// Relay IDs are stable across browsers; Web Bluetooth device IDs are not.
export function relayId(name){const m=/^TFRelay-([0-9a-f]{12})$/i.exec(name??'');return m?m[1].toUpperCase():null;}
export function relayName(id){return 'TroutFin Relay - '+id.match(/.{2}/g).join(':');}
export function assignTanks(ids,tanks){const allowed=new Set(tanks.map(t=>t.id));return [...new Set(ids)].filter(id=>allowed.has(id));}
