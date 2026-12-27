// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect,useRef,useState,type ReactNode} from 'react';

export function MotionArt({id,enabled,playing,art}:{id:string;enabled:boolean;playing:boolean;art:ReactNode}){
  const [result,setResult]=useState<{id:string;url?:string;unavailable?:boolean}|null>(null);
  const [ready,setReady]=useState(false);
  const video=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    setResult(null);setReady(false);
    if(!enabled)return;
    const controller=new AbortController();let url:string|undefined;
    fetch('/api/motion?'+new URLSearchParams({id}),{signal:controller.signal,credentials:'same-origin'})
      .then(async response=>{if(!response.ok)throw Error('No artwork');return response.blob();})
      .then(blob=>{if(controller.signal.aborted)return;url=URL.createObjectURL(blob);setResult({id,url});})
      .catch(()=>{if(!controller.signal.aborted)setResult({id,unavailable:true});});
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[id,enabled]);
  const current=enabled&&result?.id===id?result:null;
  const source=current?.url;
  useEffect(()=>{
    const element=video.current;if(!element||!source)return;
    if(playing)void element.play().catch(()=>{if(video.current===element&&!element.paused)return;if(video.current===element)setReady(false);});
    else element.pause();
  },[source,playing]);
  return <><div className="motion-art">{art}{source&&<video key={source} ref={video} className={ready?'motion-ready':''} src={source} muted loop playsInline preload="auto" aria-hidden="true" onLoadedData={()=>setReady(true)} onError={()=>{setReady(false);setResult({id,unavailable:true});}}/>}</div>{enabled&&<small className="motion-status" role="status">{current?.unavailable?'Motion unavailable · showing album art':!current?'Loading motion artwork…':''}</small>}</>;
}
