// Shared TroutSense identity: the My Tanks blue 75%-full tank and Bluetooth badge.
import { deflateSync } from 'node:zlib';
import { writeFileSync, rmSync } from 'node:fs';
const teal='#124c52', blue='#3182ce', light='#e7eef0', white='#ffffff';
const rgb=h=>[...h.slice(1).matchAll(/../g)].map(m=>parseInt(m[0],16)).concat(255);
const colors=[teal,blue,light,white,'#28547b'].map(rgb), clear=[0,0,0,0];
const rounded=(x,y,l,t,w,h,r)=>{const dx=Math.max(l+r-x,0,x-(l+w-r)),dy=Math.max(t+r-y,0,y-(t+h-r));return dx*dx+dy*dy<=r*r;};
const segment=(x,y,a,b,c,d,r)=>{const t=Math.max(0,Math.min(1,((x-a)*(c-a)+(y-b)*(d-b))/((c-a)**2+(d-b)**2)));return (x-a-t*(c-a))**2+(y-b-t*(d-b))**2<=r*r;};
const bt=[[97,84,97,108],[97,108,105,101],[105,101,89,88],[97,84,105,91],[105,91,89,104]];
function sample(x,y,mode){
 if(mode==='adaptive'){x=(x-64)/.72+64;y=(y-64)/.72+64;}
 let c=mode==='adaptive'?clear:rounded(x,y,0,0,128,128,26)?colors[0]:clear;
 if(rounded(x,y,16.5,27.5,95,72,10.5))c=colors[3];
 if(rounded(x,y,19.5,30.5,89,66,7.5))c=colors[2];
 if(rounded(x,y,21,47,86,48,4))c=colors[1];
 if([46,64,81].some(h=>segment(x,y,20,h,30,h,1.25)))c=colors[4];
 const radius=Math.hypot(x-97,y-96);
 if(radius<=19.25)c=radius<=16.75?colors[0]:colors[3];
 if(bt.some(s=>segment(x,y,...s,1.25)))c=colors[3];
 return c;
}
function chunk(type,data){const b=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const v of b){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}const n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(data.length);c.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([n,b,c]);}
export function iconPng(n,mode='normal'){
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(n,0);ihdr.writeUInt32BE(n,4);ihdr[8]=8;ihdr[9]=6;
 const raw=Buffer.alloc(n*(1+4*n)),k=n<128?4:2,total=k*k;
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  let r=0,g=0,b=0,a=0;for(let j=0;j<k;j++)for(let i=0;i<k;i++){const c=sample((x+(i+.5)/k)*128/n,(y+(j+.5)/k)*128/n,mode);r+=c[0]*c[3];g+=c[1]*c[3];b+=c[2]*c[3];a+=c[3];}
  raw.set([a?Math.round(r/a):0,a?Math.round(g/a):0,a?Math.round(b/a):0,Math.round(a/total)],y*(1+4*n)+1+4*x);
 }
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
export const iconSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="26" fill="#124c52"/><rect x="18" y="29" width="92" height="69" rx="9" fill="#e7eef0"/><rect x="21" y="47" width="86" height="48" rx="4" fill="#3182ce"/><rect x="18" y="29" width="92" height="69" rx="9" fill="none" stroke="#fff" stroke-width="3"/><path d="M20 46H30 M20 64H30 M20 81H30" stroke="#28547b" stroke-width="2.5"/><circle cx="97" cy="96" r="18" fill="#124c52" stroke="#fff" stroke-width="2.5"/><path d="M97 84V108L105 101L89 88M97 84L105 91L89 104" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export function installAndroidIcons(res){
 for(const [density,n] of Object.entries({mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192})){
  const dir=res+'/mipmap-'+density+'/';
  writeFileSync(dir+'ic_launcher.png',iconPng(n));
  // Use the same rounded-square art in either legacy launcher resource.
  writeFileSync(dir+'ic_launcher_round.png',iconPng(n));
  writeFileSync(dir+'ic_launcher_foreground.png',iconPng(n*108/48,'adaptive'));
 }
 // The Capacitor template's v26 adaptive XML would override the fixed
 // rounded-square PNGs on modern Android. Use the bitmap launcher artwork
 // instead; the device's launcher may still choose to apply its own mask.
 for(const name of ['ic_launcher','ic_launcher_round'])rmSync(res+'/mipmap-anydpi-v26/'+name+'.xml',{force:true});
 writeFileSync(res+'/values/ic_launcher_background.xml','<?xml version="1.0" encoding="utf-8"?><resources><color name="ic_launcher_background">#124c52</color></resources>');
}
