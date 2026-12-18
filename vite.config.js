import { defineConfig } from 'vite';
import { readFileSync,writeFileSync,readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { resolve } from 'node:path';
import { resolveDeployment } from './src/deployment.js';
function chunk(type,data){const t=Buffer.from(type),b=Buffer.concat([t,data]);let crc=0xffffffff;for(const v of b){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}const n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(data.length);c.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([n,b,c]);}
function icon(n){const head=Buffer.alloc(13);head.writeUInt32BE(n,0);head.writeUInt32BE(n,4);head[8]=8;head[9]=2;const raw=Buffer.alloc(n*(1+3*n));for(let y=0;y<n;y++)for(let x=0;x<n;x++){const X=x/n*512,Y=y/n*512;let color=[18,76,82];const inBox=X>=105&&X<=407&&Y>=120&&Y<=415;if(inBox&&(X<123||X>389||Y<138||Y>397))color=[255,255,255];else if(inBox&&Y>295+20*Math.sin((X-105)/40))color=[90,203,209];if(Y>74&&Y<94&&X>220&&X<292)color=[255,255,255];if(Y>150&&Y<205&&Math.abs(Math.hypot(X-256,Y-130)-55)<6)color=[255,255,255];const off=y*(1+3*n)+1+3*x;raw.set(color,off);}return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);}
export default defineConfig(({mode})=>{
 if(!['staging','production','development'].includes(mode))throw Error('Use staging or production Vite mode.');
 const profile=mode==='production'?'production':'staging';
 const appVersion=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version;
 const deployment=resolveDeployment(JSON.parse(readFileSync(new URL('./config/'+profile+'.json',import.meta.url),'utf8')));
 if(deployment.environment!==profile)throw Error('Deployment configuration does not match the requested mode.');
 let root;
 return {base:'./',define:{__TANK_DEPLOYMENT__:JSON.stringify(deployment),__TANK_APP_VERSION__:JSON.stringify(appVersion)},plugins:[{name:'pwa-assets',configResolved(config){root=resolve(config.root,config.build.outDir)+'/';},closeBundle(){for(const n of [192,512])writeFileSync(root+'icon-'+n+'.png',icon(n));const assets=['./','./index.html',...readdirSync(root,{recursive:true}).filter(p=>/\.(js|css|svg|png|webmanifest)$/.test(p)&&p!=='sw.js').map(p=>'./'+p.replaceAll('\\','/'))];const hash=createHash('sha256').update(assets.join('|')).update(readFileSync(root+'index.html')).update(readFileSync(root+'sw.js')).digest('hex').slice(0,12);const sw=readFileSync(root+'sw.js','utf8').replace('__BUILD__',hash).replace('__PRECACHE__',JSON.stringify(assets));writeFileSync(root+'sw.js',sw);}}]};});