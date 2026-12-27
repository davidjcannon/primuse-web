// SPDX-License-Identifier: AGPL-3.0-only
import {useState,useEffect,type ReactNode} from 'react';
import {assignGroup,decodeGroups,emptyGroups,groupKey,moveGroup,removeGroup,saveGroup,type Groups} from './groups.ts';
type Playlist={id:string;name:string};
export function PlaylistGroups<T extends Playlist>({user,playlists,renderPlaylist}:{user:string;playlists:T[];renderPlaylist:(p:T)=>ReactNode}){
  const key=groupKey(user);
  const [loaded,setLoaded]=useState<{state:Groups;error:string}>(()=>read());
  const [name,setName]=useState(''),[editing,setEditing]=useState(''),[error,setError]=useState('');
  function read(){try{return {state:decodeGroups(localStorage.getItem(key)),error:''};}catch{return {state:emptyGroups(),error:'Saved groups are unavailable or invalid. Group changes are disabled to protect existing data.'};}}
  useEffect(()=>{const sync=(e:StorageEvent)=>{if(e.key===key||e.key===null)setLoaded(read());};window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync);},[key]);
  function update(change:(state:Groups)=>Groups){
    try{
      // Refresh immediately before each edit, retaining playlists not on the current page.
      const latest=read();if(latest.error)throw Error(latest.error);
      const state=change(latest.state);
      localStorage.setItem(key,JSON.stringify(state));setLoaded({state,error:''});setError('');return true;
    }catch(e){setError(e instanceof Error?e.message:'Could not save groups.');return false;}
  }
  const {state}=loaded;
  const disabled=!!loaded.error;
  const sections=[...state.groups,{id:'',name:'Ungrouped'}];
  return <section className="group-organizer" aria-label="Playlist groups">
    <div className="group-settings"><form className="playlist-form" onSubmit={e=>{e.preventDefault();const id=editing||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');if(update(s=>saveGroup(s,id,name))){setName('');setEditing('');}}}>
      <input aria-label="Group name" value={name} placeholder={editing?'Rename group':'New group name'} maxLength={80} onChange={e=>setName(e.target.value)} disabled={disabled}/>
      <button disabled={disabled||!name.trim()}>{editing?'Save group name':'Create group'}</button>{editing&&<button type="button" onClick={()=>{setEditing('');setName('');}}>Cancel</button>}
    </form><small>Groups are saved in this browser for your account. Only playlists on this page are shown.</small></div>
    {(error||loaded.error)&&<p className="error" role="alert">{error||loaded.error}</p>}
    {sections.map((group,i)=>{
      const items=playlists.filter(p=>(state.memberships[p.id]||'')===group.id);
      return <section key={group.id} className="group-section"><div className="group-heading"><h2>{group.name}</h2>{group.id&&<div className="group-actions">
        <button disabled={disabled||i===0} aria-label={'Move '+group.name+' up'} onClick={()=>update(s=>moveGroup(s,group.id,-1))}>↑</button>
        <button disabled={disabled||i===state.groups.length-1} aria-label={'Move '+group.name+' down'} onClick={()=>update(s=>moveGroup(s,group.id,1))}>↓</button>
        <button disabled={disabled} onClick={()=>{setEditing(group.id);setName(group.name);}}>Rename group</button>
        <button disabled={disabled} onClick={()=>{if(window.confirm('Remove this group? Its playlists will become ungrouped.')){if(update(s=>removeGroup(s,group.id))&&editing===group.id){setEditing('');setName('');}}}}>Remove group</button>
      </div>}</div>
      {items.length?<div className="playlist-list">{items.map(p=><div key={p.id} className="group-playlist">{renderPlaylist(p)}<label>Group <select aria-label={'Group for '+p.name} value={group.id} disabled={disabled} onChange={e=>update(s=>assignGroup(s,p.id,e.target.value))}><option value="">Ungrouped</option>{state.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label></div>)}</div>:<p className="empty-group">No playlists in this group on this page.</p>}</section>;
    })}
  </section>;
}
