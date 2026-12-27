// SPDX-License-Identifier: AGPL-3.0-only
import {useState,useRef,useEffect,useCallback,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import type {album} from '../server/catalog.ts';
import {ApiError,request,mediaURL} from './api.ts';
import {emptyQueue,enqueue,playFrom,remove,select,MAX_QUEUE,type Song,type Queue} from './queue.ts';
import './style.css';

type Album=ReturnType<typeof album>;
type Page={kind:'albums'}|{kind:'search';query:string}|{kind:'album';id:string};
type Results={albums:Album[];songs:Song[];title:string;hasMore:boolean};
const PAGE=30;
const time=(seconds:number)=>Number.isFinite(seconds)?Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0'):'0:00';

function Cover({id,className=''}:{id:string;className?:string}){
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[id]);
  return <div className={'cover '+className}>{id&&!failed?<img src={mediaURL('cover',id)} alt="" loading="lazy" onError={()=>setFailed(true)}/>:<span aria-hidden="true">♪</span>}</div>;
}
function App(){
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
  if(!user)return <main className="login"><form onSubmit={login} className="login-card"><Brand/><h1>Your music, on the web.</h1><p>Sign in with your Navidrome account.</p><label>Username<input name="username" autoComplete="username" required maxLength={256}/></label><label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={1024}/></label>{error&&<p role="alert" className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in'}</button><Legal/></form></main>;
  return <Library user={user} onSignOut={()=>{setUser(null);setError('');}}/>;
}
function Brand(){return <div className="brand"><span className="mark" aria-hidden="true">≋</span><span>Primuse<span className="brand-sub"> WEB</span></span></div>;}
function Legal(){return <small className="legal">Independent web port · <a href="https://github.com/davidjcannon/primuse-web/tree/web-development/web" target="_blank" rel="noreferrer">Source</a> · <a href="https://github.com/davidjcannon/primuse-web/blob/web-development/LICENSE" target="_blank" rel="noreferrer">AGPL-3.0</a> · No warranty</small>;}
function Library({user,onSignOut}:{user:string;onSignOut:()=>void}){
  const [page,setPage]=useState<Page>({kind:'albums'});
  const [offset,setOffset]=useState(0),[query,setQuery]=useState('');
  const [result,setResult]=useState<Results|null>(null);
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[reload,setReload]=useState(0);
  const [queue,setQueue]=useState<Queue>(emptyQueue),[queueOpen,setQueueOpen]=useState(false);
  const [playing,setPlaying]=useState(false),[position,setPosition]=useState(0),[duration,setDuration]=useState(0),[volume,setVolume]=useState(0.8),[notice,setNotice]=useState('');
  const audio=useRef<HTMLAudioElement>(null), active=useRef<Queue>(emptyQueue),playGeneration=useRef(0);
  const current=queue.tracks[queue.index];
  useEffect(()=>{if(audio.current)audio.current.volume=0.8;},[]);
  const navigate=(next:Page)=>{setOffset(0);setPage(next);};
  useEffect(()=>{
    const controller=new AbortController();let alive=true;
    setLoading(true);setError('');setResult(null);
    const run=async()=>{
      const params=new URLSearchParams({offset:String(offset),limit:String(PAGE)});
      let next:Results;
      if(page.kind==='albums'){const res=await request<{albums:Album[];hasMore:boolean}>('albums?'+params,{signal:controller.signal});next={...res,songs:[],title:'Recently added'};}
      else if(page.kind==='search'){params.set('q',page.query);const res=await request<{songs:Song[];hasMore:boolean}>('search?'+params,{signal:controller.signal});next={...res,albums:[],title:'Results for “'+page.query+'”'};}
      else{const res=await request<{album:Album;songs:Song[];truncated:boolean}>('album?'+new URLSearchParams({id:page.id}),{signal:controller.signal});next={albums:[],songs:res.songs,title:res.album.title||'Album',hasMore:false};if(res.truncated&&alive)setError('This album was capped at 5,000 tracks.');}
      if(alive)setResult(next);
    };
    run().catch(e=>{if(alive){if(e instanceof ApiError&&e.status===401)onSignOut();else setError(e instanceof Error?e.message:'Could not load library');}}).finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;controller.abort();};
  },[page,offset,reload]); // onSignOut is an inline callback; navigation owns request lifetime.
  const play=useCallback((next:Queue)=>{
    const song=next.tracks[next.index],el=audio.current;if(!song||!el)return;
    const generation=++playGeneration.current;
    active.current=next;setQueue(next);setNotice('');setPosition(0);setDuration(0);
    el.src=mediaURL('stream',song.id);el.load();
    void el.play().catch(e=>{if(generation===playGeneration.current && e?.name!=='AbortError')setNotice('Playback could not start. Press Play to retry.');});
  },[]);
  function changeQueue(next:Queue){active.current=next;setQueue(next);}
  function add(songs:Song[]){const previous=active.current;const next=enqueue(previous,songs);changeQueue(next);setNotice(next.tracks.length-previous.tracks.length<songs.length?'Queue reached its 500-track limit.':'Added to queue.');}
  function skip(delta:number){const next=select(active.current,active.current.index+delta);if(next!==active.current)play(next);}
  function toggle(){const el=audio.current;if(!el)return;if(active.current.index<0&&active.current.tracks.length){play(select(active.current,0));return;}if(el.paused){void el.play().catch(()=>setNotice('Unable to play this file.'));}else el.pause();}
  async function logout(){try{await request('logout',{method:'POST'});audio.current?.pause();onSignOut();}catch{setNotice('Sign out failed. Try again.');}}
  function search(e:FormEvent){e.preventDefault();if(query.trim())navigate({kind:'search',query:query.trim()});}
  return <div className="app"><aside className="sidebar"><Brand/><nav><button className={page.kind!=='search'?'selected':''} onClick={()=>navigate({kind:'albums'})}>▦ <span>Albums</span></button><button className={queueOpen?'selected':''} onClick={()=>setQueueOpen(!queueOpen)}>☷ <span>Queue</span> <small>{queue.tracks.length||''}</small></button></nav><div className="account"><span>{user}</span><button onClick={logout}>Sign out</button><Legal/></div></aside>
  <div className="main"><header><form className="search" onSubmit={search}><label className="sr-only" htmlFor="search">Search tracks</label><input id="search" value={query} maxLength={512} onChange={e=>setQuery(e.target.value)} placeholder="Search your tracks"/><button type="submit" aria-label="Search">Search</button></form></header>
  <main className="content"><div className="heading">{page.kind==='album'&&<button onClick={()=>navigate({kind:'albums'})}>← Albums</button>}<h1>{result?.title??(page.kind==='albums'?'Recently added':page.kind==='search'?'Search':'Album')}</h1>{result?.songs.length&&page.kind==='album'?<button className="primary" onClick={()=>play(playFrom(result.songs,0))}>▶ Play album</button>:null}</div>
  {loading&&<p role="status">Loading…</p>}{error&&<div className="error" role="alert">{error} <button onClick={()=>setReload(x=>x+1)}>Retry</button></div>}
  {result&&<>{result.albums.length>0&&<div className="album-grid">{result.albums.map(a=><button key={a.id} className="album-card" onClick={()=>navigate({kind:'album',id:a.id})}><Cover id={a.coverArt}/><strong>{a.title||'Untitled'}</strong><span>{a.artist||'Unknown artist'}</span></button>)}</div>}
  {result.songs.length>0&&<div className="tracks">{result.songs.map((s,i)=><div className={'track '+(s.id===current?.id?'active':'')} key={s.id+'-'+i}><button className="track-play" onClick={()=>play(playFrom(result.songs,i))} aria-label={'Play '+s.title}><Cover id={s.coverArt}/><span><strong>{s.title}</strong><small>{s.artist} {page.kind==='search'&&s.album?' · '+s.album:''}</small></span></button><span className="track-duration">{time(s.duration)}</span><button className="icon-button" aria-label={'Add '+s.title+' to queue'} onClick={()=>add([s])}>＋</button></div>)}</div>}
  {!result.albums.length&&!result.songs.length&&!error&&<p>No results found.</p>}
  {page.kind!=='album'&&<div className="pagination"><button disabled={offset===0} onClick={()=>setOffset(x=>Math.max(0,x-PAGE))}>Previous</button><span>Page {offset/PAGE+1}</span><button disabled={!result.hasMore} onClick={()=>setOffset(x=>x+PAGE)}>Next</button></div>}</>}
  </main></div>
  {queueOpen&&<aside className="queue"><div className="heading"><h2>Queue</h2><button onClick={()=>setQueueOpen(false)} aria-label="Close queue">×</button></div>{queue.tracks.length===0?<p>Your queue is empty.</p>:queue.tracks.map((s,i)=><div key={i} className={'track '+(i===queue.index?'active':'')}><button className="track-play" onClick={()=>play(select(active.current,i))}><Cover id={s.coverArt}/><span><strong>{s.title}</strong><small>{s.artist}</small></span></button>{i>queue.index&&<button aria-label={'Remove '+s.title} onClick={()=>changeQueue(remove(active.current,i))}>×</button>}</div>)}{queue.tracks.length>0&&<button onClick={()=>{playGeneration.current++;audio.current?.pause();if(audio.current){audio.current.removeAttribute('src');audio.current.load();}changeQueue(emptyQueue);setPosition(0);setDuration(0);setNotice('');}}>Clear queue</button>}</aside>}
  <footer className="player"><audio ref={audio} preload="metadata" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>{setPlaying(false);skip(1);}} onTimeUpdate={e=>setPosition(e.currentTarget.currentTime)} onDurationChange={e=>setDuration(Number.isFinite(e.currentTarget.duration)?e.currentTarget.duration:0)} onError={()=>{if(audio.current?.getAttribute('src'))setNotice('This track could not be played. Try another track.');}}/><div className="now"><Cover id={current?.coverArt??''}/><div><strong>{current?.title??'Nothing playing'}</strong><small>{current?.artist??'Choose a track'}</small></div></div><div className="transport"><div className="controls"><button disabled={queue.index<=0} onClick={()=>skip(-1)} aria-label="Previous track">⏮</button><button className="play" disabled={!queue.tracks.length} onClick={toggle} aria-label={playing?'Pause':'Play'}>{playing?'Ⅱ':'▶'}</button><button disabled={queue.index>=queue.tracks.length-1} onClick={()=>skip(1)} aria-label="Next track">⏭</button></div><div className="seek"><span>{time(position)}</span><input type="range" aria-label="Playback position" min={0} max={duration||1} step={0.1} value={Math.min(position,duration)} disabled={!duration} onChange={e=>{if(audio.current)audio.current.currentTime=Number(e.target.value);setPosition(Number(e.target.value));}}/><span>{time(duration)}</span></div></div><div className="volume"><label>Volume <input type="range" aria-label="Volume" min={0} max={1} step={0.01} value={volume} onChange={e=>{const value=Number(e.target.value);setVolume(value);if(audio.current)audio.current.volume=value;}}/></label><button onClick={()=>setQueueOpen(x=>!x)}>Queue</button></div>{notice&&<div role="status" className="notice">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss notification">×</button></div>}</footer></div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
