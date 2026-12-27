// SPDX-License-Identifier: AGPL-3.0-only
// Chromium keyboard simulation; not a physical TV remote test.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createApp} from '../src/server/http.ts';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const song={id:'s1',title:'Synthetic track',artist:'Mock artist',album:'Mock album 2',duration:60};
const albums=Array.from({length:3},(_,i)=>({id:'a'+(i+1),name:'Mock album '+(i+1),artist:'Mock artist',song:[song]}));
const mock=createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');
 const data=u.pathname.endsWith('getAlbumList2.view')?{albumList2:{album:albums}}:u.pathname.endsWith('getAlbum.view')?{album:albums.find(a=>a.id===u.searchParams.get('id'))}:u.pathname.endsWith('getPlaylists.view')?{playlists:{playlist:[{id:'p1',name:'Mock playlist',owner:'demo',songCount:0}]}}:{};
 res.setHeader('Content-Type','application/json');
 res.end(JSON.stringify({'subsonic-response':{status:'ok',version:'1.16.1',...data}}));
});
const listen=async server=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));return 'http://127.0.0.1:'+server.address().port;};
let browser,app;
try{
 const upstream=await listen(mock);
 app=createApp({navidromeURL:upstream,secureCookie:false,frontendRoot:fileURLToPath(new URL('../dist',import.meta.url))});
 const base=await listen(app);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 await page.goto(base+'/?tv=1');
 await page.getByRole('button',{name:'TV mode: On'}).waitFor();
 await page.getByLabel('Username').fill('demo');
 await page.getByLabel('Password').fill('secret');
 await page.getByRole('button',{name:'Sign in'}).click();
 await page.getByRole('heading',{name:'Recently added'}).waitFor();
 const albumsNav=page.getByRole('button',{name:/Albums/});
 const playlistsNav=page.getByRole('button',{name:/Playlists/});
 await albumsNav.focus();await page.keyboard.press('ArrowDown');
 assert.equal(await playlistsNav.evaluate(el=>document.activeElement===el),true);
 await page.keyboard.press('Enter');
 await page.getByRole('heading',{name:'Playlists'}).waitFor();
 await albumsNav.focus();await page.keyboard.press('Enter');
 const first=page.getByRole('button',{name:/Mock album 1/}),second=page.getByRole('button',{name:/Mock album 2/});
 await first.waitFor();await first.focus();await page.keyboard.press('ArrowRight');
 assert.equal(await second.evaluate(el=>document.activeElement===el),true);
 await page.keyboard.press('Enter');await page.getByRole('heading',{name:'Mock album 2'}).waitFor();
 await page.getByRole('button',{name:'Add Synthetic track to playlist'}).click();
 const dialog=page.getByRole('dialog',{name:'Add to playlist'});await dialog.waitFor();
 await page.keyboard.press('ArrowDown');
 assert.equal(await dialog.evaluate(el=>el.contains(document.activeElement)),true);
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
 await page.keyboard.press('Escape');await page.getByRole('heading',{name:'Recently added'}).waitFor();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 const settings=page.getByRole('dialog',{name:'Settings'});await settings.waitFor();
 await settings.getByRole('button',{name:'Test connection'}).click();
 await settings.getByText('Connected to Navidrome successfully.').waitFor();
 await settings.getByLabel('Library density').selectOption('compact');
 assert.equal(await page.locator('.app').getAttribute('data-density'),'compact');
 await settings.getByLabel('Apply saved offsets').uncheck();
 await settings.getByLabel('Scrobble listens').check();
 await settings.getByRole('button',{name:'TV mode: On'}).click();
 await page.getByRole('button',{name:'Close settings'}).click();
 assert.equal(await page.locator('html').getAttribute('data-tv-mode'),null);
 await page.goto(base);await page.getByRole('button',{name:'Settings',exact:true}).click();await page.getByRole('button',{name:'TV mode: Off'}).waitFor();
 assert.equal(await page.getByLabel('Library density').inputValue(),'compact');
 assert.equal(await page.getByLabel('Apply saved offsets').isChecked(),false);
 assert.equal(await page.getByLabel('Scrobble listens').isChecked(),false);
 console.log('TV smoke: opt-in, directional focus, Enter, modal focus confinement, Escape/back, persisted off state, settings connection test, appearance/offset persistence and scrobble opt-in reset passed');
}finally{
 await browser?.close();
 if(app)await new Promise(resolve=>app.close(resolve));
 await new Promise(resolve=>mock.close(resolve));
}
