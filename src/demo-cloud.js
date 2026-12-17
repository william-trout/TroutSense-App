import {evaluate,alertText,resetAlertState,sameBurst} from './model.js';
import {DEMO_RELAY_ID} from './demo-hardware.js';
export const DEFAULT_CLOUD_URL='https://tank-monitor.troutfin.com';
export const DEMO_CLAIM_CODE='DEMO-0010';
export const SAMPLE_ACCOUNT='demo-account';
export const SAMPLE_PASSWORD='demo-only';
const blankAlerts=()=>({enableEmail:false,email:'',enablePush:false});
export function cloudUrl(value){
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('Enter an HTTPS cloud URL without credentials, query or fragment.');
 return u.href.replace(/\/$/,'');
}
// Test double only. No network access or persistent credentials. Production must
// use server authentication and issue a distinct revocable relay credential.
export class DemoCloud{
 accounts=new Map(); owners=new Map(); active=null; events=[];
 async authenticate(url,name,password,create){
  url=cloudUrl(url);name=name.trim();
  if(!name||!password||password.length<8)throw Error('Enter an account name and a demo password of at least 8 characters.');
  const key=JSON.stringify([url,name.toLowerCase()]);
  // In-memory equality check for MOCK credentials only; not a production password KDF.
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(password)))).join(',');
  const old=this.accounts.get(key);
  if(create&&old)throw Error('Demo account already exists. Sign in instead.');
  if(!create&&(!old||old.digest!==digest))throw Error('Invalid demo account or password.');
  if(!old)this.accounts.set(key,{url,name,digest,alerts:blankAlerts(),readings:{},states:{},rules:{}});
  this.active=key;return this.account;
 }
 get account(){return this.accounts.get(this.active)??null;}
 get signedIn(){return !!this.account;}
 signOut(){this.active=null;}
 async sample(){
  if(this.signedIn)return;
  const key=JSON.stringify([DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT]);
  if(this.accounts.has(key)){this.active=key;return;}
  await this.authenticate(DEFAULT_CLOUD_URL,SAMPLE_ACCOUNT,SAMPLE_PASSWORD,true);
 }
 validateClaim(id,code){
  if(id!==DEMO_RELAY_ID)throw Error('Relay not in the factory registry.');
  if(this.registered(id))throw Error('This relay has already been registered. Sign in as the owner.');
  if(String(code??'').trim().toUpperCase()!==DEMO_CLAIM_CODE)throw Error('Invalid ownership code.');
 }
 claim(id,code){
  if(!this.signedIn)throw Error('Sign in to a cloud account first.');
  const owner=this.owners.get(id);
  if(owner===this.active)return;
  if(owner)throw Error('This relay is already registered to another demo account.');
  this.validateClaim(id,code);
  this.owners.set(id,this.active);
 }
 owned(id){return this.signedIn&&this.owners.get(id)===this.active;}
 registered(id){return this.owners.has(id);}
 covered(relays){return relays.some(r=>this.owned(r.id)&&r.provisioned&&r.tankIds.length);}
 saveAlerts(settings,relays){
  if(!this.covered(relays))throw Error('Register a relay with assigned tanks first.');
  const email=settings.enableEmail?settings.email.trim():'';
  if(settings.enableEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter a valid alert email.');
  this.account.alerts={enableEmail:!!settings.enableEmail,email,enablePush:!!settings.enablePush};
 }
 // Relay authentication and ingest are independent of the phone's sign-in.
 upload(relayId,t,r,now){
  const a=this.accounts.get(this.owners.get(relayId));if(!a)return false;
  const old=a.readings[t.id];if(old&&(r.observedAt<=old.observedAt||sameBurst(old,r)))return false;
  a.readings[t.id]=r;
  const rule=JSON.stringify([t.fullMm,t.emptyMm,t.alert]);
  if(a.rules[t.id]!==rule){a.rules[t.id]=rule;a.states[t.id]=resetAlertState(a.states[t.id]);}
  const x=evaluate(t,r,a.states[t.id],now,true);a.states[t.id]=x.state;
  if(x.event&&(a.alerts.enableEmail||a.alerts.enablePush)){
   this.events.unshift({account:this.owners.get(relayId),time:now,text:alertText(t,x.percent),email:a.alerts.enableEmail,push:a.alerts.enablePush});
   this.events=this.events.slice(0,30);
  }
  return true;
 }
 visibleEvents(){return this.events.filter(e=>e.account===this.active);}
}
