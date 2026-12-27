// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {AddressInfo} from 'node:net';
import {get} from 'node:http';
import {createDesktopApp,readDesktopURL,saveDesktopURL,validateDesktopURL} from '../src/server/desktop.ts';
test('desktop settings only persist a validated server URL',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'primuse-desktop-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'settings.json');
 assert.equal(await readDesktopURL(file),null);
 await saveDesktopURL(file,'http://192.168.1.200:4533/');
 assert.equal(await readDesktopURL(file),'http://192.168.1.200:4533');
 assert.deepEqual(JSON.parse(await readFile(file,'utf8')),{navidromeURL:'http://192.168.1.200:4533'});
 for(const url of ['file:///etc/passwd','http://user:password@server','https://server/?apiKey=test','https://server/#fragment','no URL'])assert.throws(()=>validateDesktopURL(url));
});
test('desktop rejects non-loopback host headers and cross-site requests',async t=>{
 const app=createDesktopApp('http://127.0.0.1:1');
 await new Promise<void>(resolve=>app.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise<void>((resolve,reject)=>app.close(e=>e?reject(e):resolve())));
 const address=app.address() as AddressInfo;
 assert.equal(address.address,'127.0.0.1');
 const base='http://127.0.0.1:'+address.port;
 assert.equal((await fetch(base+'/api/health')).status,200);
 const wrongHost=await new Promise<number|undefined>((resolve,reject)=>get(base+'/api/health',{headers:{Host:'malicious.example'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject));
 assert.equal(wrongHost,403);
 assert.equal((await fetch(base+'/api/health',{headers:{Origin:'https://malicious.example'}})).status,403);
 assert.equal((await fetch(base+'/api/session')).status,401);
});
