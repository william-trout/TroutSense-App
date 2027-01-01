import {decodeDetector} from './detector.js';

const mmToIn=mm=>Number.isFinite(mm)?mm/25.4:null;
const clone=value=>JSON.parse(JSON.stringify(value));
const decodedSettings=value=>{try{return decodeDetector(value);}catch{return null;}};
const percent=(empty,full,mm)=>Number.isFinite(mm)&&Number.isFinite(empty)&&Number.isFinite(full)&&empty>full?Math.max(0,Math.min(100,100*(empty-mm)/(empty-full))):null;

// Store only the received snapshot. A curve from the next radar sequence must
// never be attached to the reading under investigation.
export function readNowDiagnostic(tank,sensorId,batch,{transport='bluetooth',simulated=false,previous=null,sensorFirmwareVersion=null,relayFirmwareVersion=null,appVersion=null,readNowId=null,batchIndex=null,batchTotal=20}={}){
 if(!batch||!Array.isArray(batch.frames)||!Number.isFinite(batch.seq)||!Number.isFinite(batch.ts))throw Error('No diagnostic snapshot received.');
 const b=clone(batch);
 if(b.curve&&(b.curve.seq!==b.seq||b.curve.matchesSnapshot!==true)){
  b.curveError='Radar amplitude was from a different sequence; excluded.';
  delete b.curve;
 }
 if(Array.isArray(b.curves)){
  const seen=new Set();
  b.curves=b.curves.filter(c=>{
   if(c.seq!==b.seq||c.matchesSnapshot!==true||c.format!==2||!Number.isInteger(c.frame)||c.frame<0||c.frame>=b.frames.length||seen.has(c.frame)||!Array.isArray(c.points))return false;
   seen.add(c.frame);return true;
  });
  // Avoid duplicating a full frame's amplitude in the JSON upload.
  if(b.curves.some(c=>c.frame===b.frames.length-1))delete b.curve;
  if(b.curves.length<b.frames.length&&!b.curveError)b.curveError='Some frame curves were unavailable.';
 }
 if(!b.curve&&!b.curves?.length&&!b.curveError)b.curveError='Matching radar amplitude was not returned.';
 const geometry={fullMm:tank.fullMm,emptyMm:tank.emptyMm,fullIn:mmToIn(tank.fullMm),emptyIn:mmToIn(tank.emptyMm)};
 return {format:'xm126-diagnostic-capture',version:1,source:'read-now',captureId:crypto.randomUUID(),...(readNowId?{readNowId,batchIndex,batchTotal}:{}),sensorFirmwareVersion,relayFirmwareVersion,appVersion,tank:tank.name,tankId:tank.id,sensorId,transport,simulated,
  capturedAt:new Date(b.ts).toISOString(),requestedReadings:1,capturedReadings:1,tankGeometry:geometry,
  reportedFillHeightPct:percent(tank.emptyMm,tank.fullMm,b.filteredMm),
  previousReading:previous&&Number.isFinite(previous.observedAt)&&previous.observedAt<b.ts?{observedAt:previous.observedAt,distanceMm:previous.distanceMm??null,fillHeightPct:percent(tank.emptyMm,tank.fullMm,previous.distanceMm)}:null,
  reference:null,batches:[{...b,id:sensorId,name:tank.name,filteredIn:mmToIn(b.filteredMm),
   detectorSettings:decodedSettings(b.config),frames:b.frames.map(f=>({...f,peaks:f.peaks.map(p=>({...p,inches:mmToIn(p.mm)}))}))}]};
}

// The entered value is ground-truth metadata, not a sensor correction.
export function labelReadNowDiagnostic(record,value,notes=''){
 const raw=String(value??'').trim(),fillHeightPct=raw===''?null:Number(raw);
 if(fillHeightPct!==null&&(!Number.isFinite(fillHeightPct)||fillHeightPct<0||fillHeightPct>100))throw Error('Enter an estimated fill height from 0 to 100%.');
 const {fullMm,emptyMm}=record.tankGeometry,span=emptyMm-fullMm;
 const distance=fillHeightPct===null?null:emptyMm-span*fillHeightPct/100;
 return {...record,reference:{estimatedFillHeightPct:fillHeightPct,estimatedSurfaceDistanceMm:distance,estimatedSurfaceDistanceIn:mmToIn(distance),notes:String(notes??'').trim().slice(0,500),labelType:'user-estimate'}};
}

export function diagnosticStorageKey(owner,tankId,mac){return JSON.stringify([owner??null,tankId,String(mac??'').toUpperCase()]);}
export function retainReadNowDiagnostic(records,key,record,max=16){
 const entries=Object.entries(records??{}).filter(([k])=>k!==key);
 return Object.fromEntries([...entries.slice(-(max-1)),[key,record]]);
}

export const READ_NOW_BATCHES=20;
export function asReadNowSeries(record){
 if(!record)return null;if(Array.isArray(record.records))return record;
 return {id:record.readNowId??record.captureId??null,requested:record.batchTotal??1,records:[record]};
}
export function diagnosticCurveCount(record){if(Number.isInteger(record.cloudCurveCount))return record.cloudCurveCount;const b=record.batches[0],curves=b.curves??[];return curves.filter(c=>c.points.length).length+(b.curve?.points?.length&&!curves.some(c=>c.frame===b.frames.length-1)?1:0);}
export function readNowSeriesExport(series){return {format:'xm126-read-now-series',version:1,readNowId:series.id,requestedReadings:series.requested,capturedReadings:series.records.length,records:series.records};}

// A consecutive Read Now burst has one independently estimated liquid level.
// Keep every capture's raw measurement unchanged, including partial series.
export function labelReadNowSeries(series,value,notes=''){
 return {...series,records:series.records.map(record=>labelReadNowDiagnostic(record,value,notes))};
}
export function readNowSeriesReference(series){
 // Also recover the estimate from a previously saved, individually labeled batch.
 return series.records.findLast(record=>record.reference!=null)?.reference??null;
}
