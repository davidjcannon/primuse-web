// SPDX-License-Identifier: AGPL-3.0-only
// Synthetic silent M4A, a local mock Navidrome server and temporary file.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server/http.ts';
import {silentM4A} from './fixtures/silent-m4a.ts';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=await mkdtemp(join(tmpdir(),'primuse-browser-tags-'));
const path=join(root,'test.m4a');await writeFile(path,silentM4A);
const track={id:'s1',path:'/music/test.m4a',size:silentM4A.length,title:'First test track',artist:'Demo artist',album:'Test album',duration:2};
const album={id:'a1',name:'Test album',artist:'Demo artist',song:[track]};
const mock=createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');let data={};
 if(u.pathname.endsWith('getUser.view'))data={user:{username:'owner',adminRole:true}};
 if(u.pathname.endsWith('getSong.view'))data={song:track};
 if(u.pathname.endsWith('getAlbum.view'))data={album};
 if(u.pathname.endsWith('getAlbumList2.view'))data={albumList2:{album:[album]}};
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify({'subsonic-response':{status:'ok',version:'1.16.1',...data}}));
});
const listen=async server=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));return 'http://127.0.0.1:'+server.address().port;};
let browser,app;
try{
 const upstream=await listen(mock);
 app=createApp({navidromeURL:upstream,secureCookie:false,frontendRoot:fileURLToPath(new URL('../dist',import.meta.url)),pathMapping:{sourcePrefix:'/music',mountRoot:root,username:'owner'},tagPreview:true});
 const base=await listen(app);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 await page.goto(base);await page.getByLabel('Username').fill('owner');await page.getByLabel('Password').fill('mock');await page.getByRole('button',{name:'Sign in'}).click();
 await page.getByRole('button',{name:/Test album/}).click();
 await page.getByRole('button',{name:'Edit tags for First test track'}).click();
 const dialog=page.getByRole('dialog',{name:'Edit embedded tags'});
 await dialog.getByRole('button',{name:'Load embedded tags'}).click();
 await dialog.getByLabel('Genres',{exact:true}).waitFor();
 assert.equal(await dialog.getByLabel('Genres',{exact:true}).inputValue(),'Rock\nMetal');
 await dialog.getByLabel('Add genre',{exact:true}).fill('Hardcore');
 await dialog.getByRole('button',{name:'Add genre',exact:true}).click();
 assert.equal(await dialog.getByLabel('Genres',{exact:true}).inputValue(),'Rock\nMetal\nHardcore');
 // A duplicate addition is idempotent and leaves the original genre strings intact.
 await dialog.getByLabel('Add genre',{exact:true}).fill('rock');
 await dialog.getByRole('button',{name:'Add genre',exact:true}).click();
 assert.equal(await dialog.getByLabel('Genres',{exact:true}).inputValue(),'Rock\nMetal\nHardcore');
 await dialog.getByLabel('Tag name',{exact:true}).fill('Mood');
 await dialog.getByRole('button',{name:'Add tag',exact:true}).click();
 await dialog.getByLabel('Custom tag MOOD',{exact:true}).fill('Intense\nEnergetic');
 await dialog.getByText('More standard tags',{exact:true}).click();
 await dialog.getByLabel('Track number',{exact:true}).fill('3/12');
 await dialog.getByRole('button',{name:'Verify proposed tags'}).click();
 await dialog.getByText(/Proposal verified/).waitFor();
 await dialog.getByText(/Intense, Energetic/).waitFor();
 await dialog.getByText(/3\/12/).last().waitFor();
 assert.deepEqual(await readFile(path),silentM4A);
 await page.setViewportSize({width:390,height:844});
 assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
 await dialog.getByRole('button',{name:'Close ×'}).click();
 await page.getByRole('heading',{name:'Test album'}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 console.log('Tag editor smoke: library entry point, read embedded genres, append/deduplicate, custom tag and native number, verified preview, original bytes unchanged, mobile dialog and return to library passed');
}finally{
 await browser?.close();if(app)await new Promise(resolve=>app.close(resolve));await new Promise(resolve=>mock.close(resolve));await rm(root,{recursive:true,force:true});
}
