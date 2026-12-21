// Merge a single durable maintenance operation into an authoritative account
// snapshot. A stale local change must never erase edits from another phone.
const fields=t=>t?JSON.stringify([t.id,t.sensorMac,t.name,t.color,t.fullMm,t.emptyMm,t.radarMinutes??null,t.alert.enabled,t.alert.direction,t.alert.threshold,t.alert.confirm,t.alert.repeatMinutes,t.alert.hysteresis]):null;
export function mergeTankOperation(remote,op){
 const current=remote.find(t=>t.id===op.id);
 if(fields(current)===fields(op.value))return {tanks:remote,changed:false};
 if(fields(current)!==fields(op.base))return {conflict:true};
 if(op.value&&remote.some(t=>t.id!==op.id&&t.sensorMac===op.value.sensorMac))return {conflict:true};
 return {tanks:op.value?[...remote.filter(t=>t.id!==op.id),op.value]:remote.filter(t=>t.id!==op.id),changed:true};
}
export function enqueueTankOperation(queue,id,base,value){
 const existing=queue.find(op=>op.id===id);
 const op={id,base:existing?existing.base:base,value};
 return [...queue.filter(op=>op.id!==id),op];
}
