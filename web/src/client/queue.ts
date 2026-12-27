// SPDX-License-Identifier: AGPL-3.0-only
import type { song } from '../server/catalog.ts';
export type Song = ReturnType<typeof song>;
export type Queue = {tracks: Song[]; index: number};
export const MAX_QUEUE = 500;
export const emptyQueue: Queue = {tracks:[],index:-1};
export function playFrom(tracks: Song[], index: number): Queue {
  if (!Number.isInteger(index) || index < 0 || index >= tracks.length) return emptyQueue;
  const start = Math.max(0, Math.min(index, tracks.length - MAX_QUEUE));
  return {tracks:tracks.slice(start,start + MAX_QUEUE),index:index-start};
}
export function enqueue(queue: Queue, tracks: Song[]): Queue {
  return {tracks:[...queue.tracks,...tracks.slice(0,MAX_QUEUE-queue.tracks.length)],index:queue.index};
}
export function select(queue: Queue,index: number): Queue {
  return Number.isInteger(index) && index >= 0 && index < queue.tracks.length ? {...queue,index} : queue;
}
export function remove(queue: Queue,index: number): Queue {
  if (index <= queue.index || index >= queue.tracks.length || !Number.isInteger(index)) return queue;
  return {...queue,tracks:queue.tracks.filter((_,i)=>i!==index)};
}
