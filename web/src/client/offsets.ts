// SPDX-License-Identifier: AGPL-3.0-only
// Per-account browser playback preferences and one-shot playback boundary policy.
export type TrackOffset={start:number;stop:number|null};
export type Offsets={enabled:boolean;tracks:Record<string,TrackOffset>};
export const MAX_OFFSETS=5000;
const MAX_SECONDS=24*60*60;
export const emptyOffsets=():Offsets=>({enabled:true,tracks:Object.create(null)});
export const offsetKey=(user:string)=>'primuse.web.offsets.v1.'+encodeURIComponent(user);
const validId=(id:string)=>id.length>0&&id.length<=512&&!/[\x00-\x1f]/.test(id);
const validTime=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=MAX_SECONDS;
// Accept decimal seconds as well as the familiar m:ss / h:mm:ss forms.
export function parseOffsetTime(value:string):number{
  const input=value.trim();
  if(!/^\d+(?::[0-5]\d){0,2}(?:\.\d{1,3})?$/.test(input))throw Error('Enter seconds or a time such as 1:23.5.');
  const seconds=input.split(':').reduce((sum,part)=>sum*60+Number(part),0);
  if(!validTime(seconds))throw Error('Time is out of range.');
  return seconds;
}
export function formatOffsetTime(seconds:number):string{
  const value=Math.round(seconds*1000)/1000;
  const minutes=Math.floor(value/60),whole=Math.floor(value%60);
  return minutes+':'+String(whole).padStart(2,'0')+(Number.isInteger(value)?'':(value%1).toFixed(3).slice(1).replace(/0+$/,''));
}
export function validatedOffset(value:unknown):TrackOffset{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid playback offset.');
  const v=value as Record<string,unknown>;
  if(!validTime(v.start)||v.stop!==null&&(!validTime(v.stop)||v.stop<=v.start))throw Error('Stop must be greater than start. Use seconds between 0 and 86400.');
  return {start:v.start,stop:v.stop as number|null};
}
export function decodeOffsets(raw:string|null):Offsets{
  if(raw===null)return emptyOffsets();
  if(raw.length>2_500_000)throw Error('Saved offsets exceed the storage limit.');
  const data=JSON.parse(raw);
  if(!data||typeof data.enabled!=='boolean'||!data.tracks||typeof data.tracks!=='object'||Array.isArray(data.tracks))throw Error('Invalid saved playback offsets.');
  const entries=Object.entries(data.tracks);
  if(entries.length>MAX_OFFSETS)throw Error('Too many saved offsets.');
  const tracks=Object.create(null) as Record<string,TrackOffset>;
  for(const [id,v] of entries){if(!validId(id))throw Error('Invalid saved track ID.');tracks[id]=validatedOffset(v);}
  return {enabled:data.enabled,tracks};
}
export function changeOffset(state:Offsets,id:string,value:TrackOffset|null):Offsets{
  if(!validId(id))throw Error('Invalid track ID.');
  const tracks=Object.assign(Object.create(null),state.tracks) as Record<string,TrackOffset>;
  if(value===null){delete tracks[id];return {...state,tracks};}
  const checked=validatedOffset(value);
  if(checked.start===0&&checked.stop===null){delete tracks[id];return {...state,tracks};}
  if(!Object.hasOwn(tracks,id)&&Object.keys(tracks).length>=MAX_OFFSETS)throw Error('Playback offset limit reached.');
  tracks[id]=checked;
  return {...state,tracks};
}

export type PlaybackOffset={offset:TrackOffset|null;didStart:boolean;didStop:boolean;lastPosition:number|null;duration:number|null};
export function newPlaybackOffset(offset:TrackOffset|null):PlaybackOffset{
  return {offset,didStart:false,didStop:false,lastPosition:null,duration:null};
}
// Consume the automatic start exactly once, only after valid metadata. Invalid
// or impossible bounds are ignored, never clamped to a surprise playback time.
export function initialPosition(state:PlaybackOffset,duration:number):number|null{
  if(state.didStart||!Number.isFinite(duration)||duration<=0)return null;
  state.didStart=true;state.duration=duration;
  const offset=state.offset;
  if(!offset||offset.start>=duration||offset.stop!==null&&offset.stop>duration){state.offset=null;return null;}
  return offset.start>0?offset.start:null;
}
// A user seek cancels an unapplied initial start and breaks crossing detection.
// The next normal sample establishes a new baseline instead of ending playback.
export function offsetDiscontinuity(state:PlaybackOffset,manual=false){
  if(manual)state.didStart=true;
  state.lastPosition=null;
}
export function shouldStop(state:PlaybackOffset,position:number,duration:number,playing:boolean,seeking:boolean):boolean{
  if(!playing||seeking||!Number.isFinite(position)||!Number.isFinite(duration)||duration<=0){
    state.lastPosition=null;return false;
  }
  const stop=state.offset?.stop;
  if(state.didStop||stop===null||stop===undefined||stop>=duration)return false;
  const previous=state.lastPosition;
  state.lastPosition=position;
  if(previous!==null&&previous<stop&&position>=stop){state.didStop=true;return true;}
  return false;
}
