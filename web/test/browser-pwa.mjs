// SPDX-License-Identifier: AGPL-3.0-only
// Run after npm run build; uses a local loopback secure context.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createApp} from '../src/server/http.ts';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const mock=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const data=url.pathname.endsWith('getAlbumList2.view')?{albumList2:{album:[]}}:{};
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({'subsonic-response':{status:'ok',version:'1.16.1',...data}}));
});
const listen=async server=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));return 'http://127.0.0.1:'+server.address().port;};
let app,browser;
try{
 const upstream=await listen(mock);
 app=createApp({navidromeURL:upstream,secureCookie:false,frontendRoot:fileURLToPath(new URL('../dist',import.meta.url))});
 const base=await listen(app);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 const context=await browser.newContext();
 const page=await context.newPage();
 await page.goto(base);
 await page.getByRole('button',{name:'Sign in'}).waitFor();
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const cdp=await context.newCDPSession(page);
 const manifest=await cdp.send('Page.getAppManifest');
 assert.equal(manifest.errors.length,0);
 assert.equal(JSON.parse(manifest.data).display,'standalone');
 await page.getByLabel('Username').fill('demo');
 await page.getByLabel('Password').fill('secret');
 await page.getByRole('button',{name:'Sign in'}).click();
 await page.getByRole('heading',{name:'Recently added'}).waitFor();
 assert.deepEqual(await page.evaluate(async()=>await caches.keys()),[]);
 await context.setOffline(true);
 const offline=await page.reload();
 assert.equal(offline.status(),503);
 await page.getByRole('heading',{name:'Primuse Web is offline'}).waitFor();
 assert.equal(await page.evaluate(()=>document.body.textContent.includes('demo')),false);
 assert.equal(await page.evaluate(()=>fetch('/api/session').then(()=>true,()=>false)),false);
 assert.deepEqual(await page.evaluate(async()=>await caches.keys()),[]);
 await context.setOffline(false);
 await page.getByRole('link',{name:'Retry'}).click();
 await page.getByRole('heading',{name:'Recently added'}).waitFor();
 await page.getByRole('button',{name:'Sign out'}).click();
 await page.getByRole('button',{name:'Sign in'}).waitFor();
 assert.equal(await page.evaluate(async()=>(await fetch('/api/session')).status),401);
 console.log('PWA smoke: manifest, active service worker, sign-in, offline fallback, no cached data, reconnect and logout passed');
}finally{
 await browser?.close();
 if(app)await new Promise(resolve=>app.close(resolve));
 await new Promise(resolve=>mock.close(resolve));
}
