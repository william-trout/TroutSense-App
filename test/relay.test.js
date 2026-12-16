import test from 'node:test';import assert from 'node:assert/strict';import {relayId,relayName,assignTanks} from '../src/relay.js';
test('stable compact relay advertisement identity',()=>{assert.equal(relayId('TFRelay-aabbccddeeff'),'AABBCCDDEEFF');assert.equal(relayId('XM126 - AA:BB:CC:DD:EE:FF'),null);assert.equal(relayId('TFRelay-123'),null);assert.equal(relayName('AABBCCDDEEFF'),'TroutFin Relay - AA:BB:CC:DD:EE:FF');});
test('assignment removes unknown and duplicate tanks',()=>assert.deepEqual(assignTanks(['a','a','b'],[{id:'a'}]),['a']));
