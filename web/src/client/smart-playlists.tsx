// SPDX-License-Identifier: AGPL-3.0-only
import {useState} from 'react';
import {compile,fields,filename,initialDraft,newRule,options,sortFields,type Draft,type Field,type Rule} from '../core/smart-playlists.ts';
const names:Record<string,string>={title:'Title',artist:'Artist',album:'Album',genre:'Genre',year:'Year',playCount:'Play count',rating:'Rating',loved:'Favorite',dateAdded:'Date added',lastPlayed:'Last played',playlist:'Playlist ID',random:'Random'};
const labels:Record<string,string>={is:'Is',isNot:'Is not',contains:'Contains',notContains:'Does not contain',startsWith:'Starts with',endsWith:'Ends with',gt:'Greater than',lt:'Less than',inTheLast:'In the last (days)',notInTheLast:'Not in the last (days)',inPlaylist:'In playlist',notInPlaylist:'Not in playlist'};
export function SmartPlaylists(){
 const [draft,setDraft]=useState(initialDraft);
 const update=(patch:Partial<Draft>)=>setDraft(d=>({...d,...patch}));
 const rule=(i:number,patch:Partial<Rule>)=>setDraft(d=>({...d,rules:d.rules.map((r,j)=>j===i?{...r,...patch}:r)}));
 let preview='',error='';
 try{preview=JSON.stringify(compile(draft),null,2)+'\n';}catch(e){error=e instanceof Error?e.message:'Invalid rules';}
 function download(){
  if(!preview)return;
  const url=URL.createObjectURL(new Blob([preview],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=filename(draft.name);a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <details className="smart-editor"><summary>Smart playlist builder</summary>
  <p>Create a Navidrome rule file. Download it, place it in your configured playlist folder, then scan your library. Navidrome calculates the matching tracks; this preview shows the rules, not song results.</p>
  <div className="smart-settings">
   <label>Smart playlist name<input value={draft.name} maxLength={160} onChange={e=>update({name:e.target.value})}/></label>
   <label>Match<select value={draft.match} onChange={e=>update({match:e.target.value as Draft['match']})}><option value="all">All rules</option><option value="any">Any rule</option></select></label>
  </div>
  {draft.rules.map((r,i)=><div className="smart-rule" key={i}>
   <label>Field {i+1}<select value={r.field} onChange={e=>rule(i,newRule(e.target.value as Field))}>{Object.keys(fields).map(f=><option value={f} key={f}>{names[f]}</option>)}</select></label>
   <label>Condition {i+1}<select value={r.operator} onChange={e=>rule(i,{operator:e.target.value})}>{options(r.field).map(o=><option key={o} value={o}>{labels[o]}</option>)}</select></label>
   <label>Value {i+1}{r.field==='loved'?<select value={r.value} onChange={e=>rule(i,{value:e.target.value})}><option value="true">Yes</option><option value="false">No</option></select>:<input value={r.value} maxLength={256} inputMode={['number','days'].includes(fields[r.field])?'numeric':'text'} onChange={e=>rule(i,{value:e.target.value})}/>}</label>
   <button aria-label={'Remove rule '+(i+1)} disabled={draft.rules.length===1} onClick={()=>update({rules:draft.rules.filter((_,j)=>j!==i)})}>Remove</button>
  </div>)}
  <button disabled={draft.rules.length>=20} onClick={()=>update({rules:[...draft.rules,newRule()]})}>Add rule</button>
  <div className="smart-settings">
   <label>Sort by<select value={draft.sort} onChange={e=>update({sort:e.target.value})}>{sortFields.map(f=><option value={f} key={f}>{names[f]}</option>)}</select></label>
   <label>Order<select value={draft.order} onChange={e=>update({order:e.target.value as Draft['order']})}><option value="asc">Ascending</option><option value="desc">Descending</option></select></label>
   <label>Track limit<input inputMode="numeric" maxLength={4} value={draft.limit} onChange={e=>update({limit:e.target.value})}/></label>
  </div>
  {error?<p className="error">{error}</p>:<pre aria-label="Rule file preview">{preview}</pre>}
  <button className="primary" disabled={!preview} onClick={download}>Download .nsp</button>
 </details>;
}
