// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readLyrics,activeLyric} from '../src/core/lyrics.ts';
const envelope=(...structuredLyrics:unknown[])=>({lyricsList:{structuredLyrics}});
test('lyrics prefer synchronized main track and apply millisecond offset',()=>{
  const lyrics=readLyrics(envelope(
    {kind:'translation',synced:true,line:[{start:0,value:'Translation'}]},
    {synced:false,line:[{value:'Untimed'}]},
    {kind:'main',lang:'en',synced:true,offset:250,line:[{start:4250,value:'Second test line'},{start:1250,value:'First test line'},{start:0,value:'Opening'}]}
  ));
  assert.equal(lyrics.synced,true);
  assert.equal(lyrics.language,'en');
  assert.deepEqual(lyrics.lines.map(x=>x.start),[0,1,4]);
  assert.equal(activeLyric(lyrics.lines,3.99),1);
  assert.equal(activeLyric(lyrics.lines,4),2);
  assert.equal(activeLyric(lyrics.lines,0),0);
  assert.equal(activeLyric(lyrics.lines,-1),-1);
});
test('untimed or partially timed data stays readable without false seek points',()=>{
  const lyrics=readLyrics(envelope({synced:true,line:[{start:20,value:'First'},{value:'Second'}]}));
  assert.equal(lyrics.synced,false);
  assert.deepEqual(lyrics.lines.map(x=>x.start),[null,null]);
  assert.equal(activeLyric(lyrics.lines,10),-1);
  assert.deepEqual(readLyrics({}).lines,[]);
  assert.equal(readLyrics(envelope({line:[{value:'x'.repeat(300001)}]})).lines.length,0);
  const bounded=readLyrics(envelope({line:Array.from({length:2501},()=>({value:'Test'}))}));
  assert.equal(bounded.lines.length,2500);
  assert.equal(bounded.truncated,true);
});
