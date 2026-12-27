// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect,useRef,useState} from 'react';
import {request} from './api.ts';
import './tag-preview.css';
import {fields,tagLabels as labels,customName,type Field,type Values,type CustomTag} from '../core/tag-fields.ts';
type Result={id:string;revision:string;before:Values;after:Values;sourceSize:number;proposalSize:number;verified:boolean;beforeCustom:CustomTag[];afterCustom:CustomTag[];customOmitted:number;token?:string;readOnly?:boolean};
type SaveResult={saved:true;transaction:string;revision:string;rescanRequested:boolean};
const empty=():Record<Field,string>=>Object.fromEntries(fields.map(f=>[f,''])) as Record<Field,string>;
type CustomDraft={name:string;value:string};
const lines=(text:string)=>text.split('\n').filter(s=>s.trim());
const coreFields:Field[]=['title','artist','album','albumArtist','date','genres','comment'];
export function TagPreviewPanel({id}:{id:string}){
  const [loaded,setLoaded]=useState<Result|null>(null),[proposed,setProposed]=useState<Result|null>(null),[draft,setDraft]=useState(empty),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const pending=useRef<AbortController|null>(null);
  const [newGenre,setNewGenre]=useState('');
  const [confirmed,setConfirmed]=useState(false),[rescan,setRescan]=useState(true),[saved,setSaved]=useState<SaveResult|null>(null);
  useEffect(()=>setConfirmed(false),[proposed]);
  const [custom,setCustom]=useState<CustomDraft[]>([]),[newTag,setNewTag]=useState(''),[tagError,setTagError]=useState('');
  useEffect(()=>{setLoaded(null);setProposed(null);setDraft(empty());setNewGenre('');setCustom([]);setNewTag('');setTagError('');setError('');setBusy(false);setSaved(null);return()=>{pending.current?.abort();pending.current=null;};},[id]);
  async function run(preview:boolean){
    pending.current?.abort();const c=new AbortController();pending.current=c;setError('');setProposed(null);setSaved(null);setBusy(true);
    try{
      const query=new URLSearchParams({id});
      let result:Result;
      if(preview&&loaded){
        const changes:Partial<Values>={};
        for(const field of fields){
          if(draft[field]!==loaded.before[field].join('\n'))changes[field]=draft[field].split('\n').filter(s=>s.trim());
        }
        const original=new Map(loaded.beforeCustom.map(tag=>[tag.name,tag.values]));
        const current=new Map(custom.map(tag=>[tag.name,lines(tag.value)]));
        const customChanges:CustomTag[]=[];
        for(const [name,values] of current)if(JSON.stringify(values)!==JSON.stringify(original.get(name)??[]))customChanges.push({name,values});
        for(const name of original.keys())if(!current.has(name))customChanges.push({name,values:[]});
        if(!Object.keys(changes).length&&!customChanges.length)throw Error('Change at least one field to preview.');
        result=await request<Result>('metadata/tags/preview?'+query,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:loaded.revision,changes,customChanges}),signal:c.signal});
        if(!c.signal.aborted&&result.id===id)setProposed(result);
      }else{
        setLoaded(null);result=await request<Result>('metadata/tags?'+query,{signal:c.signal});
        if(!c.signal.aborted&&result.id===id){setLoaded(result);setDraft(Object.fromEntries(fields.map(f=>[f,result.before[f].join('\n')])) as Record<Field,string>);setCustom(result.beforeCustom.map(tag=>({name:tag.name,value:tag.values.join('\n')})));setNewTag('');setTagError('');}
      }
    }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Unable to preview tags.');}
    finally{if(!c.signal.aborted)setBusy(false);}
  }
  async function save(){
    if(!confirmed||!proposed?.token||busy)return;
    const token=proposed.token;
    setBusy(true);setError('');setConfirmed(false);setProposed(null);
    try{
      const result=await request<SaveResult>('metadata/tags/apply?'+new URLSearchParams({id}),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,confirm:true,rescan})});
      setSaved(result);setLoaded(null);
    }catch(e){setError((e instanceof Error?e.message:'Save outcome unknown.')+' Check the backup journal before retrying.');setLoaded(null);}
    finally{setBusy(false);}
  }
  function appendGenre(){
    const value=newGenre.trim();if(!value||/[\x00-\x1f\x7f]/.test(value))return;
    setDraft(d=>{const current=d.genres.split('\n').filter(x=>x.trim());return current.some(x=>x.trim().toLowerCase()===value.toLowerCase())?d:{...d,genres:[...current,value].join('\n')};});
    setNewGenre('');setProposed(null);
  }
  function addCustom(){
    try{
      const name=customName(newTag.trim());
      if(custom.some(tag=>tag.name===name))throw Error('This tag already exists.');
      if(custom.length>=64)throw Error('Too many editable custom tags.');
      setCustom(tags=>[...tags,{name,value:''}]);setNewTag('');setTagError('');setProposed(null);
    }catch(e){setTagError(e instanceof Error?e.message:'Invalid tag name.');}
  }
  const renderField=(field:Field)=><label key={field}>{labels[field]}<textarea aria-label={labels[field]} placeholder={field==='trackNumber'||field==='discNumber'?'e.g. 3/12':undefined} value={draft[field]} disabled={busy} maxLength={4096} rows={field==='genres'?3:1} onChange={e=>{setDraft(d=>({...d,[field]:e.target.value}));setProposed(null);}}/></label>;
  const customDiff=proposed?[...new Set([...proposed.beforeCustom.map(t=>t.name),...proposed.afterCustom.map(t=>t.name)])].map(name=>({name,before:proposed.beforeCustom.find(t=>t.name===name)?.values??[],after:proposed.afterCustom.find(t=>t.name===name)?.values??[]})).filter(t=>JSON.stringify(t.before)!==JSON.stringify(t.after)):[];
  return <div className="tag-preview-panel">
    <p>Read tags and verify proposed changes on a temporary copy. No library file changes until a confirmed save.</p>
    <button disabled={busy} onClick={()=>void run(false)}>{loaded?'Reload embedded tags':'Load embedded tags'}</button>
    {loaded?.id===id&&<form className="tag-preview-form" onSubmit={e=>{e.preventDefault();void run(true);}}>
      <small>One value per line. To add a genre, keep the existing values and add another line.</small>
      {coreFields.map(renderField)}
      <details className="tag-extra-fields"><summary>More standard tags</summary><div>{fields.filter(f=>!coreFields.includes(f)).map(renderField)}</div></details>
      <div className="tag-add-genre"><label>Add genre<input aria-label="Add genre" value={newGenre} maxLength={160} disabled={busy} onChange={e=>setNewGenre(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();appendGenre();}}}/></label><button type="button" disabled={busy||!newGenre.trim()} onClick={appendGenre}>Add genre</button></div>
      <section className="tag-custom-fields" aria-label="Custom tags">
        <h2>Custom tags</h2><small>Add a named text tag for metadata such as mood, label or catalog number. Some fields require Navidrome custom-tag configuration before they appear in its library.</small>
        {loaded.customOmitted>0&&<p>{loaded.customOmitted} ambiguous, binary or oversized custom tag(s) are preserved but not editable.</p>}
        {custom.map(tag=><div className="tag-custom-row" key={tag.name}><label>{tag.name}<textarea aria-label={'Custom tag '+tag.name} value={tag.value} maxLength={4096} rows={2} disabled={busy} onChange={e=>{setCustom(rows=>rows.map(t=>t.name===tag.name?{...t,value:e.target.value}:t));setProposed(null);}}/></label><button type="button" disabled={busy} aria-label={'Remove custom tag '+tag.name} onClick={()=>{setCustom(rows=>rows.filter(t=>t.name!==tag.name));setProposed(null);}}>Remove</button></div>)}
        <div className="tag-add-genre"><label>Tag name<input aria-label="Tag name" value={newTag} maxLength={64} list="custom-tag-names" disabled={busy} onChange={e=>{setNewTag(e.target.value);setTagError('');}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addCustom();}}}/></label><datalist id="custom-tag-names">{['MOOD','LABEL','ISRC','BARCODE','CATALOGNUMBER','LANGUAGE','MUSICBRAINZ_TRACKID'].map(name=><option value={name} key={name}/>)}</datalist><button type="button" disabled={busy||!newTag.trim()} onClick={addCustom}>Add tag</button></div>
        {tagError&&<p className="error" role="alert">{tagError}</p>}
      </section>
      <button className="primary" disabled={busy}>Verify proposed tags</button>
    </form>}
    {busy&&<p role="status">Checking tags or saving… Do not close during a save.</p>}
    {saved&&<p role="status">Saved and verified. Backup transaction: {saved.transaction}. {saved.rescanRequested?'Navidrome rescan requested.':'Rescan not requested or unavailable; scan Navidrome before reloading.'}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {proposed?.id===id&&proposed.verified&&<div role="status"><p>Proposal verified. Media data and unrelated readable tags are unchanged. No library file was written.</p>
      <dl>{fields.filter(f=>JSON.stringify(proposed.before[f])!==JSON.stringify(proposed.after[f])).map(f=><div key={f}><dt>{labels[f]}</dt><dd>{proposed.before[f].join(', ')||'(empty)'} → {proposed.after[f].join(', ')||'(empty)'}</dd></div>)}{customDiff.map(t=><div key={t.name}><dt>{t.name}</dt><dd>{t.before.join(', ')||'(empty)'} → {t.after.join(', ')||'(empty)'}</dd></div>)}</dl>
      <small>Temporary copy: {proposed.proposalSize.toLocaleString()} bytes. {!proposed.token&&'Applying changes is not enabled for this proposal.'}</small>
      {proposed.token&&<section aria-label="Save to music file"><p>The original is backed up and the replacement verified. Stop other tag editors first.</p><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I confirm writing these tags to the original music file.</label><label><input type="checkbox" checked={rescan} disabled={busy} onChange={e=>setRescan(e.target.checked)}/> Request Navidrome rescan after save</label><button className="primary" type="button" disabled={!confirmed||busy} onClick={()=>void save()}>Save to music file</button></section>}</div>}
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
