import {configBytes,hex} from './protocol.js';
export const fields=['start','end','step','profile','sort','method','quality','sensitivity','amp','strength','frames','shape','leak'];
export const defaults={start:30,end:3100,step:1,profile:1,sort:1,method:3,quality:35,sensitivity:1,amp:100,strength:0,frames:50,shape:1,leak:0};
export function decodeDetector(s){const a=configBytes(s),d=new DataView(a.buffer);return {start:d.getUint16(0,true),end:d.getUint16(2,true),step:d.getUint16(4,true),profile:a[6],sort:a[7],method:a[8],shape:a[9],leak:a[10],quality:d.getInt16(12,true)/100,sensitivity:d.getUint16(14,true)/1000,amp:d.getUint16(16,true),strength:d.getInt16(18,true)/100,frames:d.getUint16(20,true)};}
export function encodeDetector(c){if(!fields.every(k=>Number.isFinite(c[k]))||!['start','end','step','profile','sort','method','amp','frames','shape','leak'].every(k=>Number.isInteger(c[k]))||c.start<0||c.start>3050||c.end>3100||c.end<c.start+50||![0,1,2,3,4,6,8,12,24].includes(c.step)||c.profile<1||c.profile>5||c.sort<0||c.sort>1||c.method<0||c.method>3||c.shape<0||c.shape>1||c.leak<0||c.leak>1||c.quality< -10||c.quality>35||c.sensitivity<0||c.sensitivity>1||c.amp<1||c.amp>65535||c.strength< -100||c.strength>100||c.frames<1||c.frames>100)throw Error('Invalid detector settings (minimum 50 mm span)');const a=new Uint8Array(24),d=new DataView(a.buffer);d.setUint16(0,c.start,true);d.setUint16(2,c.end,true);d.setUint16(4,c.step,true);a.set([c.profile,c.sort,c.method,c.shape,c.leak],6);d.setInt16(12,Math.round(c.quality*100),true);d.setUint16(14,Math.round(c.sensitivity*1000),true);d.setUint16(16,c.amp,true);d.setInt16(18,Math.round(c.strength*100),true);d.setUint16(20,c.frames,true);const s=hex(a);configBytes(s);return s;}

// Empty distance includes the sensor-to-liquid headspace. Leave two inches of
// detection margin; never silently truncate the configured tank to firmware limits.
export function tankRangeConfig(activeConfig,emptyMm){
 const c=decodeDetector(activeConfig);
 if(!Number.isFinite(emptyMm)||emptyMm<=0)throw Error('Enter a valid Empty Distance.');
 const end=Math.max(100,c.start+50,Math.ceil(emptyMm+50.8));
 if(end>3100)throw Error('Tank depth plus radar margin exceeds the sensor’s supported 3100 mm range.');
 if(emptyMm<=c.start)throw Error('Empty Distance is inside the detector’s near-limit. Check Detector Settings.');
 if(end!==c.end&&(c.method===2||c.leak))throw Error('Custom detector calibration requires manual range adjustment in Sensor Diagnostics.');
 return encodeDetector({...c,end});
}
