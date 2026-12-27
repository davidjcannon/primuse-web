// SPDX-License-Identifier: AGPL-3.0-only
import {useState,useRef,useEffect,useCallback,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import type {album} from '../server/catalog.ts';
import {ApiError,request,mediaURL} from './api.ts';
import {emptyQueue,enqueue,playFrom,remove,select,MAX_QUEUE,type Song,type Queue} from './queue.ts';
import {newListening,resetSample,sample,type Listening} from './listening.ts';
import './style.css';
import {NowPlaying} from './now-playing.tsx';
import {OffsetSettings,useOffsets} from './offset-settings.tsx';
import {initialPosition,newPlaybackOffset,offsetDiscontinuity,shouldStop} from './offsets.ts';
import {PlaylistGroups} from './playlist-groups.tsx';
import {SmartPlaylists} from './smart-playlists.tsx';
import {TvModeButton,useTvMode} from './tv-mode.tsx';
import {SettingsDialog,usePreferences} from './settings-dialog.tsx';
import {TagEditorDialog} from './tag-preview.tsx';

type Album=ReturnType<typeof album>;
type Playlist={id:string;name:string;owner:string;songCount:number;coverArt:string;editable:boolean};
type Page={kind:'albums'}|{kind:'search';query:string}|{kind:'album';id:string}|{kind:'playlists'}|{kind:'playlist';id:string}|{kind:'favorites'};
type Results={albums:Album[];songs:Song[];title:string;hasMore:boolean;playlists?:Playlist[];playlist?:Playlist};
const PAGE=30;
const time=(seconds:number)=>Number.isFinite(seconds)?Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0'):'0:00';

function Cover({id,className=''}:{id:string;className?:string}){
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[id]);
  return <div className={'cover '+className}>{id&&!failed?<img src={mediaURL('cover',id)} alt="" loading="lazy" onError={()=>setFailed(true)}/>:<span aria-hidden="true">♪</span>}</div>;
}
function App(){
  const tv=useTvMode();
  const [user,setUser]=useState<string|null|undefined>(undefined);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{request<{username:string}>('session').then(x=>setUser(x.username)).catch(e=>{setUser(null);if(!(e instanceof ApiError&&e.status===401))setError('Unable to reach the server.');});},[]);
  async function login(e:FormEvent<HTMLFormElement>){
    e.preventDefault(); const form=e.currentTarget, values=new FormData(form);
    setBusy(true);setError('');
    try{const data=await request<{username:string}>('login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:values.get('username'),password:values.get('password')})});form.reset();setUser(data.username);}
    catch(e){setError(e instanceof Error?e.message:'Sign in failed');}
    finally{setBusy(false);}
  }
  if(user===undefined)return <main className="login"><p>Connecting to your library…</p></main>;
  if(!user)return <main className="login"><form onSubmit={login} className="login-card"><Brand/><h1>Your music, on the web.</h1><p>Sign in with your Navidrome account.</p><label>Username<input name="username" autoComplete="username" required maxLength={256}/></label><label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={1024}/></label>{error&&<p role="alert" className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in'}</button><TvModeButton {...tv}/><Legal/></form></main>;
  return <Library user={user} tv={tv} onSignOut={()=>{setUser(null);setError('');}}/>;
}
function Brand(){return <div className="brand"><span className="mark" aria-hidden="true">≋</span><span>Primuse<span className="brand-sub"> WEB</span></span></div>;}
function Legal(){return <small className="legal">Independent web port · <a href="https://github.com/davidjcannon/primuse-web/tree/web-development/web" target="_blank" rel="noreferrer">Source</a> · <a href="https://github.com/davidjcannon/primuse-web/blob/web-development/LICENSE" target="_blank" rel="noreferrer">AGPL-3.0</a> · No warranty</small>;}
function Library({user,onSignOut,tv}:{user:string;onSignOut:()=>void;tv:ReturnType<typeof useTvMode>}){
  const [page,setPage]=useState<Page>({kind:'albums'});
  const [offset,setOffset]=useState(0),[query,setQuery]=useState('');
  const [result,setResult]=useState<Results|null>(null);
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[reload,setReload]=useState(0);
  const [queue,setQueue]=useState<Queue>(emptyQueue),[queueOpen,setQueueOpen]=useState(false);
  const [nowOpen,setNowOpen]=useState(false);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [tagEditor,setTagEditor]=useState<Song|null>(null);
  const [tagAvailable,setTagAvailable]=useState(false);
  useEffect(()=>{const controller=new AbortController();request<{available:boolean}>('metadata/tags/status',{signal:controller.signal}).then(x=>{if(!controller.signal.aborted)setTagAvailable(x.available);}).catch(()=>{});return()=>controller.abort();},[]);
  const preferences=usePreferences(user);
  const offsets=useOffsets(user);
  const playbackOffset=useRef(newPlaybackOffset(null));
  const [playing,setPlaying]=useState(false),[position,setPosition]=useState(0),[duration,setDuration]=useState(0),[volume,setVolume]=useState(0.8),[notice,setNotice]=useState('');
  const audio=useRef<HTMLAudioElement>(null), active=useRef<Queue>(emptyQueue),playGeneration=useRef(0);
  const current=queue.tracks[queue.index];
  const [writeBusy,setWriteBusy]=useState(false),[playlistName,setPlaylistName]=useState(''),[addSong,setAddSong]=useState<Song|null>(null),[targets,setTargets]=useState<Playlist[]>([]),[selectedTarget,setSelectedTarget]=useState(''),[targetOffset,setTargetOffset]=useState(0),[targetMore,setTargetMore]=useState(false);
  const [scrobbleEnabled,setScrobbleEnabled]=useState(false);
  const listening=useRef<Listening|null>(null);
  const scrobbleRef=useRef(false);
  const post=<T,>(path:string,body:unknown)=>request<T>(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const receipt=(el:HTMLAudioElement)=>{
    const state=listening.current;
    if(!scrobbleRef.current||!state||el.paused||el.seeking||el.readyState<2)return;
    if(sample(state,el.currentTime,performance.now(),el.duration,el.playbackRate)){
      void post<{status:string}>('scrobble',{id:state.id,playId:state.playId,time:state.startedAt}).then(x=>{if(x.status==='uncertain')setNotice('Scrobble could not be confirmed; it will not be retried automatically.');}).catch(()=>setNotice('Scrobble could not be confirmed; it will not be retried automatically.'));
    }
  };
  function setScrobble(value:boolean){scrobbleRef.current=value;setScrobbleEnabled(value);if(!value)listening.current=null;}
  function beginListening(){
    const song=active.current.tracks[active.current.index];
    if(scrobbleRef.current&&song&&!listening.current){
      // getRandomValues works on local HTTP too, unlike secure-context randomUUID.
      const bytes=crypto.getRandomValues(new Uint8Array(16));const h=[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');
      listening.current=newListening(song.id,h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20),Date.now());
    }
    if(listening.current)resetSample(listening.current);
  }
  async function favorite(song:Song){
    if(writeBusy)return;setWriteBusy(true);
    try{const {song:updated}=await post<{song:Song}>('favorite',{id:song.id,starred:!song.starred});
      setResult(r=>r?{...r,songs:page.kind==='favorites'&&!updated.starred?r.songs.filter(s=>s.id!==updated.id):r.songs.map(s=>s.id===updated.id?updated:s)}:r);
      const q={...active.current,tracks:active.current.tracks.map(s=>s.id===updated.id?updated:s)};changeQueue(q);
    }catch(e){setNotice(e instanceof Error?e.message:'Favorite change failed');}finally{setWriteBusy(false);}
  }
  async function savePlaylist(e:FormEvent){
    e.preventDefault();if(writeBusy||!playlistName.trim())return;setWriteBusy(true);
    try{const p=result?.playlist;if(page.kind==='playlist'&&p)await post('playlists/rename',{id:p.id,originalName:p.name,name:playlistName});else await post('playlists/create',{name:playlistName});
      setPlaylistName('');setReload(x=>x+1);
    }catch(e){setNotice(e instanceof Error?e.message:'Playlist change failed');}finally{setWriteBusy(false);}
  }
  async function loadTargets(song:Song,offset=0){
    setAddSong(song);setTargets([]);setSelectedTarget('');setTargetOffset(offset);setTargetMore(false);
    try{const data=await request<{playlists:Playlist[];hasMore:boolean}>('playlists?offset='+offset+'&limit=100');setTargets(data.playlists.filter(p=>p.editable));setTargetMore(data.hasMore);}
    catch(e){setNotice(e instanceof Error?e.message:'Unable to load playlists');}
  }
  async function confirmAddition(){
    if(!addSong||!selectedTarget||writeBusy)return;
    setWriteBusy(true);
    try{const data=await post<{alreadyPresent:boolean}>('playlists/add',{id:selectedTarget,songId:addSong.id});setNotice(data.alreadyPresent?'Song already belongs to this playlist.':'Added to playlist.');setAddSong(null);if(page.kind==='playlist'&&page.id===selectedTarget)setReload(x=>x+1);}
    catch(e){setNotice(e instanceof Error?e.message:'Unable to add song');}finally{setWriteBusy(false);}
  }
  useEffect(()=>{if(audio.current)audio.current.volume=0.8;},[]);
  const navigate=(next:Page)=>{setOffset(0);setPage(next);setPlaylistName('');};
  useEffect(()=>{
    const controller=new AbortController();let alive=true;
    setLoading(true);setError('');setResult(null);
    const run=async()=>{
      const params=new URLSearchParams({offset:String(offset),limit:String(PAGE)});
      let next:Results;
      if(page.kind==='albums'){const res=await request<{albums:Album[];hasMore:boolean}>('albums?'+params,{signal:controller.signal});next={...res,songs:[],title:'Recently added'};}
      else if(page.kind==='search'){params.set('q',page.query);const res=await request<{songs:Song[];hasMore:boolean}>('search?'+params,{signal:controller.signal});next={...res,albums:[],title:'Results for “'+page.query+'”'};}
      else if(page.kind==='favorites'){const res=await request<{songs:Song[];hasMore:boolean}>('favorites?'+params,{signal:controller.signal});next={...res,albums:[],title:'Favorite songs'};}
      else if(page.kind==='playlists'){const res=await request<{playlists:Playlist[];hasMore:boolean}>('playlists?'+params,{signal:controller.signal});next={...res,albums:[],songs:[],title:'Playlists'};}
      else if(page.kind==='playlist'){const res=await request<{playlist:Playlist;songs:Song[];truncated:boolean}>('playlist?'+new URLSearchParams({id:page.id}),{signal:controller.signal});next={albums:[],songs:res.songs,title:res.playlist.name,playlist:res.playlist,hasMore:false};if(res.truncated&&alive)setError('This playlist was capped at 5,000 tracks.');}
      else{const res=await request<{album:Album;songs:Song[];truncated:boolean}>('album?'+new URLSearchParams({id:page.id}),{signal:controller.signal});next={albums:[],songs:res.songs,title:res.album.title||'Album',hasMore:false};if(res.truncated&&alive)setError('This album was capped at 5,000 tracks.');}
      if(alive)setResult(next);
    };
    run().catch(e=>{if(alive){if(e instanceof ApiError&&e.status===401)onSignOut();else setError(e instanceof Error?e.message:'Could not load library');}}).finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;controller.abort();};
  },[page,offset,reload]); // onSignOut is an inline callback; navigation owns request lifetime.
  const play=useCallback((next:Queue)=>{
    const song=next.tracks[next.index],el=audio.current;if(!song||!el)return;
    const generation=++playGeneration.current;listening.current=null;
    const prefs=offsets.current.current;
    playbackOffset.current=newPlaybackOffset(prefs.enabled?prefs.tracks[song.id]??null:null);
    active.current=next;setQueue(next);setNotice('');setPosition(0);setDuration(0);
    el.src=mediaURL('stream',song.id);el.load();
    void el.play().catch(e=>{if(generation===playGeneration.current && e?.name!=='AbortError')setNotice('Playback could not start. Press Play to retry.');});
  },[]);
  function changeQueue(next:Queue){active.current=next;setQueue(next);}
  function add(songs:Song[]){const previous=active.current;const next=enqueue(previous,songs);changeQueue(next);setNotice(next.tracks.length-previous.tracks.length<songs.length?'Queue reached its 500-track limit.':'Added to queue.');}
  function skip(delta:number){const next=select(active.current,active.current.index+delta);if(next!==active.current)play(next);}
  function seekManually(seconds:number){
    const el=audio.current;
    if(!el||!Number.isFinite(el.duration)||el.duration<=0||!Number.isFinite(seconds))return;
    offsetDiscontinuity(playbackOffset.current,true);
    if(listening.current)resetSample(listening.current);
    const target=Math.max(0,Math.min(el.duration,seconds));
    try{el.currentTime=target;setPosition(target);}catch{setNotice('Unable to seek this track.');}
  }
  function applyInitialOffset(el:HTMLAudioElement){
    const start=initialPosition(playbackOffset.current,el.duration);
    if(start===null)return;
    try{el.currentTime=start;setPosition(start);}catch{setNotice('Unable to apply the saved start time.');}
  }
  function handleTime(el:HTMLAudioElement){
    setPosition(el.currentTime);receipt(el);
    if(shouldStop(playbackOffset.current,el.currentTime,el.duration,!el.paused&&el.readyState>=2,el.seeking)){
      const next=select(active.current,active.current.index+1);
      if(next!==active.current)play(next);else{el.pause();setPlaying(false);}
    }
  }
  function toggle(){const el=audio.current;if(!el)return;if(active.current.index<0&&active.current.tracks.length){play(select(active.current,0));return;}if(el.paused){void el.play().catch(()=>setNotice('Unable to play this file.'));}else el.pause();}
  async function logout(){try{await request('logout',{method:'POST'});audio.current?.pause();onSignOut();}catch{setNotice('Sign out failed. Try again.');}}
  function search(e:FormEvent){e.preventDefault();if(query.trim())navigate({kind:'search',query:query.trim()});}
  function updateVolume(value:number){setVolume(value);if(audio.current)audio.current.volume=value;}
  return <div className="app" data-density={preferences.value.density}><aside className="sidebar"><Brand/><nav><button className={page.kind==='albums'||page.kind==='album'?'selected':''} onClick={()=>navigate({kind:'albums'})}>▦ <span>Albums</span></button><button className={page.kind==='playlists'||page.kind==='playlist'?'selected':''} onClick={()=>navigate({kind:'playlists'})}>☷ <span>Playlists</span></button><button className={page.kind==='favorites'?'selected':''} onClick={()=>navigate({kind:'favorites'})}>♡ <span>Favorites</span></button><button className={queueOpen?'selected':''} onClick={()=>setQueueOpen(!queueOpen)}>☷ <span>Queue</span> <small>{queue.tracks.length||''}</small></button></nav><div className="account"><span>{user}</span><button onClick={()=>setSettingsOpen(true)}>Settings</button><button onClick={logout}>Sign out</button><Legal/></div></aside>
  <div className="main"><header><form className="search" onSubmit={search}><label className="sr-only" htmlFor="search">Search tracks</label><input id="search" value={query} maxLength={512} onChange={e=>setQuery(e.target.value)} placeholder="Search your tracks"/><button type="submit" aria-label="Search">Search</button></form></header>
  <main className="content"><div className="heading">{(page.kind==='album'||page.kind==='playlist')&&<button data-tv-back onClick={()=>navigate({kind:page.kind==='playlist'?'playlists':'albums'})}>← Back</button>}<h1>{result?.title??(page.kind==='albums'?'Recently added':page.kind==='search'?'Search':'Album')}</h1>{result?.songs.length&&(page.kind==='album'||page.kind==='playlist')?<button className="primary" onClick={()=>play(playFrom(result.songs,0))}>▶ Play all</button>:null}</div>
  {loading&&<p role="status">Loading…</p>}{error&&<div className="error" role="alert">{error} <button onClick={()=>setReload(x=>x+1)}>Retry</button></div>}
  {result&&<>{(page.kind==='playlists'||(page.kind==='playlist'&&result.playlist?.editable))&&<form className="playlist-form" onSubmit={savePlaylist}><input aria-label={page.kind==='playlist'?'New playlist name':'Playlist name'} placeholder={page.kind==='playlist'?'Rename playlist':'New playlist name'} value={playlistName} onChange={e=>setPlaylistName(e.target.value)} maxLength={160}/><button disabled={writeBusy||!playlistName.trim()}>{page.kind==='playlist'?'Rename':'Create playlist'}</button></form>}
  {page.kind==='playlists'&&<SmartPlaylists/>}
  {result.playlists&&<PlaylistGroups user={user} playlists={result.playlists} renderPlaylist={p=><button className="playlist-item" key={p.id} onClick={()=>navigate({kind:'playlist',id:p.id})}><Cover id={p.coverArt}/><span><strong>{p.name}</strong><small>{p.songCount} songs · {p.editable?'Editable':'Read-only'}</small></span></button>}/>}
  {result.albums.length>0&&<div className="album-grid">{result.albums.map(a=><button key={a.id} className="album-card" onClick={()=>navigate({kind:'album',id:a.id})}><Cover id={a.coverArt}/><strong>{a.title||'Untitled'}</strong><span>{a.artist||'Unknown artist'}</span></button>)}</div>}
  {result.songs.length>0&&<div className="tracks">{result.songs.map((s,i)=><div className={'track '+(s.id===current?.id?'active':'')} key={s.id+'-'+i}><button className="track-play" onClick={()=>play(playFrom(result.songs,i))} aria-label={'Play '+s.title}><Cover id={s.coverArt}/><span><strong>{s.title}</strong><small>{s.artist} {page.kind==='search'&&s.album?' · '+s.album:''}</small></span></button><span className="track-duration">{time(s.duration)}</span>{tagAvailable&&<button className="tag-track-button" aria-label={'Edit tags for '+s.title} onClick={()=>setTagEditor(s)}>Tags</button>}<button className="icon-button" disabled={writeBusy} aria-label={(s.starred?'Unfavorite ':'Favorite ')+s.title} aria-pressed={s.starred} onClick={()=>void favorite(s)}>{s.starred?'♥':'♡'}</button><button className="icon-button" aria-label={'Add '+s.title+' to playlist'} onClick={()=>void loadTargets(s)}>≡＋</button><button className="icon-button" aria-label={'Add '+s.title+' to queue'} onClick={()=>add([s])}>＋</button></div>)}</div>}
  {!result.albums.length&&!result.songs.length&&!result.playlists?.length&&!error&&<p>No results found.</p>}
  {page.kind!=='album'&&page.kind!=='playlist'&&<div className="pagination"><button disabled={offset===0} onClick={()=>setOffset(x=>Math.max(0,x-PAGE))}>Previous</button><span>Page {offset/PAGE+1}</span><button disabled={!result.hasMore} onClick={()=>setOffset(x=>x+PAGE)}>Next</button></div>}</>}
  </main></div>
  {queueOpen&&<aside className="queue"><div className="heading"><h2>Queue</h2><button onClick={()=>setQueueOpen(false)} aria-label="Close queue">×</button></div>{queue.tracks.length===0?<p>Your queue is empty.</p>:queue.tracks.map((s,i)=><div key={i} className={'track '+(i===queue.index?'active':'')}><button className="track-play" onClick={()=>play(select(active.current,i))}><Cover id={s.coverArt}/><span><strong>{s.title}</strong><small>{s.artist}</small></span></button>{i>queue.index&&<button aria-label={'Remove '+s.title} onClick={()=>changeQueue(remove(active.current,i))}>×</button>}</div>)}{queue.tracks.length>0&&<button onClick={()=>{playGeneration.current++;playbackOffset.current=newPlaybackOffset(null);audio.current?.pause();if(audio.current){audio.current.removeAttribute('src');audio.current.load();}changeQueue(emptyQueue);setPosition(0);setDuration(0);setNotice('');}}>Clear queue</button>}</aside>}
  {addSong&&<div className="playlist-overlay"><section className="playlist-dialog" role="dialog" aria-label="Add to playlist"><h2>Add to playlist</h2><p>{addSong.title}</p><select aria-label="Choose playlist" value={selectedTarget} onChange={e=>setSelectedTarget(e.target.value)}><option value="">Choose an editable playlist</option>{targets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><div className="pagination"><button disabled={!targetOffset} onClick={()=>void loadTargets(addSong,Math.max(0,targetOffset-100))}>Previous</button><button disabled={!targetMore} onClick={()=>void loadTargets(addSong,targetOffset+100)}>Next</button></div><div className="dialog-actions"><button data-tv-back onClick={()=>setAddSong(null)}>Cancel</button><button className="primary" disabled={writeBusy||!selectedTarget} onClick={()=>void confirmAddition()}>Add song</button></div></section></div>}
  <footer className="player"><audio ref={audio} preload="metadata" onLoadedMetadata={e=>applyInitialOffset(e.currentTarget)} onPlay={()=>{setPlaying(true);beginListening();}} onPause={()=>{setPlaying(false);offsetDiscontinuity(playbackOffset.current);if(listening.current)resetSample(listening.current);}} onSeeking={()=>{offsetDiscontinuity(playbackOffset.current,true);if(listening.current)resetSample(listening.current);}} onWaiting={()=>{offsetDiscontinuity(playbackOffset.current);if(listening.current)resetSample(listening.current);}} onEnded={()=>{setPlaying(false);skip(1);}} onTimeUpdate={e=>handleTime(e.currentTarget)} onDurationChange={e=>setDuration(Number.isFinite(e.currentTarget.duration)?e.currentTarget.duration:0)} onError={()=>{if(audio.current?.getAttribute('src'))setNotice('This track could not be played. Try another track.');}}/><button className="now" aria-label="Open now playing" disabled={!current} onClick={()=>setNowOpen(true)}><Cover id={current?.coverArt??''}/><div><strong>{current?.title??'Nothing playing'}</strong><small>{current?.artist??'Choose a track'}</small></div></button><div className="transport"><div className="controls"><button disabled={queue.index<=0} onClick={()=>skip(-1)} aria-label="Previous track">⏮</button><button className="play" disabled={!queue.tracks.length} onClick={toggle} aria-label={playing?'Pause':'Play'}>{playing?'Ⅱ':'▶'}</button><button disabled={queue.index>=queue.tracks.length-1} onClick={()=>skip(1)} aria-label="Next track">⏭</button></div><div className="seek"><span>{time(position)}</span><input type="range" aria-label="Playback position" min={0} max={duration||1} step={0.1} value={Math.min(position,duration)} disabled={!duration} onChange={e=>seekManually(Number(e.target.value))}/><span>{time(duration)}</span></div></div><div className="volume"><label>Volume <input type="range" aria-label="Volume" min={0} max={1} step={0.01} value={volume} onChange={e=>updateVolume(Number(e.target.value))}/></label><button onClick={()=>setQueueOpen(x=>!x)}>Queue</button></div>{notice&&<div role="status" className="notice">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss notification">×</button></div>}</footer>{tagEditor&&<TagEditorDialog id={tagEditor.id} title={tagEditor.title} onClose={()=>setTagEditor(null)}/>} {settingsOpen&&<SettingsDialog user={user} tv={tv} preferences={preferences} scrobble={scrobbleEnabled} setScrobble={setScrobble} offsetsEnabled={offsets.values.enabled} offsetsError={offsets.error} setOffsetsEnabled={offsets.enable} volume={volume} setVolume={updateVolume} onClose={()=>setSettingsOpen(false)}/>} {nowOpen&&current&&<NowPlaying song={current} art={<Cover id={current.coverArt}/>} playing={playing} position={position} duration={duration} previous={queue.index>0} next={queue.index<queue.tracks.length-1} onToggle={toggle} onSkip={skip} onSeek={seekManually} offsetSettings={<OffsetSettings key={current.id} offset={offsets.values.tracks[current.id]} enabled={offsets.values.enabled} error={offsets.error} duration={duration||current.duration} onSave={value=>offsets.save(current.id,value)} onEnable={offsets.enable}/>} onClose={()=>setNowOpen(false)}/>}</div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
