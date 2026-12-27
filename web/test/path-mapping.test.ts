// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type Server} from 'node:http';
import {mkdtemp,mkdir,writeFile,symlink,link,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server/http.ts';
import {PathMapping} from '../src/server/path-mapping.ts';
async function listen(s:Server){await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));const a=s.address();if(!a||typeof a==='string')throw Error('No server');return 'http://127.0.0.1:'+a.port;}

test('metadata preview verifies admin, exact song ID, prefix, canonical path and file size without writing',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'primuse-mapping-')),root=join(temp,'library');
  await mkdir(join(root,'2025'),{recursive:true});await mkdir(join(temp,'outside'));
  const data=Buffer.from('Synthetic fixture - no audio');
  const track=join(root,'2025','Example - Test.m4a');
  await writeFile(track,data);
  await writeFile(join(temp,'outside','outside.m4a'),data);
  await symlink(join(temp,'outside'),join(root,'directory-link'));
  await symlink(join(temp,'outside','outside.m4a'),join(root,'file-link.m4a'));
  await writeFile(join(root,'hard.m4a'),data);await link(join(root,'hard.m4a'),join(temp,'outside','hard-copy.m4a'));
  await mkdir(join(root,'directory.m4a'));
  let path='/music/2025/Example - Test.m4a',size=data.length,mismatch=false,admin=true,songRequests=0;
  const upstream=createServer((req,res)=>{
    const u=new URL(req.url??'/','http://mock.invalid'),username=u.searchParams.get('u');
    let response={};
    if(u.pathname.endsWith('getUser.view'))response={user:{username,adminRole:admin&&username==='owner'}};
    if(u.pathname.endsWith('getSong.view')){songRequests++;response={song:{id:mismatch?'different':u.searchParams.get('id'),path,size}};}
    res.end(JSON.stringify({'subsonic-response':{status:'ok',...response}}));
  });
  const navidromeURL=await listen(upstream);
  const app=createApp({navidromeURL,secureCookie:false,pathMapping:{sourcePrefix:'/music',mountRoot:root,username:'owner'}});
  const base=await listen(app);
  t.after(async()=>{for(const s of [app,upstream])await new Promise<void>(r=>s.close(()=>r()));await rm(temp,{recursive:true,force:true});});
  const login=async(username:string)=>{
    const response=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password:'test'})});
    return {headers:{Cookie:response.headers.get('set-cookie')!.split(';')[0]}};
  };
  const check=(auth?:RequestInit)=>fetch(base+'/api/metadata/preview?id=track',auth);
  assert.equal((await check()).status,401);
  const guest=await login('guest');
  assert.deepEqual(await (await fetch(base+'/api/metadata/status',guest)).json(),{available:false,readOnly:true});
  assert.equal((await check(guest)).status,403);
  const owner=await login('owner');admin=false;
  assert.equal((await check(owner)).status,403);
  assert.equal(songRequests,0);
  admin=true;
  assert.deepEqual(await (await fetch(base+'/api/metadata/status',owner)).json(),{available:true,readOnly:true});
  const accepted=await check(owner);assert.equal(accepted.status,200);
  assert.deepEqual(await accepted.json(),{id:'track',reportedPath:path,mappedPath:track,relativePath:'2025/Example - Test.m4a',size:data.length,extension:'.m4a',readOnly:true});
  // User-supplied filesystem parameters are ignored; ID alone controls lookup.
  assert.equal((await fetch(base+'/api/metadata/preview?id=track&path=/etc/passwd',owner)).status,200);
  mismatch=true;assert.equal((await check(owner)).status,502);mismatch=false;
  for(const bad of ['2025/Example - Test.m4a','/music-other/2025/Example - Test.m4a','/music/../outside/outside.m4a','/music/2025//Example - Test.m4a','/music/2025/./Example - Test.m4a','/music/2025\\Example - Test.m4a','/music/directory-link/outside.m4a','/music/file-link.m4a','/music/hard.m4a','/music/directory.m4a','/music/missing.m4a','/music/test.txt']){
    path=bad;const rejected=await check(owner);assert.equal(rejected.status,409,bad);
    assert.ok(!(await rejected.text()).includes(temp));
  }
  path='/music/2025/Example - Test.m4a';size=data.length+1;assert.equal((await check(owner)).status,409);
  size=0;assert.equal((await check(owner)).status,409);
  assert.deepEqual(await readFile(track),data);
  const post=await fetch(base+'/api/metadata/preview',{...owner,method:'POST'});assert.equal(post.status,404);
  assert.throws(()=>new PathMapping({sourcePrefix:'/',mountRoot:root,username:'owner'}));
  assert.throws(()=>new PathMapping({sourcePrefix:'/music',mountRoot:'/',username:'owner'}));
});
