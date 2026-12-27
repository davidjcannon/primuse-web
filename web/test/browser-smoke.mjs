// SPDX-License-Identifier: AGPL-3.0-only
// Run with Playwright installed and Chromium available: npm run build; node test/browser-smoke.mjs
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createApp} from '../src/server/http.ts';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const songs=[{id:'s1',title:'First test track',artist:'Demo artist',album:'Test album',duration:20},{id:'s2',title:'Second test track',artist:'Demo artist',album:'Test album',duration:20}];
const album={id:'a1',name:'Test album',artist:'Demo artist',year:2026,song:songs};
function wave(){
  const data=Buffer.alloc(44+20*8000*2);
  data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(8000,24);data.writeUInt32LE(16000,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(data.length-44,40);return data;
}
const wav=wave();
const mock=createServer((req,res)=>{
  const u=new URL(req.url,'http://mock.invalid');
  if(u.pathname.endsWith('stream.view')){const start=Number(req.headers.range?.match(/^bytes=(\d+)-/)?.[1]??0);const range=req.headers.range!==undefined;res.writeHead(range?206:200,{'Content-Type':'audio/wav','Content-Length':wav.length-start,'Accept-Ranges':'bytes',...(range?{'Content-Range':'bytes '+start+'-'+(wav.length-1)+'/'+wav.length}:{})});return res.end(wav.subarray(start));}
  const data=u.pathname.endsWith('getAlbumList2.view')?{albumList2:{album:[album]}}:u.pathname.endsWith('getAlbum.view')?{album}:u.pathname.endsWith('search3.view')?{searchResult3:{song:songs}}:{};
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({'subsonic-response':{status:'ok',...data}}));
});
const listen=async s=>{await new Promise(r=>s.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+s.address().port;};
let app,browser;
try{
  app=createApp({navidromeURL:await listen(mock),secureCookie:false,frontendRoot:fileURLToPath(new URL('../dist/',import.meta.url))});
  const base=await listen(app);
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await page.getByLabel('Username').fill('demo');await page.getByLabel('Password').fill('test');await page.getByRole('button',{name:'Sign in'}).click();
  await page.getByRole('button',{name:/Test album/}).click();
  await page.getByRole('button',{name:'Play First test track'}).click();
  await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
  await page.getByRole('button',{name:'Next track'}).click();
  await page.locator('.now strong').filter({hasText:'Second test track'}).waitFor();
  await page.getByRole('button',{name:'Queue',exact:true}).click();
  await page.getByRole('heading',{name:'Queue'}).waitFor();
  await page.getByRole('button',{name:'Close queue'}).click();
  await page.getByLabel('Search tracks').fill('test');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByRole('heading',{name:/Results for/}).waitFor();
  await page.getByRole('button',{name:'Play First test track'}).waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  await page.getByRole('button',{name:'Sign out'}).click();
  await page.getByRole('button',{name:'Sign in'}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Browser smoke: login, album, audio playback, next, queue, search, mobile width, logout passed');
}finally{
  await browser?.close();
  if(app)await new Promise(r=>app.close(r));
  await new Promise(r=>mock.close(r));
}
