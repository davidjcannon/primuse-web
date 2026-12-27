// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {customName,normalizedField} from '../src/core/tag-fields.ts';
test('custom tags normalize case, reject ambiguous, native and playback-critical names',()=>{
 assert.equal(customName('Mood'),'MOOD');
 assert.equal(customName('Energy Level'),'ENERGY LEVEL');
 for(const value of [' TITLE ','TITLE','Album Artist','ALBUM_ARTIST','Track-number','iTunSMPB','foo:bar','__proto__','x'.repeat(65)])assert.throws(()=>customName(value));
});
test('typed M4A track/disc and BPM values are canonical and bounded',()=>{
 assert.deepEqual(normalizedField('trackNumber',['03/012']),['3/12']);
 assert.deepEqual(normalizedField('discNumber',['2/0']),['2']);
 assert.deepEqual(normalizedField('bpm',['0120']),['120']);
 assert.deepEqual(normalizedField('bpm',[]),[]);
 for(const value of ['0','12/3','65536','1/65536','1.5','-1'])assert.throws(()=>normalizedField('trackNumber',[value]));
});
