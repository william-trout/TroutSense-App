import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {iconPng,installAndroidIcons} from '../scripts/app-icon.mjs';
test('launcher artwork is a rounded square, not a circle',()=>{
 const png=iconPng(128),chunks=[];
 for(let offset=8;offset<png.length;){const size=png.readUInt32BE(offset);if(png.toString('ascii',offset+4,offset+8)==='IDAT')chunks.push(png.subarray(offset+8,offset+8+size));offset+=12+size;}
 const px=inflateSync(Buffer.concat(chunks)),alpha=(x,y)=>px[y*(128*4+1)+1+x*4+3];
 assert.equal(alpha(0,0),0,'outer corner is transparent');
 assert.equal(alpha(12,12),255,'rounded square extends beyond an inscribed circle');
 assert.equal(alpha(64,0),255,'background reaches the edge');
});
test('all Android launchers receive the same artwork and no adaptive XML override',()=>{
 const res=mkdtempSync(join(tmpdir(),'tank-launcher-icon-'));
 try{
  for(const d of ['mdpi','hdpi','xhdpi','xxhdpi','xxxhdpi'])mkdirSync(join(res,'mipmap-'+d));
  mkdirSync(join(res,'values'));mkdirSync(join(res,'mipmap-anydpi-v26'));
  for(const name of ['ic_launcher','ic_launcher_round'])writeFileSync(join(res,'mipmap-anydpi-v26',name+'.xml'),'<adaptive-icon/>');
  installAndroidIcons(res);
  for(const d of ['mdpi','hdpi','xhdpi','xxhdpi','xxxhdpi']){
   const path=join(res,'mipmap-'+d);
   assert.deepEqual(readFileSync(join(path,'ic_launcher.png')),readFileSync(join(path,'ic_launcher_round.png')));
  }
  for(const name of ['ic_launcher','ic_launcher_round'])assert.equal(existsSync(join(res,'mipmap-anydpi-v26',name+'.xml')),false);
 }finally{rmSync(res,{recursive:true,force:true});}
});
