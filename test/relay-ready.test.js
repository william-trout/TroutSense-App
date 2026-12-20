import {test} from 'node:test';
import assert from 'node:assert/strict';
import {waitForRelayReady} from '../src/relay-secure.js';
function fake(states){let time=0,i=0;return [{status:async()=>states[Math.min(i++,states.length-1)]},{now:()=>time,sleep:async ms=>{time+=ms;},intervalMs:250},()=>time];}
test('relay may take longer than old 2.5 second readiness deadline',async()=>{const [io,opt,elapsed]=fake([...Array(20).fill('CLOUDOK'),'READY3']);await waitForRelayReady(io,opt);assert.equal(elapsed(),5000);});
test('missing ownership code is reported immediately',async()=>{const [io,opt,elapsed]=fake(['NO_CODE']);await assert.rejects(waitForRelayReady(io,opt),/ownership code has not been programmed/);assert.equal(elapsed(),0);});
test('unready relay does not produce a false firmware-version error',async()=>{const [io,opt]=fake(['ACCEPTED']);await assert.rejects(waitForRelayReady(io,{...opt,timeoutMs:500}),/Bluetooth authentication is not ready/);});

test('known previous authenticated response can initiate a fresh SRP session',async()=>{for(const status of ['R:9','M:7','CLOUDOK','AUTHFAIL']){const [io,opt,elapsed]=fake([status]);assert.equal(await waitForRelayReady(io,{...opt,acceptPreviousSession:true}),status);assert.equal(elapsed(),0);}});
test('modern session fallback still rejects missing ownership code',async()=>{const [io,opt]=fake(['NO_CODE']);await assert.rejects(waitForRelayReady(io,{...opt,acceptPreviousSession:true}),/ownership code has not been programmed/);});
