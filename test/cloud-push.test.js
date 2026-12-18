import test from 'node:test';
import assert from 'node:assert/strict';
import {enableCloudPush,disableCloudPush,testCloudPush} from '../src/cloud-push.js';
test('browser subscription uses the Cloud public key and stays separate from foreground monitoring',async()=>{
 const saved=new Map(),calls=[];
 const key=Buffer.alloc(65,4).toString('base64url');
 let subscription;
 const pushManager={getSubscription:async()=>subscription,subscribe:async opts=>{
   assert.equal(opts.userVisibleOnly,true);assert.equal(opts.applicationServerKey.length,65);
   subscription={options:{applicationServerKey:opts.applicationServerKey.buffer},toJSON:()=>({endpoint:'https://example.invalid',keys:{}}),unsubscribe:async()=>{subscription=null;return true;}};
   return subscription;
 }};
 const globals={window:{PushManager:true,Notification:true},Notification:{requestPermission:async()=> 'granted'},localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)}};
 for(const [k,v] of Object.entries(globals))Object.defineProperty(globalThis,k,{value:v,configurable:true});
 Object.defineProperty(globalThis,'navigator',{value:{serviceWorker:{getRegistration:async()=>({active:true,pushManager})}},configurable:true});
 const cloud={active:'account-a',signedIn:true,pushKey:async()=>({ready:true,publicKey:key}),savePushSubscription:async(...args)=>calls.push(['save',...args]),removePushSubscription:async(...args)=>calls.push(['remove',...args]),testPush:async(...args)=>{calls.push(['test',...args]);return {accepted:true};}};
 await enableCloudPush(cloud);assert(subscription);const id=calls[0][1];
 assert.deepEqual(await testCloudPush(cloud),{accepted:true});assert.equal(calls.at(-1)[1],id);
 await disableCloudPush(cloud);assert.equal(subscription,null);assert.deepEqual(calls.at(-1),['remove',id]);
});
