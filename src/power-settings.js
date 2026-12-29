export const DEFAULT_POWER=Object.freeze({radarMinutes:15,windowSeconds:5,quietSeconds:30});
// Capability 3 changes the meaning of the legacy timing fields without changing
// the authenticated four-byte record or requiring a cloud schema change.
export const ADVERTISEMENT_SECONDS=Object.freeze([2,3,5,10]);
export const DEFAULT_ADVERTISEMENT_POWER=Object.freeze({radarMinutes:15,windowSeconds:2,quietSeconds:30,advertising:true});
// Capability 4: legacy timing fields remain wire-compatible placeholders.
export const DEFAULT_FIXED_POWER=Object.freeze({...DEFAULT_ADVERTISEMENT_POWER,fixedAdvertising:true});
// Capability 5: two connectable events then four seconds quiet; the wire bytes remain unchanged.
export const DEFAULT_BURST_POWER=Object.freeze({...DEFAULT_FIXED_POWER,fixedBurst:true});
export const RADAR_MINUTES=Object.freeze([1,2,5,10,15,30,45,60]);
export const WINDOW_SECONDS=Object.freeze([2,3,5,10,20]);
export const QUIET_SECONDS=Object.freeze([10,20,30,45,60]);
export const validRadarMinutes=n=>RADAR_MINUTES.includes(n);
export function freshnessMinutes(n){const m=validRadarMinutes(n)?n:15;return m+Math.min(m+5,20);}
export function validPower(p){return !!p&&validRadarMinutes(p.radarMinutes)&&(p.advertising?ADVERTISEMENT_SECONDS:WINDOW_SECONDS).includes(p.windowSeconds)&&QUIET_SECONDS.includes(p.quietSeconds)&&(!p.fixedAdvertising||(p.advertising&&p.windowSeconds===2&&p.quietSeconds===30));}
export function legacyPower(p){return validPower(p)&&!p.advertising&&[5,15,30].includes(p.radarMinutes)&&[5,10].includes(p.windowSeconds)&&[30,60].includes(p.quietSeconds);}

export function encodePower(p){if(!validPower(p))throw Error('Invalid power settings.');return new DataView(Uint8Array.of(1,p.radarMinutes,p.windowSeconds,p.quietSeconds).buffer);}
export function decodePower(v){const d=v instanceof DataView?v:new DataView(v.buffer??v,v.byteOffset??0,v.byteLength);if(d.byteLength!==4||d.getUint8(0)!==1)throw Error('Unsupported power settings format.');const p={radarMinutes:d.getUint8(1),windowSeconds:d.getUint8(2),quietSeconds:d.getUint8(3)};if(!validPower(p))throw Error('Sensor returned invalid power settings.');return p;}
export function samePower(a,b){return validPower(a)&&validPower(b)&&!!a.fixedBurst===!!b.fixedBurst&&!!a.fixedAdvertising===!!b.fixedAdvertising&&!!a.advertising===!!b.advertising&&a.radarMinutes===b.radarMinutes&&a.windowSeconds===b.windowSeconds&&(a.advertising||a.quietSeconds===b.quietSeconds);}
export function expectedConnectionSeconds(p){return p.fixedBurst?4:p.fixedAdvertising?0.5:p.advertising?p.windowSeconds:p.windowSeconds+p.quietSeconds;}
export function withRadarInterval(saved,radarMinutes){if(!validRadarMinutes(radarMinutes))throw Error('Choose a supported radar reading interval.');return {...(validPower(saved)?saved:DEFAULT_POWER),radarMinutes};}
export function powerForSensor(p,current){
 if(!validPower(p))throw Error('Invalid power settings.');
 if(current?.fixedAdvertising)return {...(current.fixedBurst?DEFAULT_BURST_POWER:DEFAULT_FIXED_POWER),radarMinutes:p.radarMinutes};
 if(current?.advertising)return {...DEFAULT_ADVERTISEMENT_POWER,radarMinutes:p.radarMinutes,windowSeconds:p.advertising?p.windowSeconds:DEFAULT_ADVERTISEMENT_POWER.windowSeconds};
 if(p.advertising)return {...DEFAULT_POWER,radarMinutes:p.radarMinutes};
 return {radarMinutes:p.radarMinutes,windowSeconds:p.windowSeconds,quietSeconds:p.quietSeconds};
}
const unsupported=e=>e.name==='NotFoundError'||/characteristic.*(not found|does not exist|unavailable|not available|missing|not supported)|not found.*characteristic/i.test(e.message??'');
export function powerTransport(read,write,ch,rangeCh){
 async function capability(){
  if(!rangeCh)return null;
  try{const v=await read(rangeCh);const d=v instanceof DataView?v:new DataView(v.buffer??v,v.byteOffset??0,v.byteLength);return d.byteLength===1?d.getUint8(0):0;}
  catch(e){if(!unsupported(e))throw e;return 0;}
 }
 function withCapability(p,range){return range===null?p:{...p,expanded:range>=2&&range<=5,...(range>=3&&range<=5?{advertising:true}:{}),...(range===4||range===5?{fixedAdvertising:true}:{}),...(range===5?{fixedBurst:true}:{})};}
 return {
  async readPower(){let p;try{p=decodePower(await read(ch));}catch(e){if(unsupported(e))return null;throw e;}return withCapability(p,await capability());},
  async writePower(p,current=null){
   // Use the capability learned in this same session when restoring, or query
   // it before changing settings; never mistake an old 5-second window for a
   // new 5-second interval on a newly updated sensor.
   const range=current?(current.fixedBurst?5:current.fixedAdvertising?4:current.advertising?3:current.expanded?2:0):await capability();
   const desired=range===null?p:powerForSensor(p,{advertising:range>=3&&range<=5,fixedAdvertising:range===4||range===5,fixedBurst:range===5});
   if(range===0&&!legacyPower(desired))throw Error('Update sensor firmware for these settings.');
   await write(ch,encodePower(desired));
   const actual=withCapability(decodePower(await read(ch)),range);
   if(!samePower(desired,actual))throw Error('Sensor did not confirm the requested power settings.');
   return actual;
  }
 };
}
