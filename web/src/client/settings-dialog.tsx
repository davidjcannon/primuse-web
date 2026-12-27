// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect,useRef,useState} from 'react';
import {request} from './api.ts';
import {TvModeButton,type useTvMode} from './tv-mode.tsx';
import {decodePreferences,defaultPreferences,preferenceKey,type Preferences} from './preferences.ts';
import './settings.css';

function read(user:string){
 try{return {value:decodePreferences(localStorage.getItem(preferenceKey(user))),error:''};}
 catch{return {value:defaultPreferences(),error:'Saved appearance preferences are unavailable. Existing data was not changed.'};}
}
export function usePreferences(user:string){
 const [stored,setStored]=useState(()=>read(user));
 useEffect(()=>{
  setStored(read(user));
  const sync=(e:StorageEvent)=>{if(e.key===null||e.key===preferenceKey(user))setStored(read(user));};
  window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync);
 },[user]);
 function save(density:Preferences['density']){
  const latest=read(user);
  if(latest.error){setStored(latest);return;}
  try{const value=decodePreferences(JSON.stringify({density}));localStorage.setItem(preferenceKey(user),JSON.stringify(value));setStored({value,error:''});}
  catch{setStored({value:latest.value,error:'Unable to save appearance preferences.'});}
 }
 return {...stored,save};
}
type Status={source:'Navidrome';deployment:'desktop'|'hosted';metadataConfigured:boolean;metadataWriteConfigured?:boolean;motionConfigured:boolean};
type Props={user:string;tv:ReturnType<typeof useTvMode>;preferences:ReturnType<typeof usePreferences>;scrobble:boolean;setScrobble:(value:boolean)=>void;offsetsEnabled:boolean;offsetsError:string;setOffsetsEnabled:(value:boolean)=>void;volume:number;setVolume:(value:number)=>void;onClose:()=>void};
export function SettingsDialog({user,tv,preferences,scrobble,setScrobble,offsetsEnabled,offsetsError,setOffsetsEnabled,volume,setVolume,onClose}:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 const pending=useRef<AbortController|null>(null);
 const [status,setStatus]=useState<Status|null>(null),[statusError,setStatusError]=useState('');
 const [test,setTest]=useState(''),[busy,setBusy]=useState(false),[offsetMessage,setOffsetMessage]=useState('');
 useEffect(()=>{
   const modal=dialog.current;modal?.showModal();
   const controller=new AbortController();
   request<Status>('settings/status',{signal:controller.signal}).then(data=>{if(!controller.signal.aborted)setStatus(data);}).catch(()=>{if(!controller.signal.aborted)setStatusError('Connection details unavailable.');});
   return()=>{controller.abort();pending.current?.abort();modal?.close();};
 },[]);
 async function testConnection(){
   if(busy)return;const controller=new AbortController();pending.current=controller;setBusy(true);setTest('');
   try{await request<{connected:boolean}>('settings/test',{signal:controller.signal});if(!controller.signal.aborted)setTest('Connected to Navidrome successfully.');}
   catch{if(!controller.signal.aborted)setTest('Could not reach Navidrome with the current sign-in. Check the server address, network and account.');}
   finally{if(!controller.signal.aborted)setBusy(false);}
 }
 return <dialog ref={dialog} className="settings-dialog" aria-label="Settings" onCancel={e=>{e.preventDefault();onClose();}}>
  <header><h1>Settings</h1><button data-tv-back onClick={onClose} aria-label="Close settings">Close ×</button></header>
  <div className="settings-body">
   <section aria-labelledby="settings-connection"><h2 id="settings-connection">Connection</h2>
    <div className="settings-row"><div><strong>Navidrome</strong><small>Signed in as {user}</small></div><button disabled={busy} onClick={()=>void testConnection()}>{busy?'Testing…':'Test connection'}</button></div>
    {test&&<p role="status">{test}</p>}
    {statusError&&<p role="alert" className="error">{statusError}</p>}
    {status&&<p className="settings-note">{status.deployment==='desktop'?'To change the server address, close Primuse Web and run Configure Primuse Web.cmd.':'The server address is managed by your deployment configuration.'}</p>}
   </section>
   <section aria-labelledby="settings-appearance"><h2 id="settings-appearance">Appearance</h2>
    <label className="settings-row"><div><strong>Library density</strong><small>Saved in this browser for your account.</small></div><select disabled={!!preferences.error} value={preferences.value.density} onChange={e=>preferences.save(e.target.value as Preferences['density'])}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label>
    {preferences.error&&<p className="error" role="alert">{preferences.error}</p>}
    <div className="settings-row"><div><strong>TV remote navigation</strong><small>Directional keys and larger controls.</small></div><TvModeButton {...tv}/></div>
   </section>
   <section aria-labelledby="settings-playback"><h2 id="settings-playback">Playback</h2>
    <label className="settings-row"><div><strong>Volume</strong><small>Current playback session.</small></div><input type="range" aria-label="Settings volume" min={0} max={1} step={0.01} value={volume} onChange={e=>setVolume(Number(e.target.value))}/><span>{Math.round(volume*100)}%</span></label>
    <label className="settings-row"><div><strong>Apply saved offsets</strong><small>Starts and stops apply on the next track start.</small></div><input type="checkbox" checked={offsetsEnabled} disabled={!!offsetsError} onChange={e=>{try{setOffsetsEnabled(e.target.checked);setOffsetMessage('Applies on the next track start.');}catch(error){setOffsetMessage(error instanceof Error?error.message:'Unable to save setting.');}}}/></label>
    {(offsetsError||offsetMessage)&&<p role="status">{offsetsError||offsetMessage}</p>}
    <label className="settings-row"><div><strong>Scrobble listens</strong><small>Opt in for this sign-in only. Submissions go to Navidrome.</small></div><input type="checkbox" checked={scrobble} onChange={e=>setScrobble(e.target.checked)}/></label>
   </section>
   <section aria-labelledby="settings-library"><h2 id="settings-library">Library and integrations</h2>
    <div className="settings-row"><div><strong>Music file access</strong><small>Optional mapping for the files Navidrome indexes.</small></div><span>{status?status.metadataWriteConfigured?'Experimental Linux saving configured':status.metadataConfigured?'Preview configured':'Not configured':'Unknown'}</span></div>
    {status?.deployment==='desktop'&&<p className="settings-note">Use Configure Music Files.cmd to set or disable the music path mapping, then restart Primuse Web. Use Tags beside a track to preview embedded metadata. Python 3 and Mutagen are required.</p>}
    <div className="settings-row"><div><strong>Motion artwork</strong><small>Enable per track in Now Playing when a bridge is configured.</small></div><span>{status?status.motionConfigured?'Bridge configured':'Not configured':'Unknown'}</span></div>
   </section>
  </div>
 </dialog>;
}
