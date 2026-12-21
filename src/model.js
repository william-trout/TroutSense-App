import {validRadarMinutes,freshnessMinutes} from './power-settings.js';
export const MINUTE=60000;
export const DEFAULT_ALERT={enabled:false,direction:'over',threshold:80,confirm:1,repeatMinutes:60,hysteresis:2};
export function validTank(t){return t&&typeof t.id==='string'&&t.id.length<=80&&typeof t.name==='string'&&t.name.trim().length>0&&t.name.length<=80&&Number.isFinite(t.fullMm)&&t.fullMm>=0&&Number.isFinite(t.emptyMm)&&t.emptyMm>t.fullMm&&t.emptyMm<=15000&&(t.radarMinutes==null||validRadarMinutes(t.radarMinutes))&&typeof t.alert?.enabled==='boolean'&&['over','under'].includes(t.alert.direction)&&Number.isFinite(t.alert.threshold)&&t.alert.threshold>=0&&t.alert.threshold<=100&&Number.isInteger(t.alert.confirm)&&t.alert.confirm>=1&&t.alert.confirm<=20&&Number.isFinite(t.alert.repeatMinutes)&&t.alert.repeatMinutes>=1&&t.alert.repeatMinutes<=1440&&Number.isFinite(t.alert.hysteresis)&&t.alert.hysteresis>=0&&t.alert.hysteresis<=20;}
export function level(t,r){if(!r||r.distanceMm==null||!Number.isFinite(r.distanceMm)||!validTank(t))return null;return Math.max(0,Math.min(100,100*(t.emptyMm-r.distanceMm)/(t.emptyMm-t.fullMm)));}
export function fresh(r,now=Date.now(),minutes=35){return !!r&&Number.isFinite(r.observedAt)&&r.observedAt<=now+5000&&now-r.observedAt<=minutes*MINUTE;}
export function sameBurst(a,b){return !!a&&!!b&&a.packetId===b.packetId&&a.fingerprint===b.fingerprint&&Math.abs(a.observedAt-b.observedAt)<10000;}
// A cooldown belongs to the tank, not to the current threshold excursion.
export function resetAlertState(previous={}){
 return {count:0,active:false,lastSent:Number.isFinite(previous?.lastSent)?previous.lastSent:null,pendingInitial:false};
}
export function alertCooldownRemaining(t,state,now=Date.now()){
 const last=state?.lastSent;
 return Number.isFinite(last)?Math.max(0,t.alert.repeatMinutes*MINUTE-(now-last)):0;
}
export function evaluate(t,r,state={},now=Date.now(),isNew=true){
 const a=t.alert,p=level(t,r);
 let s={...resetAlertState(),...state};
 if(!a.enabled)return {state:resetAlertState(s),event:null};
 if(p===null||!fresh(r,now,freshnessMinutes(t.radarMinutes)))return {state:{...s,count:0},event:null};
 const hit=a.direction==='over'?p>=a.threshold:p<=a.threshold;
 const clear=a.direction==='over'?(!hit&&p<=Math.max(0,a.threshold-a.hysteresis)):(!hit&&p>=Math.min(100,a.threshold+a.hysteresis));
 if(s.active&&clear)return {state:resetAlertState(s),event:null};
 if(!s.active&&isNew)s.count=hit?s.count+1:0;
 if(!s.active&&s.count>=a.confirm){s.active=true;s.pendingInitial=true;}
 if(s.active&&alertCooldownRemaining(t,s,now)===0){
  const event=s.pendingInitial?'initial':'repeat';
  s.lastSent=now;s.pendingInitial=false;return {state:s,event,percent:p};
 }
 return {state:s,event:null};
}
export function alertText(t,p){return t.name+': '+p.toFixed(1)+'% ('+t.alert.direction+' '+t.alert.threshold+'%)';}

