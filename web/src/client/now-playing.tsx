// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {activeLyric,type Lyrics} from '../core/lyrics.ts';
import {MetadataPreview} from './metadata-preview.tsx';
import {MotionArt} from './motion-art.tsx';
import {request} from './api.ts';
import type {Song} from './queue.ts';

const time=(s:number)=>Number.isFinite(s)?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'0:00';
type Props={song:Song;art:ReactNode;playing:boolean;position:number;duration:number;previous:boolean;next:boolean;onToggle:()=>void;onSkip:(delta:number)=>void;onSeek:(seconds:number)=>void;onClose:()=>void;offsetSettings:ReactNode};
export function NowPlaying({song,art,playing,position,duration,previous,next,onToggle,onSkip,onSeek,onClose,offsetSettings}:Props){
  const dialog=useRef<HTMLDialogElement>(null),activeRef=useRef<HTMLButtonElement>(null),closeRef=useRef<HTMLButtonElement>(null);
  const [data,setData]=useState<{id:string;lyrics?:Lyrics;error?:boolean}|null>(null);
  const [follow,setFollow]=useState(true);
  const [motionAvailable,setMotionAvailable]=useState(false),[motionEnabled,setMotionEnabled]=useState(false);
  useEffect(()=>{const controller=new AbortController();request<{available:boolean}>('motion/status',{signal:controller.signal}).then(x=>{if(!controller.signal.aborted)setMotionAvailable(x.available);}).catch(()=>{});return()=>controller.abort();},[]);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{const modal=dialog.current;modal?.showModal();closeRef.current?.focus();return()=>{modal?.close();};},[]);
  useEffect(()=>{
    const controller=new AbortController();
    setFollow(true);setData(null);
    request<Lyrics>('lyrics?'+new URLSearchParams({id:song.id}),{signal:controller.signal})
      .then(lyrics=>{if(!controller.signal.aborted)setData({id:song.id,lyrics});})
      .catch(()=>{if(!controller.signal.aborted)setData({id:song.id,error:true});});
    return()=>controller.abort();
  },[song.id,retry]);
  const current=data?.id===song.id?data:null;
  const lyrics=current?.lyrics;
  const index=lyrics?.synced?activeLyric(lyrics.lines,position):-1;
  useEffect(()=>{if(follow&&index>=0)activeRef.current?.scrollIntoView({block:'center',behavior:'instant'});},[index,follow,song.id]);
  const seek=(value:number)=>{if(duration>0&&Number.isFinite(value))onSeek(Math.min(duration,Math.max(0,value)));};
  return <dialog ref={dialog} className="now-playing-screen" aria-label="Now playing" onCancel={e=>{e.preventDefault();onClose();}}>
    <header><span>Now playing</span><button ref={closeRef} onClick={onClose} aria-label="Close now playing">Close ×</button></header>
    <div className="now-playing-layout">
      <section className="now-playing-info">
        <div className="now-playing-art"><MotionArt id={song.id} enabled={motionEnabled} playing={playing} art={art}/></div>
        {motionAvailable&&<label className="motion-toggle" title="Sends title, artist and album to your configured artwork bridge"><input type="checkbox" checked={motionEnabled} onChange={e=>setMotionEnabled(e.target.checked)}/> Motion artwork</label>}
        <h1>{song.title}</h1><p>{song.artist}{song.album?' · '+song.album:''}</p>
        <div className="seek"><span>{time(position)}</span><input type="range" aria-label="Now playing position" min={0} max={duration||1} step={.1} value={Math.min(position,duration)} disabled={!duration} onChange={e=>seek(Number(e.target.value))}/><span>{time(duration)}</span></div>
        <div className="controls"><button disabled={!previous} onClick={()=>onSkip(-1)} aria-label="Previous track">⏮</button><button className="play" onClick={onToggle} aria-label={playing?'Pause':'Play'}>{playing?'Ⅱ':'▶'}</button><button disabled={!next} onClick={()=>onSkip(1)} aria-label="Next track">⏭</button></div>
        {offsetSettings}
        <MetadataPreview id={song.id}/>
      </section>
      <section className="lyrics-panel" aria-label="Lyrics">
        <div className="lyrics-header"><h2>Lyrics</h2>{lyrics?.synced&&<label><input type="checkbox" checked={follow} onChange={e=>setFollow(e.target.checked)}/> Follow playback</label>}</div>
        <div className="lyrics-scroll" onWheel={()=>setFollow(false)} onTouchMove={()=>setFollow(false)}>
          {!current?<p role="status">Loading lyrics…</p>:current.error?<p>Lyrics unavailable. Your server may not support song lyrics. <button onClick={()=>setRetry(x=>x+1)}>Retry</button></p>:!lyrics?.lines.length?<p>No lyrics available for this track.</p>:<>
            {lyrics.lines.map((line,i)=>lyrics.synced?<button key={i} ref={i===index?activeRef:null} className={'lyric-line'+(i===index?' current':'')} aria-current={i===index?'true':undefined} onClick={()=>seek(line.start!)} disabled={!duration}>{line.text}</button>:<p key={i} className="plain-lyric">{line.text}</p>)}
            {lyrics.truncated&&<p>Lyrics exceeded the display limit.</p>}
          </>}
        </div>
      </section>
    </div>
  </dialog>;
}
