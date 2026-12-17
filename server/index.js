import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {timingSafeEqual} from 'node:crypto';
import nodemailer from 'nodemailer';
import {validTank,evaluate,sameBurst,alertText,resetAlertState} from '../src/model.js';
const {APP_TOKEN,GATEWAY_TOKEN,SMTP_URL,SMTP_FROM,ALLOWED_ORIGIN,PORT='8787',DB_DIR='./data'}=process.env;
if(!APP_TOKEN||!GATEWAY_TOKEN||APP_TOKEN.length<32||GATEWAY_TOKEN.length<32||APP_TOKEN===GATEWAY_TOKEN)throw Error('Set distinct APP_TOKEN and GATEWAY_TOKEN (32+ random chars)');
mkdirSync(DB_DIR,{recursive:true});const db=new DatabaseSync(DB_DIR+'/tank.sqlite');db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS outbox(id INTEGER PRIMARY KEY, body TEXT NOT NULL, email TEXT NOT NULL, created INTEGER NOT NULL, sent INTEGER);');
const get=(key,fallback)=>{const r=db.prepare('SELECT value FROM kv WHERE key=?').get(key);return r?JSON.parse(r.value):fallback;};
const put=(key,value)=>db.prepare('INSERT INTO kv VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(value));
const auth=(req,secret)=>{const a=Buffer.from(req.headers.authorization??''),b=Buffer.from('Bearer '+secret);return a.length===b.length&&timingSafeEqual(a,b);};
const send=(res,n,data)=>{res.writeHead(n,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function body(req){let b='';for await(const chunk of req){b+=chunk;if(Buffer.byteLength(b)>100000)throw Error('Body too large');}return JSON.parse(b);}
function apply(t,r,isNew,now){const states=get('states',{}),x=evaluate(t,r,states[t.id],now,isNew);states[t.id]=x.state;put('states',states);const email=get('email','');if(x.event&&email)db.prepare('INSERT INTO outbox(body,email,created) VALUES(?,?,?)').run(alertText(t,x.percent),email,now);}
function tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}
function validReading(r){return r&&Number.isInteger(r.packetId)&&r.packetId>=0&&r.packetId<=255&&typeof r.fingerprint==='string'&&/^[0-9a-f]{2,64}$/i.test(r.fingerprint)&&(r.distanceMm===null||Number.isInteger(r.distanceMm)&&r.distanceMm>=0&&r.distanceMm<=65535)&&Number.isFinite(r.observedAt)&&r.observedAt<=Date.now()+5000&&r.observedAt>=Date.now()-86400000;}
const mail=SMTP_URL&&SMTP_FROM?nodemailer.createTransport(SMTP_URL):null;let draining=false;
async function drain(){if(!mail||draining)return;draining=true;try{for(const x of db.prepare('SELECT * FROM outbox WHERE sent IS NULL ORDER BY id LIMIT 20').all()){try{await mail.sendMail({from:SMTP_FROM,to:x.email,subject:'Tank Monitor alert',text:x.body,messageId:'<tank-alert-'+x.id+'@tank-monitor.invalid>'});db.prepare('UPDATE outbox SET sent=? WHERE id=?').run(Date.now(),x.id);}catch(e){console.error('SMTP delivery failed:',e.message);break;}}}finally{draining=false;}}
http.createServer(async(req,res)=>{try{
 const origin=req.headers.origin;if(origin&&[ALLOWED_ORIGIN,'capacitor://localhost','https://localhost','http://localhost'].includes(origin)){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Authorization,Content-Type');res.setHeader('Access-Control-Allow-Methods','GET,PUT,POST,OPTIONS');}else if(origin)return send(res,403,{error:'Origin not allowed'});
 if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/api/readings'&&req.method==='POST'){const gateway=auth(req,GATEWAY_TOKEN);if(!gateway&&!auth(req,APP_TOKEN))return send(res,401,{error:'Unauthorized'});const {tankId,reading:r}=await body(req);const t=get('tanks',[]).find(x=>x.id===tankId);if(!t||!validReading(r))return send(res,400,{error:'Unknown tank or invalid reading'});const accepted=tx(()=>{const all=get('readings',{}),old=all[tankId];if(old&&(r.observedAt<=old.observedAt||sameBurst(old,r)))return false;const safe={packetId:r.packetId,fingerprint:r.fingerprint,observedAt:r.observedAt,distanceMm:r.distanceMm,voltageV:Number.isFinite(r.voltageV)?r.voltageV:null,batteryPct:Number.isFinite(r.batteryPct)?r.batteryPct:null,rssi:Number.isFinite(r.rssi)?r.rssi:null,source:gateway?'Gateway':'Phone'};all[tankId]=safe;put('readings',all);apply(t,safe,true,Date.now());return true;});void drain();return send(res,200,{accepted});}
 if(!auth(req,APP_TOKEN))return send(res,401,{error:'Unauthorized'});
 if(path==='/api/tanks'&&req.method==='GET')return send(res,200,{tanks:get('tanks',[]),readings:get('readings',{}),alertStates:get('states',{}),emailConfigured:!!mail});
 if(path==='/api/tanks'&&req.method==='PUT'){const {tanks,email}=await body(req);if(!Array.isArray(tanks)||tanks.length>50||!tanks.every(validTank)||new Set(tanks.map(t=>t.id)).size!==tanks.length||typeof email!=='string'||email.length>254||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))return send(res,400,{error:'Invalid configuration'});tx(()=>{const old=get('tanks',[]),states=get('states',{}),readings=get('readings',{});for(const id of Object.keys(states)){const t=tanks.find(x=>x.id===id),prior=old.find(x=>x.id===id);if(!t)delete states[id];else if(!prior||t.fullMm!==prior.fullMm||t.emptyMm!==prior.emptyMm||Object.keys(t.alert).some(k=>t.alert[k]!==prior.alert?.[k]))states[id]=resetAlertState(states[id]);}for(const id of Object.keys(readings))if(!tanks.some(t=>t.id===id))delete readings[id];put('tanks',tanks);put('email',email);put('states',states);put('readings',readings);});return send(res,200,{ok:true,emailConfigured:!!mail});}
 return send(res,404,{error:'Not found'});
 }catch(e){console.error(e.message);return send(res,400,{error:'Invalid request'});}}).listen(Number(PORT),'127.0.0.1',()=>console.log('Pilot API on localhost:'+PORT));
setInterval(()=>{try{tx(()=>{const all=get('readings',{});for(const t of get('tanks',[]))apply(t,all[t.id],false,Date.now());});void drain();}catch(e){console.error(e.message);}},60000);void drain();

