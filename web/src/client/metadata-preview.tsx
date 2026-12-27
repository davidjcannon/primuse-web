// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect,useRef,useState} from 'react';
import {request} from './api.ts';

type Preview={id:string;reportedPath:string;mappedPath:string;relativePath:string;size:number;extension:string;readOnly:boolean};
export function MetadataPreview({id}:{id:string}){
  const [available,setAvailable]=useState(false),[preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{const controller=new AbortController();request<{available:boolean}>('metadata/status',{signal:controller.signal}).then(x=>{if(!controller.signal.aborted)setAvailable(x.available);}).catch(()=>{});return()=>controller.abort();},[]);
  useEffect(()=>{setPreview(null);setError('');setBusy(false);return()=>{pending.current?.abort();pending.current=null;};},[id]);
  async function check(){
    pending.current?.abort();const controller=new AbortController();pending.current=controller;
    setBusy(true);setPreview(null);setError('');
    try{const data=await request<Preview>('metadata/preview?'+new URLSearchParams({id}),{signal:controller.signal});if(!controller.signal.aborted&&data.id===id)setPreview(data);}
    catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Unable to validate mapping.');}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  if(!available)return null;
  return <details className="metadata-preview"><summary>Metadata file mapping</summary>
    <p>Read-only: check whether the reported path matches a mounted file. Audio tags will not change.</p>
    <button disabled={busy} onClick={()=>void check()}>{busy?'Checking…':'Check file mapping'}</button>
    {error&&<p role="alert" className="error">{error}</p>}
    {preview?.id===id&&<div role="status"><p>Path and file size match.</p><dl><dt>Navidrome path</dt><dd>{preview.reportedPath}</dd><dt>Mapped container path</dt><dd>{preview.mappedPath}</dd><dt>File size</dt><dd>{preview.size.toLocaleString()} bytes</dd></dl><small>File contents and embedded tags have not been verified.</small></div>}
  </details>;
}
