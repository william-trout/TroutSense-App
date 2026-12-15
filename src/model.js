export const MINUTE=60000;
export const DEFAULT_ALERT={enabled:false,direction:'over',threshold:80,confirm:3,repeatMinutes:60,hysteresis:2};
export function validTank(t){return t&&typeof t.id==='string'&&t.id.length<=80&&typeof t.name==='string'&&t.name.trim().length>0&&t.name.length<=80&&Number.isFinite(t.fullMm)&&t.fullMm>=0&&Number.isFinite(t.emptyMm)&&t.emptyMm>t.fullMm&&t.emptyMm<=15000&&Number.isFinite(t.capacityLiters)&&t.capacityLiters>=0&&t.capacityLiters<=100000&&typeof t.alert?.enabled==='boolean'&&['over','under'].includes(t.alert.direction)&&Number.isFinite(t.alert.threshold)&&t.alert.threshold>=0&&t.alert.threshold<=100&&Number.isInteger(t.alert.confirm)&&t.alert.confirm>=1&&t.alert.confirm<=20&&Number.isFinite(t.alert.repeatMinutes)&&t.alert.repeatMinutes>=1&&t.alert.repeatMinutes<=1440&&Number.isFinite(t.alert.hysteresis)&&t.alert.hysteresis>=0&&t.alert.hysteresis<=20;}
export function level(t,r){if(!r||r.distanceMm==null||!Number.isFinite(r.distanceMm)||!validTank(t))return null;return Math.max(0,Math.min(100,100*(t.emptyMm-r.distanceMm)/(t.emptyMm-t.fullMm)));}
export function fresh(r,now=Date.now(),minutes=35){return !!r&&Number.isFinite(r.observedAt)&&r.observedAt<=now+5000&&now-r.observedAt<=minutes*MINUTE;}
export function sameBurst(a,b){return !!a&&!!b&&a.packetId===b.packetId&&a.fingerprint===b.fingerprint&&Math.abs(a.observedAt-b.observedAt)<10000;}
export function evaluate(t,r,state={},now=Date.now(),isNew=true){const a=t.alert,p=level(t,r);let s={count:0,active:false,lastSent:0,...state};
 if(!a.enabled)return {state:{count:0,active:false,lastSent:0},event:null};
 if(p===null||!fresh(r,now))return {state:{...s,count:0},event:null};
 const hit=a.direction==='over'?p>=a.threshold:p<=a.threshold;
 const clear=a.direction==='over'?p<a.threshold-a.hysteresis||p===0&&a.threshold===0:p>a.threshold+a.hysteresis||p===100&&a.threshold===100;
 if(s.active&&clear){s={count:0,active:false,lastSent:0};return {state:s,event:null};}
 if(!s.active&&isNew)s.count=hit?s.count+1:0;
 if(!s.active&&s.count>=a.confirm){s.active=true;s.lastSent=now;return {state:s,event:'initial',percent:p};}
 if(s.active&&now-s.lastSent>=a.repeatMinutes*MINUTE){s.lastSent=now;return {state:s,event:'repeat',percent:p};}
 return {state:s,event:null};
}
export function alertText(t,p){return t.name+': '+p.toFixed(1)+'% ('+t.alert.direction+' '+t.alert.threshold+'%)';}
