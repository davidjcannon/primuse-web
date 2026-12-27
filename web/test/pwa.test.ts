// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createApp} from '../src/server/http.ts';
import type {AddressInfo} from 'node:net';
test('PWA assets are public, correctly typed and not cached; arbitrary files are not served',async t=>{
 const app=createApp({navidromeURL:'http://127.0.0.1:1',frontendRoot:new URL('../public',import.meta.url).pathname});
 await new Promise<void>(resolve=>app.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise<void>((resolve,reject)=>app.close(e=>e?reject(e):resolve())));
 const base='http://127.0.0.1:'+(app.address() as AddressInfo).port;
 const manifest=await fetch(base+'/manifest.webmanifest');
 assert.equal(manifest.status,200);assert.match(manifest.headers.get('content-type')!,/application\/manifest\+json/);
 assert.equal(manifest.headers.get('cache-control'),'no-store');
 const data=await manifest.json();assert.equal(data.start_url,'/');assert.equal(data.display,'standalone');
 for(const icon of data.icons){
   const response=await fetch(base+icon.src);
   assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');
   const png=Buffer.from(await response.arrayBuffer());
   const size=Number(icon.sizes.split('x')[0]);
   assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);
   assert.deepEqual(png,await readFile(new URL('../public'+icon.src,import.meta.url)));
 }
 const sw=await fetch(base+'/service-worker.js');
 assert.equal(sw.status,200);assert.match(sw.headers.get('content-type')!,/text\/javascript/);
 assert.equal(sw.headers.get('cache-control'),'no-store');
 assert.equal((await fetch(base+'/service-worker.js',{method:'POST'})).status,405);
 assert.equal((await fetch(base+'/icons/unknown.png')).status,404);
 assert.equal((await fetch(base+'/api/session')).status,401);
});
