// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Welape (upstream Primuse).
// Line-level adaptation of OpenSubsonicLyricsConverter's timestamp policy.
export type LyricLine={text:string;start:number|null};
export type Lyrics={synced:boolean;language:string;lines:LyricLine[];truncated:boolean};
const object=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const array=(v:unknown):unknown[]=>Array.isArray(v)?v:v?[v]:[];
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const MAX_LINES=2500, MAX_TEXT=300000;
const blank=():Lyrics=>({synced:false,language:'',lines:[],truncated:false});
export function readLyrics(envelope:Record<string,unknown>):Lyrics {
  const tracks=array(object(envelope.lyricsList).structuredLyrics).map(object).filter(t=>!t.kind||t.kind==='main');
  // Choose a timed main track when available, not a translation or another song.
  const candidates=tracks.slice(0,32).map(track=>{
    const raw=array(track.line),offset=finite(track.offset)?track.offset:0;
    const lines:LyricLine[]=[];let size=0,truncated=raw.length>MAX_LINES;
    for(const item of raw.slice(0,MAX_LINES)){
      const line=object(item);
      if(typeof line.value!=='string'||!line.value.trim())continue;
      if(size+line.value.length>MAX_TEXT){truncated=true;break;}
      size+=line.value.length;
      const start=track.synced!==false&&finite(line.start)&&line.start>=0?Math.max(0,Math.round(line.start-offset))/1000:null;
      lines.push({text:line.value,start:start!==null&&Number.isFinite(start)?start:null});
    }
    // On partially timed data, retain the original text order but don't imply
    // timing for missing lines. Entirely timed tracks can be sorted safely.
    const synced=lines.length>0&&lines.every(l=>l.start!==null);
    if(synced)lines.sort((a,b)=>a.start!-b.start!);
    else for(const line of lines)line.start=null;
    return {synced,language:typeof track.lang==='string'?track.lang.slice(0,64):'',lines,truncated};
  }).filter(x=>x.lines.length);
  return candidates.find(x=>x.synced)??candidates[0]??blank();
}
export function activeLyric(lines:LyricLine[],seconds:number):number{
  if(!Number.isFinite(seconds)||seconds<0||!lines.length||lines[0]?.start===null)return -1;
  let low=0,high=lines.length;
  while(low<high){const mid=(low+high)>>>1;if(lines[mid]!.start!<=seconds)low=mid+1;else high=mid;}
  return low-1;
}
