// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {changeOffset,decodeOffsets,emptyOffsets,offsetKey,validatedOffset,parseOffsetTime,formatOffsetTime,type Offsets,type TrackOffset} from './offsets.ts';

function read(user:string):{values:Offsets;error:string}{
  try{return {values:decodeOffsets(localStorage.getItem(offsetKey(user))),error:''};}
  catch{return {values:{...emptyOffsets(),enabled:false},error:'Playback offsets are unavailable. Existing saved data has not been changed.'};}
}

export function useOffsets(user:string){
  const [stored,setStored]=useState(()=>read(user));
  const current=useRef(stored.values);
  function reflect(next:ReturnType<typeof read>){current.current=next.values;setStored(next);}
  useEffect(()=>{
    reflect(read(user));
    const changed=(event:StorageEvent)=>{if(event.key===null||event.key===offsetKey(user))reflect(read(user));};
    window.addEventListener('storage',changed);
    return()=>window.removeEventListener('storage',changed);
  },[user]);
  function update(transform:(old:Offsets)=>Offsets){
    const latest=read(user);
    if(latest.error){reflect(latest);throw Error(latest.error);}
    const next=transform(latest.values);
    // Re-read before a change and only report success after storage accepts it.
    // Simultaneous edits in different tabs remain best effort, not transactional.
    try{const encoded=JSON.stringify(next);if(encoded.length>2_500_000)throw Error('Offset limit');localStorage.setItem(offsetKey(user),encoded);}
    catch{throw Error('Could not save playback offsets.');}
    reflect({values:next,error:''});
  }
  return {values:stored.values,error:stored.error,current,
    save:(id:string,value:TrackOffset|null)=>update(old=>changeOffset(old,id,value)),
    enable:(enabled:boolean)=>update(old=>({...old,enabled}))};
}

type Props={offset:TrackOffset|undefined;enabled:boolean;error:string;duration:number;onSave:(value:TrackOffset|null)=>void;onEnable:(enabled:boolean)=>void};
export function OffsetSettings({offset,enabled,error,duration,onSave,onEnable}:Props){
  const [start,setStart]=useState(offset?formatOffsetTime(offset.start):'0');
  const [stop,setStop]=useState(offset?.stop!=null?formatOffsetTime(offset.stop):'');
  const [message,setMessage]=useState('');
  useEffect(()=>{setStart(offset?formatOffsetTime(offset.start):'0');setStop(offset?.stop!=null?formatOffsetTime(offset.stop):'');},[offset?.start,offset?.stop]);
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    try{
      const value=validatedOffset({start:start.trim()===''?0:parseOffsetTime(start),stop:stop.trim()===''?null:parseOffsetTime(stop)});
      if(duration>0&&(value.start>=duration||value.stop!==null&&value.stop>duration))throw Error('Offsets must be within the track duration.');
      onSave(value);setMessage('Saved. Applies the next time this track starts.');
    }catch(e){setMessage(e instanceof Error?e.message:'Unable to save offsets.');}
  }
  return <details className="offset-settings"><summary>Playback start and stop</summary>
    <label className="offset-enabled"><input type="checkbox" checked={enabled} disabled={!!error} onChange={e=>{try{onEnable(e.target.checked);setMessage('Applies to the next track start.');}catch(e){setMessage(e instanceof Error?e.message:'Unable to save setting.');}}}/> Apply saved offsets</label>
    <form onSubmit={submit}>
      <div className="offset-inputs"><label>Start time<input type="text" maxLength={15} value={start} disabled={!!error} onChange={e=>setStart(e.target.value)}/></label>
      <label>Stop time<input type="text" maxLength={15} value={stop} placeholder="End of track" disabled={!!error} onChange={e=>setStop(e.target.value)}/></label></div>
      <p>Enter seconds or m:ss (e.g. 1:23.5). Leave stop blank to play to the end. Saved for this browser and account.</p>
      <div className="offset-actions"><button type="submit" disabled={!!error}>Save</button><button type="button" disabled={!!error||!offset} onClick={()=>{try{onSave(null);setMessage('Cleared. Applies to the next track start.');}catch(e){setMessage(e instanceof Error?e.message:'Unable to clear offsets.');}}}>Clear</button></div>
    </form>
    {(message||error)&&<p role="status">{error||message}</p>}
  </details>;
}
