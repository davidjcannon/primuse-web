// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type Server} from 'node:http';
import {createApp} from '../src/server/http.ts';
import {MotionBridge} from '../src/server/motion.ts';
async function listen(s:Server){await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));const a=s.address();if(!a||typeof a==='string')throw Error('No server');return 'http://127.0.0.1:'+a.port;}
test('motion bridge verifies exact lookup metadata, protects credentials and rejects arbitrary URLs',async t=>{
  const token='x'.repeat(32);
  const signature='a'.repeat(64);
  let mode='valid',lookups=0,downloads=0,origin='';
  const mp4=Buffer.from('000000186674797069736f6d00000000','hex'); // Fake container header, not actual video.
  const bridge=createServer((req,res)=>{
    const url=new URL(req.url??'/',origin);
    if(url.pathname==='/canvas/private/'+token+'/api/canvas'){
      lookups++;
      assert.deepEqual(Object.fromEntries(url.searchParams),{song:'Synthetic & test',artist:'Example',album:'Album'});
      const destination=origin+'/canvas/video/abc.'+signature+'.mp4';
      const value=mode==='external'?'http://127.0.0.1:1/canvas/video/abc.'+signature+'.mp4':mode==='badpath'?origin+'/other/video/abc.'+signature+'.mp4':destination;
      return res.end(JSON.stringify({candidates:mode==='missing'?[]:[{url:value}]}));
    }
    if(url.pathname.startsWith('/canvas/video/')){
      downloads++;
      if(mode==='redirect'){res.writeHead(302,{Location:origin+'/forbidden'});return res.end();}
      res.writeHead(200,{'Content-Type':mode==='html'?'text/html':'video/mp4','Content-Length':mode==='oversize'?13*1024*1024:mp4.length});
      return res.end(mp4);
    }
    assert.fail('Unexpected bridge request');
  });
  origin=await listen(bridge);
  const upstream=createServer((req,res)=>{
    const u=new URL(req.url??'/','http://mock.invalid');
    const id=u.searchParams.get('id');
    const song=u.pathname.endsWith('getSong.view')?{song:{id:id==='mismatch'?'wrong':id,title:'Synthetic & test',artist:'Example',album:'Album'}}:{};
    res.end(JSON.stringify({'subsonic-response':{status:'ok',...song}}));
  });
  const upstreamURL=await listen(upstream),app=createApp({navidromeURL:upstreamURL,canvasBridgeURL:origin+'/canvas/private/'+token+'/api/canvas',secureCookie:false});
  const base=await listen(app);
  t.after(async()=>{for(const s of [app,upstream,bridge])await new Promise<void>(r=>s.close(()=>r()));});
  assert.equal((await fetch(base+'/api/motion?id=s1')).status,401);
  const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'demo',password:'test'})});
  const auth={headers:{Cookie:login.headers.get('set-cookie')!.split(';')[0]}};
  assert.deepEqual(await (await fetch(base+'/api/motion/status',auth)).json(),{available:true});
  assert.equal(lookups,0);
  assert.equal((await fetch(base+'/api/motion?id=mismatch',auth)).status,502);
  assert.equal(lookups,0);
  const response=await fetch(base+'/api/motion?id=s1',auth);
  assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'video/mp4');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),mp4);
  assert.equal(downloads,1);
  for(const bad of ['external','badpath']){mode=bad;assert.equal((await fetch(base+'/api/motion?id=s1',auth)).status,502);}
  assert.equal(downloads,1);
  mode='missing';assert.equal((await fetch(base+'/api/motion?id=s1',auth)).status,404);
  for(const bad of ['redirect','html','oversize']){mode=bad;assert.equal((await fetch(base+'/api/motion?id=s1',auth)).status,502);}
  assert.throws(()=>new MotionBridge('https://example.invalid/api/canvas?x=1'));
  assert.throws(()=>new MotionBridge('https://example.invalid/unexpected'));
});
