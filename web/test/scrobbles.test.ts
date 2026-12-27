// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ScrobbleLedger} from '../src/server/scrobbles.ts';
import {LibraryError} from '../src/server/library.ts';
import type {Navidrome,Credentials} from '../src/server/navidrome.ts';

const auth={username:'demo',password:'not-stored'};
const now=Date.UTC(2026,11,26);
const one='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const two='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const three='cccccccc-cccc-cccc-cccc-cccccccccccc';
const body={id:'track1',playId:one,time:now};
function fake(send:(user:Credentials)=>Promise<Record<string,unknown>>):Navidrome{
  return {json:async(method:string,user:Credentials,params:Record<string,string>)=>{
    assert.equal(method,'scrobble');assert.equal(params.submission,'true');return send(user);
  }} as Navidrome;
}

test('dedup is case insensitive and exact event duplicates do not reach upstream twice',async()=>{
  const ledger=new ScrobbleLedger();let sent=0;
  const upstream=fake(async()=>{sent++;return {};});
  assert.deepEqual(await ledger.submit(upstream,auth,body,now),{status:'sent',duplicate:false});
  assert.deepEqual(await ledger.submit(upstream,auth,{...body,playId:one.toUpperCase()},now),{status:'sent',duplicate:true});
  assert.deepEqual(await ledger.submit(upstream,auth,{...body,playId:two},now),{status:'sent',duplicate:true});
  assert.equal(sent,1);
  await assert.rejects(ledger.submit(upstream,auth,{...body,id:'track2'},now),(error:unknown)=>error instanceof LibraryError&&error.status===409);
  await assert.rejects(ledger.submit(upstream,auth,{...body,playId:'-'.repeat(36)},now),(error:unknown)=>error instanceof LibraryError&&error.status===400);
  // Repeated plays and another account must remain independent.
  assert.equal((await ledger.submit(upstream,auth,{...body,playId:three,time:now+1},now)).duplicate,false);
  assert.equal((await ledger.submit(upstream,{...auth,username:'other'},body,now)).duplicate,false);
  assert.equal(sent,3);
});

test('concurrent and uncertain exact events cannot cause a second submission',async()=>{
  const ledger=new ScrobbleLedger();let sent=0;let resolve!:()=>void;
  const outstanding=new Promise<void>(r=>{resolve=r;});
  const upstream=fake(async()=>{sent++;await outstanding;throw new Error('timeout');});
  const first=ledger.submit(upstream,auth,body,now);
  assert.deepEqual(await ledger.submit(upstream,auth,{...body,playId:two},now),{status:'pending',duplicate:true});
  resolve();
  assert.deepEqual(await first,{status:'uncertain',duplicate:false});
  assert.deepEqual(await ledger.submit(upstream,auth,{...body,playId:three},now),{status:'uncertain',duplicate:true});
  assert.equal(sent,1);
});

test('expired records are removed from both indexes',async()=>{
  const ledger=new ScrobbleLedger();let sent=0;
  const upstream=fake(async()=>{sent++;return {};});
  await ledger.submit(upstream,auth,body,now);
  const tomorrow=now+24*60*60*1000;
  assert.equal((await ledger.submit(upstream,auth,{...body,time:tomorrow},tomorrow)).duplicate,false);
  assert.equal(sent,2);
});
