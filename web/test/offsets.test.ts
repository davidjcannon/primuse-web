// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {changeOffset,decodeOffsets,emptyOffsets,initialPosition,newPlaybackOffset,offsetDiscontinuity,shouldStop,offsetKey,parseOffsetTime,formatOffsetTime} from '../src/client/offsets.ts';

test('offsets are account-isolated, validated, persisted and clearable',()=>{
  let state=changeOffset(emptyOffsets(),'__proto__',{start:4.5,stop:50});
  const decoded=decodeOffsets(JSON.stringify(state));
  assert.deepEqual(decoded.tracks['__proto__'],{start:4.5,stop:50});
  assert.notEqual(offsetKey('someone'),offsetKey('Someone'));
  assert.throws(()=>changeOffset(state,'x',{start:50,stop:4}));
  assert.throws(()=>decodeOffsets('{"enabled":true,"tracks":{"x":{"start":-1,"stop":null}}}'));
  state=changeOffset(state,'__proto__',null);
  assert.equal(Object.keys(state.tracks).length,0);
});
test('automatic start applies once, only with usable duration and fresh playback',()=>{
  const state=newPlaybackOffset({start:8,stop:30});
  assert.equal(initialPosition(state,NaN),null);
  assert.equal(initialPosition(state,40),8);
  assert.equal(initialPosition(state,40),null);
  offsetDiscontinuity(state,true);
  assert.equal(initialPosition(state,40),null);
  assert.equal(initialPosition(newPlaybackOffset({start:8,stop:30}),40),8);
  const invalid=newPlaybackOffset({start:80,stop:null});
  assert.equal(initialPosition(invalid,40),null);
  assert.equal(invalid.offset,null);
  const manual=newPlaybackOffset({start:8,stop:30});
  offsetDiscontinuity(manual,true);
  assert.equal(initialPosition(manual,40),null);
});
test('stop crosses once during playback, not when manually seeking or paused',()=>{
  const state=newPlaybackOffset({start:8,stop:30});
  initialPosition(state,40);
  assert.equal(shouldStop(state,29,40,true,false),false);
  offsetDiscontinuity(state,true);
  assert.equal(shouldStop(state,35,40,true,false),false,'manual seek past stop is not forced back or skipped');
  assert.equal(shouldStop(state,36,40,true,false),false);
  offsetDiscontinuity(state,true);
  assert.equal(shouldStop(state,20,40,true,false),false);
  assert.equal(shouldStop(state,31,40,false,false),false);
  assert.equal(shouldStop(state,31,40,true,false),false);
  offsetDiscontinuity(state,true);
  assert.equal(shouldStop(state,29.9,40,true,false),false);
  assert.equal(shouldStop(state,30.1,40,true,false),true);
  assert.equal(shouldStop(state,31,40,true,false),false);
});

test('clock-style playback times accept seconds and fractional timestamps',()=>{
  assert.equal(parseOffsetTime('7.25'),7.25);
  assert.equal(parseOffsetTime('1:23.5'),83.5);
  assert.equal(parseOffsetTime('1:02:03'),3723);
  assert.equal(formatOffsetTime(62.123),'1:02.123');
  assert.equal(parseOffsetTime(formatOffsetTime(86400)),86400);
  for(const invalid of ['','1:60','1e3','-1','86401','0:01.1234'])assert.throws(()=>parseOffsetTime(invalid));
});
