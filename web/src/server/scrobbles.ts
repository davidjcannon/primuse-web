// SPDX-License-Identifier: AGPL-3.0-only
import {LibraryError,validId} from './library.ts';
import type {Navidrome,Credentials} from './navidrome.ts';
const TTL=24*60*60*1000;
export class ScrobbleLedger {
  private readonly entries=new Map<string,{expires:number,status:'pending'|'sent'|'uncertain'}>();
  async submit(upstream:Navidrome,auth:Credentials,body:unknown,now=Date.now()){
    const input=body as Record<string,unknown>|null;
    const id=validId(input?.id),playId=input?.playId,time=input?.time;
    if(typeof playId!=='string'||!/^[a-f0-9-]{36}$/i.test(playId)||typeof time!=='number'||!Number.isSafeInteger(time)||time>now+60_000||time<now-TTL)throw new LibraryError(400,'Invalid playback receipt');
    for(const [key,entry] of this.entries)if(entry.expires<=now&&entry.status!=='pending')this.entries.delete(key);
    const key=JSON.stringify([auth.username,playId]);
    const prior=this.entries.get(key);
    if(prior)return {status:prior.status,duplicate:true};
    if(this.entries.size>=4096)throw new LibraryError(503,'Scrobble ledger is full');
    const receipt={expires:now+TTL,status:'pending' as 'pending'|'sent'|'uncertain'};
    this.entries.set(key,receipt);
    try{
      await upstream.json('scrobble',auth,{id,time:String(time),submission:'true'});
      receipt.status='sent';
    }catch{
      // An upstream timeout may have applied the write. Do not automatically retry.
      receipt.status='uncertain';
    }
    return {status:receipt.status,duplicate:false};
  }
}
