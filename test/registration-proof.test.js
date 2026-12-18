import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRegistrationProofStore} from '../src/registration-proof.js';
import {readFileSync} from 'node:fs';

const url='https://cloud.example';
const response={proof:'a'.repeat(64),simulated:false,expiresIn:900,password:'do-not-store',ownershipCode:'do-not-store'};
const makeStorage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),m};};
test('pending email proof can survive reloading the original tab, scoped to user, email and Cloud URL',()=>{
 const s=makeStorage();let now=1;
 let store=createRegistrationProofStore(s,url,()=>now);
 assert.equal(store.match('NewUser','user@example.com'),null);
 store.save(response,'NewUser','User@example.com');
 assert.doesNotMatch([...s.m.values()][0],/password|ownershipCode|do-not-store/);
 store=createRegistrationProofStore(s,url,()=>now);
 assert.equal(store.match('newuser','user@example.com').proof,response.proof);
 assert.equal(store.match('otheruser','user@example.com'),null);
 assert.equal(store.match('newuser','other@example.com'),null);
 assert.equal(createRegistrationProofStore(s,'https://other.example',()=>now).get(),null);
 store.save(response,'NewUser','User@example.com');
 now+=900001;
 assert.equal(store.get(),null);assert.equal(s.m.size,0);
});
test('proof is cleared after provisioning or cancel and falls back to memory if storage is unavailable',()=>{
 const s=makeStorage(),store=createRegistrationProofStore(s,url);
 store.save(response,'Name','name@example.com');store.clear();
 assert.equal(createRegistrationProofStore(s,url).get(),null);
 const blocked=createRegistrationProofStore({getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}},url);
 blocked.save(response,'Name','name@example.com');
 assert.equal(blocked.match('Name','name@example.com').proof,response.proof);
 blocked.clear();assert.equal(blocked.get(),null);
});
test('provision verification uses a modal alert and a clear confirmation',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 assert.match(html,/<dialog id="registrationNotice" role="alertdialog"/);
 assert.match(app,/Open the email verification link, then tap Provision again\./);
 assert.match(app,/showRegistrationNotice\('Provisioning Complete'/);
});
