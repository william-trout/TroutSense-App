export const DEFAULT_POWER=Object.freeze({radarMinutes:15,windowSeconds:5,quietSeconds:30});
export const RADAR_MINUTES=Object.freeze([1,2,5,10,15,30,45,60]);
export const WINDOW_SECONDS=Object.freeze([2,3,5,10,20]);
export const QUIET_SECONDS=Object.freeze([10,20,30,45,60]);
export const validRadarMinutes=n=>RADAR_MINUTES.includes(n);
export function freshnessMinutes(n){const m=validRadarMinutes(n)?n:15;return m+Math.min(m+5,20);}
export function validPower(p){return !!p&&validRadarMinutes(p.radarMinutes)&&WINDOW_SECONDS.includes(p.windowSeconds)&&QUIET_SECONDS.includes(p.quietSeconds);}
export function legacyPower(p){return validPower(p)&&[5,15,30].includes(p.radarMinutes)&&[5,10].includes(p.windowSeconds)&&[30,60].includes(p.quietSeconds);}

export function encodePower(p){if(!validPower(p))throw Error('Invalid power settings.');return new DataView(Uint8Array.of(1,p.radarMinutes,p.windowSeconds,p.quietSeconds).buffer);}
export function decodePower(v){const d=v instanceof DataView?v:new DataView(v.buffer??v,v.byteOffset??0,v.byteLength);if(d.byteLength!==4||d.getUint8(0)!==1)throw Error('Unsupported power settings format.');const p={radarMinutes:d.getUint8(1),windowSeconds:d.getUint8(2),quietSeconds:d.getUint8(3)};if(!validPower(p))throw Error('Sensor returned invalid power settings.');return p;}
export function samePower(a,b){return validPower(a)&&validPower(b)&&a.radarMinutes===b.radarMinutes&&a.windowSeconds===b.windowSeconds&&a.quietSeconds===b.quietSeconds;}
const unsupported=e=>e.name==='NotFoundError'||/characteristic.*(not found|does not exist|unavailable|not available|missing|not supported)|not found.*characteristic/i.test(e.message??'');
export function powerTransport(read,write,ch,rangeCh){return {
 async readPower(){let p;try{p=decodePower(await read(ch));}catch(e){if(unsupported(e))return null;throw e;}if(rangeCh){let expanded=false;try{const v=await read(rangeCh);const d=v instanceof DataView?v:new DataView(v.buffer??v,v.byteOffset??0,v.byteLength);expanded=d.byteLength===1&&d.getUint8(0)===2;}catch(e){if(!unsupported(e))throw e;}return {...p,expanded};}return p;},
 async writePower(p){await write(ch,encodePower(p));const actual=decodePower(await read(ch));if(!samePower(p,actual))throw Error('Sensor did not confirm the requested power settings.');return actual;}
};}
