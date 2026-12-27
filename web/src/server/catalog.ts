// SPDX-License-Identifier: AGPL-3.0-only
// Browser-safe, lossy display models. Never use for deletion or reconciliation.
type Item = Record<string, unknown>;
const obj = (v: unknown): Item => v && typeof v === 'object' && !Array.isArray(v) ? v as Item : {};
const str = (v: unknown) => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
export const list = (v: unknown): Item[] => (Array.isArray(v) ? v : v ? [v] : []).map(obj).filter(x=>str(x.id));
export function song(x: Item) {
  return { id:str(x.id), title:str(x.title) || 'Untitled', artist:str(x.artist), album:str(x.album), albumId:str(x.albumId), coverArt:str(x.coverArt), duration:number(x.duration), track:number(x.track), discNumber:number(x.discNumber), starred:Boolean(x.starred) };
}
export function album(x: Item) {
  return {id:str(x.id), title:str(x.name || x.title), artist:str(x.artist), coverArt:str(x.coverArt), year:number(x.year), songCount:number(x.songCount)};
}
export function searchResult(envelope: Item, limit: number) {
  const result = obj(envelope.searchResult3);
  const rows = list(result.song);
  return {songs:rows.slice(0,limit).map(song), hasMore:rows.length >= limit};
}
export function albumResult(envelope: Item, limit: number) {
  const rows = list(obj(envelope.albumList2).album);
  return {albums:rows.slice(0,limit).map(album), hasMore:rows.length >= limit};
}
export function albumDetail(envelope: Item) {
  const data = obj(envelope.album);
  return {album:album(data), songs:list(data.song).slice(0,5000).map(song), truncated:list(data.song).length > 5000};
}
