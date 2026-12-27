// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer, type Server} from 'node:http';
import {createHash} from 'node:crypto';
import {createApp} from '../src/server/http.ts';
import {Sessions, sessionId, sessionCookie} from '../src/server/sessions.ts';

async function listen(server: Server): Promise<string> {
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address=server.address();
  if (!address || typeof address==='string') throw new Error('No address');
  return 'http://127.0.0.1:'+address.port;
}
async function close(server: Server) { await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
test('session expiry, capacity and cookie policy',()=>{
  let now=0; const sessions=new Sessions(()=>now,1);
  const id=sessions.create({username:'demo',password:'secret'});
  assert.equal(sessionId(sessionCookie(id,true)),id);
  assert.match(sessionCookie(id,true),/HttpOnly; SameSite=Strict; Max-Age=86400; Secure/);
  assert.throws(()=>sessions.create({username:'x',password:'y'}));
  now=86400000;
  assert.equal(sessions.get(id),undefined);
  const other=sessions.create({username:'second',password:'secret'});
  sessions.revoke(other);
  assert.equal(sessions.get(other),undefined);
});
test('authenticated API, strict routing, pagination, streaming and logout',async t=>{
  const mock=createServer((req,res)=>{
    const url=new URL(req.url ?? '/', 'http://mock.invalid');
    const params=url.searchParams;
    const token=createHash('md5').update('secret'+params.get('s')).digest('hex');
    const json=(value: unknown)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({'subsonic-response':value}));};
    if (params.get('t')!==token || params.get('u')!=='demo') return json({status:'failed',error:{code:40}});
    switch(url.pathname){
      case '/music/rest/ping.view': return json({status:'ok'});
      case '/music/rest/search3.view':
        assert.equal(params.get('songCount'),'2');
        assert.equal(params.get('songOffset'),'3');
        assert.equal(params.get('query'),'A & B');
        return json({status:'ok',searchResult3:{song:{id:'track1',title:'Test track',path:'/private/path',duration:42}}});
      case '/music/rest/getLyricsBySongId.view':
        assert.equal(params.get('id'),'track1');
        return json({status:'ok',lyricsList:{structuredLyrics:[{synced:true,line:[{start:1500,value:'Synthetic test phrase'}]}]}});
      case '/music/rest/getAlbumList2.view': return json({status:'ok',albumList2:{album:[{id:'album1',name:'Test album'}]}});
      case '/music/rest/getAlbum.view': return json({status:'ok',album:{id:'album1',name:'Test album',song:[{id:'track1',title:'Test track'}]}});
      case '/music/rest/stream.view':
        assert.equal(params.get('id'),'track1'); assert.equal(req.headers.range,'bytes=0-3');
        res.writeHead(206,{'Content-Type':'audio/mpeg','Content-Length':'4','Content-Range':'bytes 0-3/4','Accept-Ranges':'bytes'});
        return res.end(Buffer.from([1,2,3,4]));
      case '/music/rest/getCoverArt.view':
        res.writeHead(200,{'Content-Type':'text/html'});return res.end('<script>throw 1</script>');
      default: res.writeHead(404);res.end();
    }
  });
  const upstream=await listen(mock);
  const app=createApp({navidromeURL:upstream+'/music',secureCookie:false});
  const base=await listen(app);
  t.after(async()=>{await close(app);await close(mock);});
  const request=(path:string,options:RequestInit={})=>fetch(base+path,options);
  assert.equal((await request('/api/search')).status,401);
  assert.equal((await request('/api/lyrics?id=track1')).status,401);
  assert.equal((await request('/api/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://different.invalid'},body:'{}'})).status,403);
  assert.equal((await request('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'demo',password:'wrong'})})).status,401);
  const login=await request('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'demo',password:'secret',server:'https://not-allowed.invalid'})});
  assert.equal(login.status,200); assert.deepEqual(await login.json(),{username:'demo'});
  const cookie=login.headers.get('set-cookie')!.split(';')[0];
  const authed={headers:{Cookie:cookie}};
  assert.deepEqual(await (await request('/api/session',authed)).json(),{username:'demo'});
  assert.equal((await request('/api/settings/status')).status,401);
  assert.equal((await request('/api/settings/test')).status,401);
  assert.deepEqual(await (await request('/api/settings/status',authed)).json(),{source:'Navidrome',deployment:'hosted',metadataConfigured:false,metadataWriteConfigured:false,motionConfigured:false});
  assert.deepEqual(await (await request('/api/settings/test',authed)).json(),{connected:true});
  const result=await (await request('/api/search?q=A+%26+B&offset=3&limit=2',authed)).json();
  assert.equal(result.songs[0].id,'track1'); assert.equal(result.songs[0].path,undefined);
  assert.equal(result.hasMore,false);
  assert.deepEqual((await (await request('/api/lyrics?id=track1',authed)).json()).lines,[{start:1.5,text:'Synthetic test phrase'}]);
  assert.equal((await request('/api/lyrics',authed)).status,400);
  assert.equal((await request('/api/search?limit=101',authed)).status,400);
  assert.equal((await request('/api/stream?id=track1',{headers:{Cookie:cookie,Range:'bytes=0-3,7-9'}})).status,400);
  const stream=await request('/api/stream?id=track1',{headers:{Cookie:cookie,Range:'bytes=0-3'}});
  assert.equal(stream.status,206); assert.equal(stream.headers.get('content-range'),'bytes 0-3/4');
  assert.deepEqual([...new Uint8Array(await stream.arrayBuffer())],[1,2,3,4]);
  assert.equal((await request('/api/cover?id=cover1',authed)).status,502);
  assert.equal((await (await request('/api/albums',authed)).json()).albums[0].id,'album1');
  assert.equal((await (await request('/api/album?id=album1',authed)).json()).songs[0].id,'track1');
  assert.equal((await request('/api/anything?url=https://not-allowed.invalid',authed)).status,404);
  assert.equal((await request('/api/logout',{method:'POST',headers:{Cookie:cookie}})).status,200);
  assert.equal((await request('/api/session',authed)).status,401);
});

test('frontend assets are public, constrained and protected by CSP',async t=>{
  const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const root=await mkdtemp(join(tmpdir(),'primuse-web-'));
  await mkdir(join(root,'assets'));await writeFile(join(root,'index.html'),'<html>Test</html>');await writeFile(join(root,'assets','index-123.js'),'void 0');
  const app=createApp({navidromeURL:'http://127.0.0.1:1',frontendRoot:root});
  const base=await listen(app);t.after(async()=>{await close(app);await rm(root,{recursive:true,force:true});});
  const index=await fetch(base);assert.equal(index.status,200);assert.match(index.headers.get('content-security-policy')!,/script-src 'self'/);assert.equal(await index.text(),'<html>Test</html>');
  const asset=await fetch(base+'/assets/index-123.js');assert.equal(asset.status,200);assert.match(asset.headers.get('cache-control')!,/immutable/);
  assert.equal((await fetch(base+'/assets/index-123.js',{method:'HEAD'})).status,200);
  assert.equal((await fetch(base+'/assets/%2e%2e%2findex.html')).status,404);
  assert.equal((await fetch(base+'/api/albums')).status,401);
});
