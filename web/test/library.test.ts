// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createApp} from '../src/server/http.ts';
import {newListening,resetSample,sample} from '../src/client/listening.ts';

test('playlist/favorite changes are verified and duplicate scrobbles are not submitted',async t=>{
  let starred=false,playlistName='Mix',entries:string[]=[],writes=0,scrobbles=0;
  const mock=createServer((req,res)=>{
    const u=new URL(req.url??'/','http://mock.invalid'),p=u.searchParams;
    const song=(id:string)=>({id,title:'Synthetic track',starred:starred?'2026-12-26':undefined});
    const summary={id:'p1',name:playlistName,owner:'demo',songCount:entries.length};
    let value:Record<string,unknown>={};
    switch(u.pathname){
      case '/rest/getSong.view': value={song:song(p.get('id')!)};break;
      case '/rest/star.view':starred=true;writes++;break;
      case '/rest/unstar.view':starred=false;writes++;break;
      case '/rest/getStarred2.view':value={starred2:{song:starred?[song('s1')]:[]}};break;
      case '/rest/getPlaylists.view':value={playlists:{playlist:[summary,{id:'readonly',name:'Smart',owner:'demo',readonly:true}]}};break;
      case '/rest/getPlaylist.view':value={playlist:p.get('id')==='readonly'?{id:'readonly',name:'Smart',owner:'demo',readonly:true}: {...summary,entry:entries.map(song)}};break;
      case '/rest/updatePlaylist.view':writes++;if(p.has('name'))playlistName=p.get('name')!;if(p.has('songIdToAdd'))entries.push(p.get('songIdToAdd')!);break;
      case '/rest/createPlaylist.view':value={playlist:{id:'new',name:p.get('name'),owner:'demo'}};break;
      case '/rest/scrobble.view':scrobbles++;assert.equal(p.get('submission'),'true');break;
    }
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({'subsonic-response':{status:'ok',...value}}));
  });
  await new Promise<void>(r=>mock.listen(0,'127.0.0.1',r));
  const address=mock.address() as {port:number};
  const app=createApp({navidromeURL:'http://127.0.0.1:'+address.port,secureCookie:false});
  await new Promise<void>(r=>app.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+(app.address() as {port:number}).port;
  t.after(async()=>{await new Promise<void>(r=>app.close(()=>r()));await new Promise<void>(r=>mock.close(()=>r()));});
  const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'demo',password:'demo'})});
  const cookie=login.headers.get('set-cookie')!.split(';')[0];
  const post=(path:string,body:unknown)=>fetch(base+'/api/'+path,{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const get=(path:string)=>fetch(base+'/api/'+path,{headers:{Cookie:cookie}});
  assert.equal((await (await get('playlists')).json()).playlists[1].editable,false);
  assert.equal((await post('playlists/add',{id:'readonly',songId:'s1'})).status,403);
  assert.equal((await post('playlists/rename',{id:'p1',originalName:'stale',name:'New'})).status,409);
  assert.equal((await post('playlists/rename',{id:'p1',originalName:'Mix',name:'New'})).status,200);
  assert.equal((await (await post('playlists/add',{id:'p1',songId:'s1'})).json()).alreadyPresent,false);
  assert.equal((await (await post('playlists/add',{id:'p1',songId:'s1'})).json()).alreadyPresent,true);
  assert.equal(entries.length,1);
  assert.equal((await (await post('playlists/create',{name:'New mix'})).json()).playlist.id,'new');
  assert.equal((await (await post('favorite',{id:'s1',starred:true})).json()).song.starred,true);
  await post('favorite',{id:'s1',starred:true});
  assert.equal(writes,3);
  assert.equal((await (await get('favorites')).json()).songs.length,1);
  assert.equal((await (await post('favorite',{id:'s1',starred:false})).json()).song.starred,false);
  const body={id:'s1',playId:'12345678-abcd-1234-abcd-123456789abc',time:Date.now()};
  assert.equal((await (await post('scrobble',body)).json()).status,'sent');
  assert.equal((await (await post('scrobble',body)).json()).duplicate,true);
  assert.equal(scrobbles,1);
});
test('listening counts played time, not a seek or pause, and submits once',()=>{
  const state=newListening('s1','id',0);
  assert.equal(sample(state,0,0,100),false);
  assert.equal(sample(state,45,1000,100),false);
  assert.equal(state.seconds,0);
  resetSample(state);
  assert.equal(sample(state,0,30_000,100),false);
  for(let sec=1;sec<50;sec++)assert.equal(sample(state,sec,30_000+sec*1000,100),false);
  assert.equal(sample(state,50,80_000,100),true);
  assert.equal(sample(state,51,81_000,100),false);
  const short=newListening('short','id2',0);
  for(let sec=0;sec<=30;sec++)assert.equal(sample(short,sec,sec*1000,30),false);
});
