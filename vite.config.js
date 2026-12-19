import { defineConfig } from 'vite';
import { readFileSync,writeFileSync,readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { iconPng,iconSvg } from './scripts/app-icon.mjs';
import { resolve } from 'node:path';
import { resolveDeployment } from './src/deployment.js';
export default defineConfig(({mode})=>{
 if(!['staging','production','development'].includes(mode))throw Error('Use staging or production Vite mode.');
 const profile=mode==='production'?'production':'staging';
 const appVersion=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version;
 const deployment=resolveDeployment(JSON.parse(readFileSync(new URL('./config/'+profile+'.json',import.meta.url),'utf8')));
 if(deployment.environment!==profile)throw Error('Deployment configuration does not match the requested mode.');
 let root;
 return {base:'./',define:{__TANK_DEPLOYMENT__:JSON.stringify(deployment),__TANK_APP_VERSION__:JSON.stringify(appVersion)},plugins:[{name:'app-version',transformIndexHtml(html){if(!html.includes('__TANK_APP_VERSION_HTML__'))throw Error('Missing app version marker in HTML');return html.replace('__TANK_APP_VERSION_HTML__',appVersion);}},{name:'pwa-assets',configResolved(config){root=resolve(config.root,config.build.outDir)+'/';},closeBundle(){for(const n of [192,512])writeFileSync(root+'icon-'+n+'.png',iconPng(n));writeFileSync(root+'icon.svg',iconSvg);const assets=['./','./index.html',...readdirSync(root,{recursive:true}).filter(p=>/\.(js|css|svg|png|webmanifest)$/.test(p)&&p!=='sw.js').map(p=>'./'+p.replaceAll('\\','/'))];const hash=createHash('sha256').update(assets.join('|')).update(readFileSync(root+'index.html')).update(readFileSync(root+'sw.js')).digest('hex').slice(0,12);const sw=readFileSync(root+'sw.js','utf8').replace('__BUILD__',hash).replace('__PRECACHE__',JSON.stringify(assets));writeFileSync(root+'sw.js',sw);}}]};});
