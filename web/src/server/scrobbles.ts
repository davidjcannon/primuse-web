// SPDX-License-Identifier: AGPL-3.0-only
import {LibraryError,validId} from './library.ts';
import type {Navidrome,Credentials} from './navidrome.ts';

const TTL=24*60*60*1000;
const MAX_RECEIPTS=4096;
type Receipt={id:string;time:number;eventKey:string;expires:number;status:'pending'|'sent'|'uncertain'};

export class ScrobbleLedger {
  private readonly entries=new Map<string,Receipt>();
  private readonly events=new Map<string,Receipt>();

  async submit(upstream:Navidrome,auth:Credentials,body:unknown,now=Date.now()){
    const input=body as Record<string,unknown>|null;
    const id=validId(input?.id),playId=input?.playId,time=input?.time;
    if(typeof playId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(playId)||typeof time!=='number'||!Number.isSafeInteger(time)||time>now+60_000||time<now-TTL)throw new LibraryError(400,'Invalid playback receipt');
    for(const [key,entry] of this.entries)if(entry.expires<=now&&entry.status!=='pending'){
      this.entries.delete(key);
      this.events.delete(entry.eventKey);
    }
    const key=JSON.stringify([auth.username,playId.toLowerCase()]);
    const eventKey=JSON.stringify([auth.username,id,time]);
    const prior=this.entries.get(key);
    if(prior){
      if(prior.id!==id||prior.time!==time)throw new LibraryError(409,'Playback receipt was already used for a different listen');
      return {status:prior.status,duplicate:true};
    }
    // A duplicate event may arrive from a second tab with a different receipt ID.
    // Match exact timestamps only; legitimate repeated plays remain separate.
    const duplicate=this.events.get(eventKey);
    if(duplicate)return {status:duplicate.status,duplicate:true};
    if(this.entries.size>=MAX_RECEIPTS)throw new LibraryError(503,'Scrobble ledger is full');
    const receipt:Receipt={id,time,eventKey,expires:now+TTL,status:'pending'};
    this.entries.set(key,receipt);
    this.events.set(eventKey,receipt);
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
