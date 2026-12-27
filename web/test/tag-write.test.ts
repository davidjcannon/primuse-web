// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,stat,readdir,chmod} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer,type Server} from 'node:http';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createApp} from '../src/server/http.ts';
import {createDesktopApp} from '../src/server/desktop.ts';
import {pythonCommand,pythonArgs} from '../src/server/tag-preview.ts';
import {silentM4A as fixture} from './fixtures/silent-m4a.ts';
const windows=process.platform==='win32';
const enabled=(process.platform==='linux'||windows)&&spawnSync(pythonCommand,[...pythonArgs,'-c','import mutagen.mp4']).status===0;
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
async function listen(s:Server){await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));const a=s.address();if(!a||typeof a==='string')throw Error('Missing address');return 'http://127.0.0.1:'+a.port;}
test('Confirmed M4A save: session-bound one-use preview, durable exact backup, retained original, stale-source rejection, tag verification and rescan',{skip:!enabled},async t=>{
 const root=await mkdtemp(join(windows&&process.env.PRIMUSE_TEST_SMB_ROOT?process.env.PRIMUSE_TEST_SMB_ROOT:process.cwd(),'.primuse-write-test-')),music=join(root,'music'),backups=join(root,'backups'),path=join(music,'test.m4a');
 let preserveRoot=Boolean(windows&&process.env.PRIMUSE_TEST_SMB_ROOT);
 const servers:Server[]=[];
 t.after(async()=>{for(const s of servers)await new Promise<void>(r=>s.close(()=>r()));if(preserveRoot){console.error('FAILED SMB TEST: preserved transaction evidence at '+root);return;}await rm(root,{recursive:true,force:true});});
 await mkdir(music);await mkdir(backups,{mode:0o700});await writeFile(path,fixture,{mode:0o640});
 const original=await readFile(path);
 if(!windows)assert.equal(spawnSync(pythonCommand,[...pythonArgs,'-c','import os,sys;os.setxattr(sys.argv[1], "user.primuse-test", b"keep")',path]).status,0);
 let scans=0;let size=original.length;let admin=true;
 const upstream=createServer((req,res)=>{
  const u=new URL(req.url??'/','http://mock.invalid');if(u.pathname.endsWith('startScan.view'))scans++;
  const data=u.pathname.endsWith('getUser.view')?{user:{username:'owner',adminRole:admin}}:u.pathname.endsWith('getSong.view')?{song:{id:'s1',path:'/music/test.m4a',size,title:'First test track',artist:'Demo artist',album:'Test album'}}:{};
  res.end(JSON.stringify({'subsonic-response':{status:'ok',...data}}));
 });
 servers.push(upstream);
 const url=await listen(upstream),mapping={sourcePrefix:'/music',mountRoot:music,username:'owner'};
 const app=windows?createDesktopApp(url,undefined,mapping,backups):createApp({navidromeURL:url,secureCookie:false,pathMapping:mapping,tagPreview:true,tagBackupRoot:backups});
 servers.push(app);
 const base=await listen(app);
 const login=async()=>{const r=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'owner',password:'test'})});return r.headers.get('set-cookie')!.split(';')[0];};
 const cookie=await login(),other=await login();
 const headers={Cookie:cookie,'Content-Type':'application/json'};
 const read=()=>fetch(base+'/api/metadata/tags?id=s1',{headers});
 const preview=()=>fetch(base+'/api/metadata/tags/preview?id=s1',{method:'POST',headers,body:JSON.stringify({revision:hash(original),changes:{genres:['Rock','Metal','Hardcore']},customChanges:[{name:'MOOD',values:['Energetic']}]})});
 const apply=(token:string,confirm=true,c=cookie)=>fetch(base+'/api/metadata/tags/apply?id=s1',{method:'POST',headers:{...headers,Cookie:c},body:JSON.stringify({token,confirm,rescan:true})});
 let result=await preview();assert.equal(result.status,200,await result.clone().text());
 let proposal=await result.json();assert.equal(typeof proposal.token,'string');
 assert.equal((await apply(proposal.token,false)).status,400);
 assert.equal((await apply(proposal.token,true,other)).status,409);
 assert.deepEqual(await readFile(path),original);
 assert.deepEqual(await readdir(backups),[]);
 // Stale content, even with the same size, cannot be applied.
 const changed=Buffer.from(original);changed[changed.length-1]^=1;await writeFile(path,changed);
 assert.equal((await apply(proposal.token)).status,409);assert.deepEqual(await readFile(path),changed);
 await writeFile(path,original);result=await preview();proposal=await result.json();
 admin=false;assert.equal((await apply(proposal.token)).status,403);admin=true;
 result=await preview();proposal=await result.json();
 // Backup location must remain private; refusal leaves source unchanged.
 if(!windows){await chmod(backups,0o755);assert.equal((await apply(proposal.token)).status,409);assert.deepEqual(await readFile(path),original);
 await chmod(backups,0o700);result=await preview();proposal=await result.json();}
 result=await apply(proposal.token);assert.equal(result.status,200,await result.clone().text());
 const saved=await result.json();assert.equal(saved.saved,true);assert.equal(saved.rescanRequested,true);assert.equal(scans,1);
 const current=await readFile(path);assert.notDeepEqual(current,original);assert.equal(hash(current),saved.revision);
 const folder=join(backups,saved.transaction);
 assert.deepEqual(await readFile(join(folder,'original.m4a')),original);
 const manifest=JSON.parse(await readFile(join(folder,'prepared.json'),'utf8'));
 assert.equal(manifest.originalSHA256,hash(original));assert.equal(manifest.proposedSHA256,hash(current));
 assert.deepEqual(await readFile(join(music,windows?manifest.displaced:manifest.stage)),original);
 assert.equal(JSON.parse(await readFile(join(folder,'committed.json'),'utf8')).savedSHA256,hash(current));
 if(!windows)assert.equal((await stat(path)).mode&0o777,0o640);
 if(!windows)assert.equal(spawnSync(pythonCommand,[...pythonArgs,'-c','import os,sys;assert os.getxattr(sys.argv[1],"user.primuse-test")==b"keep"',path]).status,0);
 assert.equal((await apply(proposal.token)).status,409);assert.equal(scans,1);
 size=current.length;const updated=await read();assert.equal(updated.status,200,await updated.clone().text());
 const info=await updated.json();assert.deepEqual(info.before.genres,['Rock','Metal','Hardcore']);assert.deepEqual(info.beforeCustom.find((x:{name:string})=>x.name==='MOOD').values,['Energetic']);
 preserveRoot=false;
});
