// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect,useRef,useState} from 'react';
import {request} from './api.ts';
import './tag-preview.css';
const fields=['title','artist','album','albumArtist','date','comment','genres'] as const;
const labels={title:'Title',artist:'Artist',album:'Album',albumArtist:'Album artist',date:'Date / year',comment:'Comment',genres:'Genres'};
type Field=typeof fields[number];
type Values=Record<Field,string[]>;
type Result={id:string;revision:string;before:Values;after:Values;sourceSize:number;proposalSize:number;verified:boolean};
const empty=():Record<Field,string>=>({title:'',artist:'',album:'',albumArtist:'',date:'',comment:'',genres:''});
export function TagPreviewPanel({id}:{id:string}){
  const [loaded,setLoaded]=useState<Result|null>(null),[proposed,setProposed]=useState<Result|null>(null),[draft,setDraft]=useState(empty),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const pending=useRef<AbortController|null>(null);
  const [newGenre,setNewGenre]=useState('');
  useEffect(()=>{setLoaded(null);setProposed(null);setDraft(empty());setNewGenre('');setError('');setBusy(false);return()=>{pending.current?.abort();pending.current=null;};},[id]);
  async function run(preview:boolean){
    pending.current?.abort();const c=new AbortController();pending.current=c;setError('');setProposed(null);setBusy(true);
    try{
      const query=new URLSearchParams({id});
      let result:Result;
      if(preview&&loaded){
        const changes:Partial<Values>={};
        for(const field of fields){
          if(draft[field]!==loaded.before[field].join('\n'))changes[field]=draft[field].split('\n').filter(s=>s.trim());
        }
        if(!Object.keys(changes).length)throw Error('Change at least one field to preview.');
        result=await request<Result>('metadata/tags/preview?'+query,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:loaded.revision,changes}),signal:c.signal});
        if(!c.signal.aborted&&result.id===id)setProposed(result);
      }else{
        setLoaded(null);result=await request<Result>('metadata/tags?'+query,{signal:c.signal});
        if(!c.signal.aborted&&result.id===id){setLoaded(result);setDraft(Object.fromEntries(fields.map(f=>[f,result.before[f].join('\n')])) as Record<Field,string>);}
      }
    }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Unable to preview tags.');}
    finally{if(!c.signal.aborted)setBusy(false);}
  }
  function appendGenre(){
    const value=newGenre.trim();if(!value||/[\x00-\x1f\x7f]/.test(value))return;
    setDraft(d=>{const current=d.genres.split('\n').filter(x=>x.trim());return current.some(x=>x.trim().toLowerCase()===value.toLowerCase())?d:{...d,genres:[...current,value].join('\n')};});
    setNewGenre('');setProposed(null);
  }
  return <div className="tag-preview-panel">
    <p>Read tags and verify proposed changes on a temporary copy. Your library file is not changed.</p>
    <button disabled={busy} onClick={()=>void run(false)}>{loaded?'Reload embedded tags':'Load embedded tags'}</button>
    {loaded?.id===id&&<form className="tag-preview-form" onSubmit={e=>{e.preventDefault();void run(true);}}>
      <small>One value per line. To add a genre, keep the existing values and add another line.</small>
      {fields.map(field=><label key={field}>{labels[field]}<textarea aria-label={labels[field]} value={draft[field]} disabled={busy} maxLength={4096} rows={field==='genres'?3:1} onChange={e=>{setDraft(d=>({...d,[field]:e.target.value}));setProposed(null);}}/></label>)}
      <div className="tag-add-genre"><label>Add genre<input aria-label="Add genre" value={newGenre} maxLength={160} disabled={busy} onChange={e=>setNewGenre(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();appendGenre();}}}/></label><button type="button" disabled={busy||!newGenre.trim()} onClick={appendGenre}>Add genre</button></div>
      <button className="primary" disabled={busy}>Verify proposed tags</button>
    </form>}
    {busy&&<p role="status">Checking tags…</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {proposed?.id===id&&proposed.verified&&<div role="status"><p>Proposal verified. Media data and unrelated readable tags are unchanged. No library file was written.</p>
      <dl>{fields.filter(f=>JSON.stringify(proposed.before[f])!==JSON.stringify(proposed.after[f])).map(f=><div key={f}><dt>{labels[f]}</dt><dd>{proposed.before[f].join(', ')||'(empty)'} → {proposed.after[f].join(', ')||'(empty)'}</dd></div>)}</dl>
      <small>Temporary copy: {proposed.proposalSize.toLocaleString()} bytes. Applying changes is not enabled yet.</small></div>}
  </div>;
}

export function TagEditorDialog({id,title,onClose}:{id:string;title:string;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>dialog?.close();},[]);
 return <dialog ref={ref} className="tag-editor-dialog" aria-label="Edit embedded tags" onCancel={e=>{e.preventDefault();onClose();}}>
  <header><div><h1>Embedded tags</h1><small>{title}</small></div><button data-tv-back onClick={onClose}>Close ×</button></header>
  <TagPreviewPanel id={id}/>
 </dialog>;
}
