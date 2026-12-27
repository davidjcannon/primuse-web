// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyQueue,playFrom,enqueue,select,remove,MAX_QUEUE,type Song} from '../src/client/queue.ts';
const songs=Array.from({length:700},(_,i)=>({id:String(i)} as Song));
test('queue stays bounded and preserves selected track',()=>{
  const q=playFrom(songs,550);
  assert.equal(q.tracks.length,MAX_QUEUE);
  assert.equal(q.tracks[q.index].id,'550');
  assert.equal(q.tracks[q.index+1].id,'551');
  assert.equal(enqueue(q,songs).tracks.length,MAX_QUEUE);
  assert.equal(playFrom(songs,-1),emptyQueue);
});
test('enqueue, selection and removal preserve playing position',()=>{
  const q=enqueue(emptyQueue,songs.slice(0,3));
  assert.equal(q.index,-1);
  const playing=select(q,1);
  assert.equal(playing.tracks[playing.index].id,'1');
  assert.equal(select(playing,3),playing);
  assert.equal(remove(playing,1),playing);
  assert.deepEqual(remove(playing,2).tracks.map(s=>s.id),['0','1']);
});
