export const BTHOME='0000fcd2-0000-1000-8000-00805f9b34fb';
const uuid=s=>'c9c9b3ec-1cee-4f9e-b62c-9d8f6a1b6f'+s;
export const GATT={geometry:uuid('00'),diameter:uuid('01'),floor:uuid('02'),diagnostics:uuid('10'),snapshot:uuid('11'),config:uuid('12'),curve:uuid('13'),measure:uuid('14'),power:uuid('15'),powerRange:uuid('16'),telemetry:uuid('17'),series:uuid('18')};
export function view(x){if(x instanceof DataView)return x;if(x instanceof ArrayBuffer)return new DataView(x);if(ArrayBuffer.isView(x))return new DataView(x.buffer,x.byteOffset,x.byteLength);throw Error('Invalid bytes');}
export function decodeBTHome(input){
 const d=view(input);let i=0;
 if(d.byteLength>=3 && d.getUint16(0,true)===0xfcd2)i=2;
 if(i>=d.byteLength||d.getUint8(i++)!==0x40)throw Error('Unsupported BTHome version, trigger or encryption');
 const fields={0:[1,'packetId',1],1:[1,'batteryPct',1],2:[2,'temperatureC',.01,true],12:[2,'voltageV',.001],64:[2,'distanceMm',1],85:[4,'firmwareLiters',.001]};
 const result={distanceMm:null,firmwareLiters:null};
 const seen=new Set();
 while(i<d.byteLength){const id=d.getUint8(i++),f=fields[id];if(!f||seen.has(id)||i+f[0]>d.byteLength)throw Error('Malformed or unsupported XM126 object '+id);seen.add(id);
 const [n,key,scale,signed]=f;result[key]=(n===1?d.getUint8(i):n===2?(signed?d.getInt16(i,true):d.getUint16(i,true)):d.getUint32(i,true))*scale;i+=n;}
 if(![0,1,2,12].every(x=>seen.has(x))||seen.has(64)!==seen.has(85)||result.batteryPct>100)throw Error('Not an XM126 payload');
 return result;
}
export function servicePayload(result){for(const [key,v] of Object.entries(result.serviceData??{})){if(key.toLowerCase()===BTHOME||key.toLowerCase()==='fcd2')return v;}return null;}
export const hex=x=>Array.from(new Uint8Array(view(x).buffer,view(x).byteOffset,view(x).byteLength),v=>v.toString(16).padStart(2,'0')).join('');
export function u32(n){if(!Number.isInteger(n)||n<0||n>0xffffffff)throw Error('Invalid uint32');const d=new DataView(new ArrayBuffer(4));d.setUint32(0,n,true);return d;}
export function decodeSnapshot(x){const d=view(x);if(d.byteLength!==300||d.getUint8(4)!==2)throw Error('Unsupported diagnostic snapshot');const seq=d.getUint32(0,true),n=d.getUint8(5),mm=d.getUint16(6,true);if(!seq||seq!==d.getUint32(296,true)||n>6)throw Error('Snapshot not ready or inconsistent');
 const frames=[];for(let j=0;j<n;j++){const o=8+44*j,count=d.getUint8(o),selected=d.getUint8(o+1);if(count>10||(selected!==255&&selected>=count))throw Error('Bad diagnostic frame');const peaks=[];for(let k=0;k<count;k++){const a=d.getUint16(o+4+4*k,true),b=d.getInt16(o+6+4*k,true);peaks.push({mm:a===65535?null:a/10,db:b===-32768?null:b/100,selected:k===selected});}frames.push({flags:d.getUint8(o+2),peaks});}
 return {seq,filteredMm:mm===65535?null:mm,frames,config:hex(new DataView(d.buffer,d.byteOffset+272,24))};
}
// Sequence ties telemetry to the same radar burst, never a different snapshot.
export function decodeReadNowTelemetry(x,seq){
 const d=view(x);
 if(d.byteLength!==10||d.getUint32(0,true)!==seq||d.getUint8(4)!==3)throw Error('Fresh sensor telemetry unavailable');
 const batteryPct=d.getUint8(5),voltageV=d.getUint16(6,true)/1000,temperatureC=d.getInt16(8,true)/100;
 if(batteryPct>100||voltageV<=0||voltageV>6||temperatureC< -40||temperatureC>125)throw Error('Invalid sensor telemetry');
 return {batteryPct,voltageV,temperatureC,telemetryFresh:true};
}
export function decodeCurvePage(x){const d=view(x),format=d.byteLength>=12?d.getUint8(11):0;if(d.byteLength<12||![1,2].includes(format))throw Error('Unsupported curve');const seq=d.getUint32(0,true),total=d.getUint16(4,true),first=d.getUint16(6,true),n=d.getUint16(8,true),rawFlags=d.getUint8(10),frame=rawFlags>>4;if(!seq||total>2048||n>80||first+n>total||d.byteLength!==12+6*n||format===2&&frame>=6)throw Error('Invalid curve page');return {seq,total,first,flags:format===2?rawFlags&15:rawFlags,...(format===2?{format,frame}:{}),points:Array.from({length:n},(_,i)=>{const o=12+6*i;return {mm:d.getInt16(o,true),magnitude:d.getUint16(o+2,true),subsweep:d.getUint8(o+4),profile:d.getUint8(o+5)};})};}
export function configBytes(s){if(!/^[0-9a-f]{48}$/i.test(s))throw Error('Enter exactly 24 hexadecimal bytes');const bytes=Uint8Array.from(s.match(/../g),v=>parseInt(v,16));const d=view(bytes),start=d.getUint16(0,true),end=d.getUint16(2,true),step=d.getUint16(4,true),quality=d.getInt16(12,true),strength=d.getInt16(18,true),frames=d.getUint16(20,true);if(end>3100||end<start+50||(step!==0&&(step>24||24%step))||bytes[6]<1||bytes[6]>5||bytes[7]>1||bytes[8]>3||bytes[9]>1||bytes[10]>1||bytes[11]!==0||quality< -1000||quality>3500||d.getUint16(14,true)>1000||!d.getUint16(16,true)||strength< -10000||strength>10000||frames<1||frames>100||d.getUint16(22,true)!==0)throw Error('Settings outside firmware bounds');return bytes;}

export function decodeSeriesStatus(x){const d=view(x);if(d.byteLength!==12||d.getUint8(0)!==1||d.getUint8(1)>3||d.getUint8(3)!==20||d.getUint8(2)>20)throw Error('Update the sensor to 0.1.29 or later for twenty-batch Read Now.');return {state:d.getUint8(1),completed:d.getUint8(2),total:d.getUint8(3),seq:d.getUint32(4,true),ageMs:d.getUint32(8,true)};}
