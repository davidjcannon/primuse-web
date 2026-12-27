// SPDX-License-Identifier: AGPL-3.0-only
import {LibraryError} from './library.ts';
import type {Credentials,Navidrome} from './navidrome.ts';
const LIMIT=12*1024*1024;
async function bounded(response:Response,max:number):Promise<Buffer>{
  const length=response.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max)){await response.body?.cancel();throw new Error('Response too large');}
  const reader=response.body?.getReader();if(!reader)throw new Error('Empty response');
  let size=0;const chunks:Uint8Array[]=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw new Error('Response too large');chunks.push(value);}return Buffer.concat(chunks);}
  finally{await reader.cancel().catch(()=>{});}
}
export class MotionBridge {
  private readonly lookup:URL;
  private readonly videoPrefix:string;
  private pending=0;
  constructor(url:string){
    this.lookup=new URL(url);
    // Only a configured Canvas bridge compatible endpoint, not arbitrary providers.
    const match=/^((?:\/[A-Za-z0-9_-]+)*?)(?:\/private\/[A-Za-z0-9_-]{32,128})?\/api\/canvas$/.exec(this.lookup.pathname);
    if(!['http:','https:'].includes(this.lookup.protocol)||this.lookup.username||this.lookup.password||this.lookup.search||this.lookup.hash||!match)throw Error('Invalid CANVAS_BRIDGE_LOOKUP_URL');
    this.videoPrefix=match[1]+'/video/';
  }
  private allowedVideo(value:unknown):URL|null{
    if(typeof value!=='string'||value.length>8192)return null;
    try{
      const url=new URL(value);
      if(url.origin!==this.lookup.origin||url.username||url.password||url.search||url.hash||!url.pathname.startsWith(this.videoPrefix))return null;
      const token=url.pathname.slice(this.videoPrefix.length);
      if(!/^[A-Za-z0-9_-]+\.[a-f0-9]{64}\.mp4$/.test(token))return null;
      return url;
    }catch{return null;}
  }
  async video(upstream:Navidrome,auth:Credentials,id:string,signal:AbortSignal):Promise<Buffer|null>{
    if(this.pending>=2)throw new LibraryError(503,'Motion artwork is busy');
    this.pending++;
    try{
      const data=await upstream.json('getSong',auth,{id});
      const song=data.song as Record<string,unknown>|null;
      if(!song||song.id!==id)throw new LibraryError(502,'Song identity could not be verified');
      if(signal.aborted)return null;
      const title=song.title,artist=song.artist,album=song.album??'';
      if([title,artist,album].some(x=>typeof x!=='string'||x.length>400)||!String(title).trim()||!String(artist).trim())return null;
      const url=new URL(this.lookup);
      url.search=new URLSearchParams({song:String(title),artist:String(artist),album:String(album)}).toString();
      const response=await fetch(url,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),headers:{Accept:'application/json'}});
      if(!response.ok){await response.body?.cancel();throw new Error('Lookup failed');}
      const json=JSON.parse((await bounded(response,512*1024)).toString('utf8'));
      if(!Array.isArray(json?.candidates))throw new Error('Invalid response');
      if(!json.candidates.length)return null;
      const video=json.candidates.slice(0,8).map((x:unknown)=>this.allowedVideo((x as {url?:unknown}|null)?.url)).find(Boolean);
      if(!video)throw new Error('Invalid motion artwork URL');
      const media=await fetch(video,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(35000)]),headers:{Accept:'video/mp4'}});
      if(!media.ok||media.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='video/mp4'){await media.body?.cancel();throw new Error('Invalid media type');}
      const bytes=await bounded(media,LIMIT);
      if(bytes.length<16||bytes.subarray(4,8).toString()!=='ftyp')throw new Error('Invalid MP4');
      return bytes;
    }catch(error){if(error instanceof LibraryError)throw error;throw new LibraryError(502,'Motion artwork unavailable');}
    finally{this.pending--;}
  }
}
