// SPDX-License-Identifier: AGPL-3.0-only
// Upstream reference: ServerFavoriteWritebackPolicy and SubsonicSource+PlaylistRename.
import {list,song} from './catalog.ts';
import type { Navidrome, Credentials } from './navidrome.ts';

export class LibraryError extends Error {
  readonly status:number;
  constructor(status:number,message:string){super(message);this.status=status;}
}
type Row=Record<string,unknown>;
const object=(x:unknown):Row=>x&&typeof x==='object'&&!Array.isArray(x)?x as Row:{};
export function validId(value:unknown):string {
  if(typeof value!=='string'||!value||value.length>512||/[\x00-\x1f]/.test(value))throw new LibraryError(400,'Invalid ID');
  return value;
}
function name(value:unknown):string {
  if(typeof value!=='string'||!value.trim()||value.trim().length>160||/[\x00-\x1f]/.test(value))throw new LibraryError(400,'Invalid playlist name');
  return value.trim();
}
export function playlist(row:Row,username:string) {
  const owner=typeof row.owner==='string'?row.owner:'';
  const smart=[row.isSmartPlaylist,row.smart,row.readonly,row.readOnly].some(v=>v===true||v==='true'||v===1);
  return {id:String(row.id??''), name:String(row.name??'Untitled'), owner, songCount:typeof row.songCount==='number'?row.songCount:0, coverArt:String(row.coverArt??''), editable:owner===username&&!smart};
}
export async function playlists(upstream:Navidrome,auth:Credentials,offset:number,limit:number){
  const data=await upstream.json('getPlaylists',auth);
  const rows=list(object(data.playlists).playlist);
  return {playlists:rows.slice(offset,offset+limit).map(x=>playlist(x,auth.username)),hasMore:rows.length>offset+limit};
}
export async function playlistDetail(upstream:Navidrome,auth:Credentials,id:string){
  const data=await upstream.json('getPlaylist',auth,{id});
  const row=object(data.playlist);
  if(String(row.id??'')!==id)throw new LibraryError(502,'Playlist identity could not be verified');
  const tracks=list(row.entry);
  return {playlist:playlist(row,auth.username),songs:tracks.slice(0,5000).map(song),truncated:tracks.length>5000};
}
export async function favoriteList(upstream:Navidrome,auth:Credentials,offset:number,limit:number){
  const data=await upstream.json('getStarred2',auth);
  const tracks=list(object(data.starred2).song);
  return {songs:tracks.slice(offset,offset+limit).map(song),hasMore:tracks.length>offset+limit};
}
async function getSong(upstream:Navidrome,auth:Credentials,id:string){
  const data=await upstream.json('getSong',auth,{id});
  const row=object(data.song);
  if(String(row.id??'')!==id)throw new LibraryError(502,'Song identity could not be verified');
  return song(row);
}
export async function setFavorite(upstream:Navidrome,auth:Credentials,body:unknown){
  const input=object(body),id=validId(input.id);
  if(typeof input.starred!=='boolean')throw new LibraryError(400,'Favorite value must be boolean');
  const current=await getSong(upstream,auth,id);
  if(current.starred!==input.starred)await upstream.json(input.starred?'star':'unstar',auth,{id});
  const checked=await getSong(upstream,auth,id);
  if(checked.starred!==input.starred)throw new LibraryError(409,'Favorite change could not be confirmed; refresh and check');
  return {song:checked};
}
export async function createPlaylist(upstream:Navidrome,auth:Credentials,body:unknown){
  const input=object(body),title=name(input.name);
  const data=await upstream.json('createPlaylist',auth,{name:title});
  const row=object(data.playlist);
  // Standard API implementations may return status only. Never infer a new ID by name.
  return {ok:true,playlist:row.id?playlist(row,auth.username):null};
}
async function renamePlaylistUnlocked(upstream:Navidrome,auth:Credentials,body:unknown){
  const input=object(body),id=validId(input.id),title=name(input.name),original=name(input.originalName);
  const current=await playlistDetail(upstream,auth,id);
  if(!current.playlist.editable)throw new LibraryError(403,'Only your editable playlists can be renamed');
  if(current.playlist.name===title)return {playlist:current.playlist};
  if(current.playlist.name!==original)throw new LibraryError(409,'Playlist name changed; refresh first');
  await upstream.json('updatePlaylist',auth,{playlistId:id,name:title});
  const checked=await playlistDetail(upstream,auth,id);
  if(checked.playlist.name!==title)throw new LibraryError(409,'Rename could not be confirmed; refresh and check');
  return {playlist:checked.playlist};
}
async function addToPlaylistUnlocked(upstream:Navidrome,auth:Credentials,body:unknown){
  const input=object(body),id=validId(input.id),songId=validId(input.songId);
  const current=await playlistDetail(upstream,auth,id);
  if(!current.playlist.editable||current.truncated)throw new LibraryError(403,'Playlist is read-only or too large to verify');
  await getSong(upstream,auth,songId);
  // Treat adding an existing song as an idempotent no-op rather than creating duplicates.
  if(current.songs.some(x=>x.id===songId))return {ok:true,alreadyPresent:true};
  await upstream.json('updatePlaylist',auth,{playlistId:id,songIdToAdd:songId});
  const checked=await playlistDetail(upstream,auth,id);
  if(!checked.songs.some(x=>x.id===songId))throw new LibraryError(409,'Playlist addition could not be confirmed; refresh and check');
  return {ok:true,alreadyPresent:false};
}

const writes=new Set<string>();
async function guardedWrite<T>(auth:Credentials,body:unknown,work:()=>Promise<T>):Promise<T>{
  const key=JSON.stringify([auth.username,validId(object(body).id)]);
  if(writes.has(key))throw new LibraryError(409,'A playlist change is already in progress; refresh and try again');
  if(writes.size>=256)throw new LibraryError(503,'Too many playlist changes in progress');
  writes.add(key);
  try{return await work();}finally{writes.delete(key);}
}
export function renamePlaylist(upstream:Navidrome,auth:Credentials,body:unknown){return guardedWrite(auth,body,()=>renamePlaylistUnlocked(upstream,auth,body));}
export function addToPlaylist(upstream:Navidrome,auth:Credentials,body:unknown){return guardedWrite(auth,body,()=>addToPlaylistUnlocked(upstream,auth,body));}
