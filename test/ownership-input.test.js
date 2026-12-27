import test from 'node:test';
import assert from 'node:assert/strict';
import {compactOwnershipInput,formatOwnershipInput,formatOwnershipField,installOwnershipInputMask} from '../src/ownership-input.js';
test('ownership entry is uppercase with printed groups and ignores pasted separators',()=>{
 for(const code of ['bcdfghjk','bcdf-ghjk','  bcdf ghjk  ','bcdf\t\nghjk'])assert.equal(formatOwnershipInput(code),'BCDF-GHJK');
 assert.equal(compactOwnershipInput('bcdf - GhJk'),'BCDFGHJK');
 assert.equal(formatOwnershipInput('bcdfg'),'BCDF-G');assert.equal(formatOwnershipInput(''),'');
 assert.equal(formatOwnershipInput('bcdfghjkmnprstvw'),'BCDF-GHJK-MNPR-STVW');
 // Invalid/extra symbols are not quietly converted into a valid code.
 assert.equal(formatOwnershipInput('BCDF-GHJKX'),'BCDF-GHJK-X');assert.equal(formatOwnershipInput('bcdi ghjk'),'BCDI-GHJK');
});
test('masked input preserves caret and registers input editing',()=>{
 const field={value:'bcdfg',selectionStart:5,selectionEnd:5,setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;},addEventListener(type,fn){assert.equal(type,'input');this.edit=fn;}};
 installOwnershipInputMask({querySelectorAll:()=>[field]});
 assert.equal(field.value,'BCDF-G');assert.equal(field.selectionStart,6);
 field.value='bcdf ghjk';field.selectionStart=field.selectionEnd=9;field.edit();
 assert.equal(field.value,'BCDF-GHJK');assert.equal(field.selectionStart,9);
 field.value='BCD F-GHJK';field.selectionStart=field.selectionEnd=4;formatOwnershipField(field);assert.equal(field.selectionStart,3);
});
