// SPDX-License-Identifier: AGPL-3.0-only
// Run with Playwright installed and Chromium available: npm run build; node test/browser-smoke.mjs
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createApp} from '../src/server/http.ts';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const songs=[{id:'s1',title:'First test track',artist:'Demo artist',album:'Test album',duration:20},{id:'s2',title:'Second test track',artist:'Demo artist',album:'Test album',duration:20}];
const album={id:'a1',name:'Test album',artist:'Demo artist',year:2026,song:songs};
function wave(){
  const data=Buffer.alloc(44+20*8000*2);
  data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(8000,24);data.writeUInt32LE(16000,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(data.length-44,40);return data;
}
const wav=wave();
const mappingFixture=Buffer.from('Synthetic metadata mapping fixture');
songs[0].path='/music/first.m4a';songs[0].size=mappingFixture.length;
let favorite=false;const playlist={id:"p1",name:"Demo playlist",owner:"demo",songCount:0,entry:[]};
const mock=createServer((req,res)=>{
  const u=new URL(req.url,'http://mock.invalid');
  if(u.pathname.endsWith('stream.view')){const start=Number(req.headers.range?.match(/^bytes=(\d+)-/)?.[1]??0);const range=req.headers.range!==undefined;res.writeHead(range?206:200,{'Content-Type':'audio/wav','Content-Length':wav.length-start,'Accept-Ranges':'bytes',...(range?{'Content-Range':'bytes '+start+'-'+(wav.length-1)+'/'+wav.length}:{})});return res.end(wav.subarray(start));}
  if(u.pathname.endsWith('/star.view'))favorite=true;
  if(u.pathname.endsWith('/unstar.view'))favorite=false;
  songs[0].starred=favorite?'2026-12-26':undefined;
  if(u.pathname.endsWith('/updatePlaylist.view')){
    if(u.searchParams.has('name'))playlist.name=u.searchParams.get('name');
    if(u.searchParams.has('songIdToAdd')){playlist.entry.push(songs.find(s=>s.id===u.searchParams.get('songIdToAdd')));playlist.songCount=playlist.entry.length;}
  }
  const data=u.pathname.endsWith('/getUser.view')?{user:{username:'demo',adminRole:true}}:u.pathname.endsWith('/getLyricsBySongId.view')?{lyricsList:{structuredLyrics:u.searchParams.get('id')==='s1'?[{synced:true,line:[{start:0,value:'Synthetic line one'},{start:5000,value:'Synthetic line two'}]}]:[]}}:u.pathname.endsWith('/getSong.view')?{song:songs.find(s=>s.id===u.searchParams.get('id'))}:u.pathname.endsWith('/getStarred2.view')?{starred2:{song:favorite?[songs[0]]:[]}}:u.pathname.endsWith('/getPlaylists.view')?{playlists:{playlist:[playlist]}}:u.pathname.endsWith('/getPlaylist.view')?{playlist}:u.pathname.endsWith('getAlbumList2.view')?{albumList2:{album:[album]}}:u.pathname.endsWith('getAlbum.view')?{album}:u.pathname.endsWith('search3.view')?{searchResult3:{song:songs}}:{};
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({'subsonic-response':{status:'ok',...data}}));
});
const listen=async s=>{await new Promise(r=>s.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+s.address().port;};
let artworkRequests=0,artworkAvailable=false,bridgeOrigin='';
// Generated solid-color, video-only 32×32 MP4; no music or external assets.
const motionFixture=Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAN1bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAqB0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAACAAAAAgAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAQAAABAAAAAAIYbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABw21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAYNzdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAACAAIABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UlsBEAAAAMAQAAAAwKDxIllgAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAX+AAAAAAAAAAYc3R0cwAAAAAAAAABAAAABQAACAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAADhjdHRzAAAAAAAAAAUAAAABAAAQAAAAAAEAACgAAAAAAQAAEAAAAAABAAAAAAAAAAEAAAgAAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAFAAAAAQAAAChzdHN6AAAAAAAAAAAAAAAFAAACzgAAAA0AAAAMAAAADAAAAAwAAAAUc3RjbwAAAAAAAAABAAADpQAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjEuNy4xMDMAAAAIZnJlZQAAAwdtZGF0AAACrQYF//+p3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NCByMzEwOCAzMWUxOWY5IC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyMyAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTUgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAZZYiEABL//ujJ/MsrHE/RWgW/S9pxuwcC/wAAAAlBmiRsQ//+q4AAAAAIQZ5CeIIfNSEAAAAIAZ5hdEP/REAAAAAIAZ5jakP/REE=','base64');
const bridge=createServer((req,res)=>{
  if(req.url.startsWith('/video/')){res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':motionFixture.length});return res.end(motionFixture);}
  artworkRequests++;
  res.end(JSON.stringify({candidates:artworkAvailable?[{url:bridgeOrigin+'/video/test.'+'a'.repeat(64)+'.mp4'}]:[]}));
});
let app,browser,mappingRoot;
try{
  mappingRoot=await mkdtemp(join(tmpdir(),'primuse-web-mapping-smoke-'));
  await writeFile(join(mappingRoot,'first.m4a'),mappingFixture);
  bridgeOrigin=await listen(bridge);
  app=createApp({navidromeURL:await listen(mock),canvasBridgeURL:bridgeOrigin+'/api/canvas',pathMapping:{sourcePrefix:'/music',mountRoot:mappingRoot,username:'demo'},secureCookie:false,frontendRoot:fileURLToPath(new URL('../dist/',import.meta.url))});
  const base=await listen(app);
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await page.getByLabel('Username').fill('demo');await page.getByLabel('Password').fill('test');await page.getByRole('button',{name:'Sign in'}).click();
  await page.getByRole('button',{name:/Test album/}).click();
  await page.getByRole('button',{name:'Play First test track'}).click();
  await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
  await page.getByRole('button',{name:'Open now playing'}).click();
  const screen=page.getByRole('dialog',{name:'Now playing'});
  await screen.getByRole('button',{name:'Synthetic line one'}).waitFor();
  await screen.getByText('Metadata file mapping',{exact:true}).click();
  await screen.getByRole('button',{name:'Check file mapping'}).click();
  await screen.getByText('Path and file size match.').waitFor();
  assert.equal(await screen.getByText('/music/first.m4a',{exact:true}).count(),1);
  assert.deepEqual(await readFile(join(mappingRoot,'first.m4a')),mappingFixture);
  await screen.getByText('Metadata file mapping',{exact:true}).click();
  await screen.getByLabel('Motion artwork',{exact:true}).waitFor();
  assert.equal(artworkRequests,0);
  await screen.getByLabel('Motion artwork',{exact:true}).check();
  await screen.getByText('Motion unavailable · showing album art').waitFor();
  assert.equal(artworkRequests,1);
  await screen.getByLabel('Motion artwork',{exact:true}).uncheck();
  artworkAvailable=true;
  await screen.getByLabel('Motion artwork',{exact:true}).check();
  await page.waitForFunction(()=>{const video=document.querySelector('.motion-art video');return !!video&&video.readyState>=2||document.querySelector('.motion-status')?.textContent.includes('unavailable');});
  const supported=await page.evaluate(()=>!!document.createElement('video').canPlayType('video/mp4; codecs="avc1.64000a"'));
  if(supported){
    await screen.locator('video.motion-ready').waitFor();
    assert.equal(await screen.locator('video').evaluate(v=>v.muted&&v.loop),true);
    await page.waitForFunction(()=>!document.querySelector('.motion-art video').paused);
    await screen.getByRole('button',{name:'Pause',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.motion-art video').paused);
    await screen.getByRole('button',{name:'Play',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('.motion-art video').paused);
    console.log('Synthetic silent MP4 decoded and followed playback pause/resume.');

  }else {await screen.getByText('Motion unavailable · showing album art').waitFor();console.log('Chromium does not advertise H.264 support; video decode fallback verified.');}
  await screen.getByLabel('Motion artwork',{exact:true}).uncheck();

  await screen.getByRole('button',{name:'Synthetic line two'}).click();
  await page.waitForFunction(()=>document.querySelector('audio').currentTime>=5);
  await screen.locator('button[aria-current=true]').filter({hasText:'Synthetic line two'}).waitFor();
  await screen.getByText('Playback start and stop',{exact:true}).click();
  await screen.getByLabel('Start time').fill('0:02');
  await screen.getByLabel('Stop time').fill('0:07');
  await screen.getByRole('button',{name:'Save',exact:true}).click();
  await screen.getByText('Saved. Applies the next time this track starts.').waitFor();
  await screen.getByRole('button',{name:'Close now playing'}).click();
  await page.getByRole('button',{name:'Play First test track'}).click();
  await page.waitForFunction(()=>{const audio=document.querySelector('audio');return !audio.seeking&&audio.currentTime>=2&&audio.currentTime<4;});
  await page.getByRole('button',{name:'Open now playing'}).click();
  await screen.getByRole('button',{name:'Synthetic line one'}).click();
  await page.waitForFunction(()=>{const audio=document.querySelector('audio');return !audio.seeking&&audio.currentTime<1;});
  // Simulate an external media seek past the saved stop; it must not skip.
  await page.evaluate(()=>{document.querySelector('audio').currentTime=10;});
  await page.waitForFunction(()=>{const audio=document.querySelector('audio');return !audio.seeking&&audio.currentTime>=10;});
  assert.equal(await screen.locator('h1').textContent(),'First test track');
  // A natural crossing below the saved stop advances exactly once.
  await page.evaluate(()=>{document.querySelector('audio').currentTime=6;});
  await screen.getByText('No lyrics available for this track.').waitFor();
  await screen.getByRole('button',{name:'Close now playing'}).click();
  await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
  await page.locator('.now strong').filter({hasText:'Second test track'}).waitFor();
  await page.getByRole('button',{name:'Queue',exact:true}).click();
  await page.getByRole('heading',{name:'Queue'}).waitFor();
  await page.getByRole('button',{name:'Close queue'}).click();
  await page.getByLabel('Search tracks').fill('test');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByRole('heading',{name:/Results for/}).waitFor();
  await page.getByRole('button',{name:'Play First test track'}).waitFor();
  await page.getByRole('button',{name:'Favorite First test track',exact:true}).click();
  await page.getByRole('button',{name:'Unfavorite First test track',exact:true}).waitFor();
  await page.getByRole('button',{name:'Add First test track to playlist',exact:true}).click();
  await page.getByLabel('Choose playlist').selectOption('p1');
  await page.getByRole('button',{name:'Add song',exact:true}).click();
  await page.getByRole('dialog',{name:'Add to playlist'}).waitFor({state:'hidden'});
  await page.getByRole('button',{name:/Playlists/}).click();
  await page.getByText('Smart playlist builder',{exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Download .nsp'}).isDisabled(),true);
  await page.getByLabel('Smart playlist name').fill('Custom mix');
  await page.getByLabel('Value 1').fill('Metal');
  await page.getByRole('button',{name:'Add rule'}).click();
  await page.getByLabel('Field 2').selectOption('loved');
  const downloadPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download .nsp'}).click();
  const download=await downloadPromise;
  assert.equal(download.suggestedFilename(),'Custom mix.nsp');
  assert.deepEqual(JSON.parse(await readFile(await download.path(),'utf8')),{name:'Custom mix',all:[{contains:{genre:'Metal'}},{is:{loved:true}}],sort:'title',order:'asc',limit:100});
  await page.getByText('Smart playlist builder',{exact:true}).click();
  await page.getByLabel('Group name').fill('My group');
  await page.getByRole('button',{name:'Create group',exact:true}).click();
  await page.getByLabel('Group for Demo playlist').selectOption({label:'My group'});
  assert.equal(await page.getByLabel('Group for Demo playlist').locator('option:checked').textContent(),'My group');
  await page.reload();
  await page.getByRole('button',{name:/Playlists/}).click();
  await page.getByRole('heading',{name:'My group'}).waitFor();
  assert.equal(await page.getByLabel('Group for Demo playlist').locator('option:checked').textContent(),'My group');
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Remove group',exact:true}).click();
  assert.equal(await page.getByLabel('Group for Demo playlist').inputValue(),'');
  assert.equal(playlist.name,'Demo playlist');
  assert.equal(playlist.entry.length,1);
  await page.getByRole('button',{name:/Demo playlist/}).click();
  await page.getByRole('button',{name:'Play First test track'}).waitFor();
  await page.getByLabel('New playlist name').fill('Renamed playlist');
  await page.getByRole('button',{name:'Rename',exact:true}).click();
  await page.getByRole('heading',{name:'Renamed playlist'}).waitFor();
  await page.getByRole('button',{name:/Favorites/}).click();
  await page.getByRole('button',{name:'Unfavorite First test track',exact:true}).waitFor();
  await page.getByRole('button',{name:'Unfavorite First test track',exact:true}).click();
  await page.getByText('No results found.').waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  await page.getByRole('button',{name:'Sign out'}).click();
  await page.getByRole('button',{name:'Sign in'}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Browser smoke: login, album, audio playback, Now Playing lyrics and seek, motion opt-in and fallback, playback offsets, next, queue, search, favorites, playlist addition and rename, group persistence and removal, smart playlist export, read-only path mapping, mobile width, logout passed');
}finally{
  await browser?.close();
  if(app)await new Promise(r=>app.close(r));
  await new Promise(r=>mock.close(r));
  await new Promise(r=>bridge.close(r));
  if(mappingRoot)await rm(mappingRoot,{recursive:true,force:true});
}
