// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {AddressInfo} from 'node:net';
import {get,createServer,type Server} from 'node:http';
import {createDesktopApp,readDesktopURL,readDesktopSettings,saveDesktopMapping,saveDesktopURL,validateDesktopURL} from '../src/server/desktop.ts';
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

test('desktop music mapping is explicit, non-secret and invalidated when changing servers',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'primuse-desktop-mapping-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'settings.json');
 await assert.rejects(saveDesktopMapping(file,{sourcePrefix:'/music',mountRoot:dir,username:'owner'}));
 await saveDesktopURL(file,'http://server-one:4533');
 await saveDesktopMapping(file,{sourcePrefix:'/music',mountRoot:dir,username:'owner'});
 assert.deepEqual((await readDesktopSettings(file))?.pathMapping,{sourcePrefix:'/music',mountRoot:dir,username:'owner'});
 await saveDesktopURL(file,'http://server-one:4533/');
 assert.ok((await readDesktopSettings(file))?.pathMapping);
 await saveDesktopURL(file,'http://server-two:4533');
 assert.equal((await readDesktopSettings(file))?.pathMapping,undefined);
 await saveDesktopMapping(file,{sourcePrefix:'/music',mountRoot:dir,username:'owner'});
 await saveDesktopMapping(file,null);
 assert.equal((await readDesktopSettings(file))?.pathMapping,undefined);
});

test('desktop mapping preview uses the configured account and exact upstream song ID',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'primuse-desktop-preview-'));
 const bytes=Buffer.from('Synthetic no-audio fixture');
 await writeFile(join(dir,'track.m4a'),bytes);
 const listen=async(server:Server)=>{await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));return 'http://127.0.0.1:'+(server.address() as AddressInfo).port;};
 const upstream=createServer((req,res)=>{
   const u=new URL(req.url!,'http://local.invalid');
   const data=u.pathname.endsWith('getUser.view')?{user:{username:u.searchParams.get('u'),adminRole:true}}:u.pathname.endsWith('getSong.view')?{song:{id:u.searchParams.get('id'),path:'/music/track.m4a',size:bytes.length}}:{};
   res.end(JSON.stringify({'subsonic-response':{status:'ok',...data}}));
 });
 const upstreamURL=await listen(upstream);
 const app=createDesktopApp(upstreamURL,undefined,{sourcePrefix:'/music',mountRoot:dir,username:'owner'});
 const base=await listen(app);
 t.after(async()=>{for(const server of [app,upstream])await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(dir,{recursive:true,force:true});});
 async function login(username:string){
  const response=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password:'mock'})});
  return {headers:{Cookie:response.headers.get('set-cookie')!.split(';')[0]}};
 }
 const owner=await login('owner'),guest=await login('guest');
 assert.equal((await (await fetch(base+'/api/settings/status',owner)).json()).metadataConfigured,true);
 assert.equal((await (await fetch(base+'/api/settings/status',guest)).json()).metadataConfigured,false);
 assert.equal((await fetch(base+'/api/metadata/preview?id=one',guest)).status,403);
 const result=await fetch(base+'/api/metadata/preview?id=one',owner);
 assert.equal(result.status,200);
 assert.equal((await result.json()).mappedPath,join(dir,'track.m4a'));
 assert.deepEqual(await readFile(join(dir,'track.m4a')),bytes);
});

test('explicit backup root is outside mapped library, preserved only for same server and mapping',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'primuse-desktop-backup-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'settings.json'),music=join(dir,'music'),backup=join(dir,'backups');
 const mapping={sourcePrefix:'/music',mountRoot:music,username:'owner'};
 await saveDesktopURL(file,'http://server-one:4533');
 await assert.rejects(saveDesktopMapping(file,mapping,join(music,'backups')));
 await saveDesktopMapping(file,mapping,backup);
 assert.equal((await readDesktopSettings(file))?.tagBackupRoot,backup);
 await saveDesktopURL(file,'http://server-one:4533/');
 assert.equal((await readDesktopSettings(file))?.tagBackupRoot,backup);
 await saveDesktopMapping(file,mapping);
 assert.equal((await readDesktopSettings(file))?.tagBackupRoot,undefined);
 await saveDesktopMapping(file,mapping,backup);
 await saveDesktopURL(file,'http://server-two:4533');
 assert.equal((await readDesktopSettings(file))?.tagBackupRoot,undefined);
});
