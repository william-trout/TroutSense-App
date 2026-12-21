export const DEFAULT_POWER=Object.freeze({radarMinutes:15,windowSeconds:5,quietSeconds:30});
export function validPower(p){return !!p&&[5,15,30].includes(p.radarMinutes)&&[5,10].includes(p.windowSeconds)&&[30,60].includes(p.quietSeconds);}
export function encodePower(p){if(!validPower(p))throw Error('Invalid power settings.');return new DataView(Uint8Array.of(1,p.radarMinutes,p.windowSeconds,p.quietSeconds).buffer);}
export function decodePower(v){const d=v instanceof DataView?v:new DataView(v.buffer??v,v.byteOffset??0,v.byteLength);if(d.byteLength!==4||d.getUint8(0)!==1)throw Error('Unsupported power settings format.');const p={radarMinutes:d.getUint8(1),windowSeconds:d.getUint8(2),quietSeconds:d.getUint8(3)};if(!validPower(p))throw Error('Sensor returned invalid power settings.');return p;}
export function samePower(a,b){return validPower(a)&&validPower(b)&&a.radarMinutes===b.radarMinutes&&a.windowSeconds===b.windowSeconds&&a.quietSeconds===b.quietSeconds;}
export function powerTransport(read,write,ch){return {
 async readPower(){try{return decodePower(await read(ch));}catch(e){if(e.name==='NotFoundError'||/characteristic.*(not found|does not exist|unavailable|not available|missing|not supported)|not found.*characteristic/i.test(e.message??''))return null;throw e;}},
 async writePower(p){await write(ch,encodePower(p));const actual=decodePower(await read(ch));if(!samePower(p,actual))throw Error('Sensor did not confirm the requested power settings.');return actual;}
};}
