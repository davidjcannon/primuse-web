// SPDX-License-Identifier: AGPL-3.0-only
// Read-only mapping of an upstream song ID to an explicitly mounted library.
// This is not a write authorization or proof of embedded metadata identity.
import {constants} from 'node:fs';
import {lstat,open,realpath,type FileHandle} from 'node:fs/promises';
import type {BigIntStats} from 'node:fs';
import {resolve} from 'node:path';
import {validateMapping,mappedPath,sameCanonicalPath,type PathMappingConfig} from './path-policy.ts';
export type {PathMappingConfig} from './path-policy.ts';
import type {Credentials,Navidrome} from './navidrome.ts';
import {LibraryError} from './library.ts';

const fail=(message:string,status=409):never=>{throw new LibraryError(status,message);};
type VerifiedFile={file:FileHandle;mapping:{id:string;reportedPath:unknown;mappedPath:string;relativePath:string;size:number;extension:string;readOnly:true};catalog:{title:unknown;artist:unknown;album:unknown}};
const unchanged=(before:BigIntStats,after:BigIntStats)=>after.isFile()&&after.nlink===1n&&after.dev===before.dev&&after.ino===before.ino&&after.size===before.size&&after.mtimeNs===before.mtimeNs&&after.ctimeNs===before.ctimeNs;
export class PathMapping {
  private readonly policy:ReturnType<typeof validateMapping>;
  private active=false;
  constructor(config:PathMappingConfig){this.policy=validateMapping(config);}
  get musicRoot(){return this.policy.root;}
  available(auth:Credentials){return auth.username===this.policy.username;}
  async requireAdmin(upstream:Navidrome,auth:Credentials){
    if(!this.available(auth))return fail('Metadata preview is not enabled for this account.',403);
    const response=await upstream.json('getUser',auth,{username:auth.username});
    const user=response.user as Record<string,unknown>|null;
    if(!user||user.username!==auth.username||user.adminRole!==true)return fail('Metadata preview requires a Navidrome administrator.',403);
  }
  async preview(upstream:Navidrome,auth:Credentials,id:string){
    return this.withVerifiedFile(upstream,auth,id,async value=>value.mapping);
  }
  async withVerifiedFile<T>(upstream:Navidrome,auth:Credentials,id:string,work:(value:VerifiedFile)=>Promise<T>,replacement=false):Promise<T>{
    if(this.active)return fail('Another metadata mapping check is running.',503);
    this.active=true;
    try{return await this.check(upstream,auth,id,work,replacement);}finally{this.active=false;}
  }
  private async check<T>(upstream:Navidrome,auth:Credentials,id:string,work:(value:VerifiedFile)=>Promise<T>,replacement:boolean){
    await this.requireAdmin(upstream,auth);
    const response=await upstream.json('getSong',auth,{id});
    const song=response.song as Record<string,unknown>|null;
    if(!song||song.id!==id)return fail('Song identity could not be verified.',502);
    const {tail,target,extension}=mappedPath(this.policy,song.path);
    const root=this.policy.root;
    const size=song.size;
    if(typeof size!=='number'||!Number.isSafeInteger(size)||size<=0)return fail('Navidrome did not report a usable file size.');
    // Verify each component without following symlinks. Open only a regular,
    // single-link file and compare inode + size again after opening.
    try{
      const canonicalRoot=await realpath(root);
      if(!sameCanonicalPath(canonicalRoot,root)||!(await lstat(root)).isDirectory())return fail('Music mount must be a real directory, not a symbolic link.');
      let path=root;
      for(const part of tail.slice(0,-1)){
        path=resolve(path,part);
        if(!(await lstat(path)).isDirectory())return fail('A mapped directory is not a real directory.');
      }
      const before=await lstat(target,{bigint:true});
      if(!before.isFile()||before.nlink!==1n||before.ino===0n)return fail('Mapped file is not a regular single-link file.');
      if(!sameCanonicalPath(await realpath(target),target))return fail('Mapped path contains a symbolic link.');
      const file=await open(target,constants.O_RDONLY|(process.platform==='win32'?0:constants.O_NOFOLLOW|constants.O_NONBLOCK));
      try{
        const actual=await file.stat({bigint:true});
        if(!unchanged(before,actual)||!sameCanonicalPath(await realpath(target),target))return fail('Mapped file changed during validation.');
        if(actual.size!==BigInt(size))return fail('File size differs from Navidrome. Rescan and verify the path.');
        const result=await work({file,mapping:{id,reportedPath:song.path,mappedPath:target,relativePath:tail.join('/'),size,extension,readOnly:true},catalog:{title:song.title,artist:song.artist,album:song.album}});
        if(!replacement&&(!unchanged(before,await file.stat({bigint:true}))||!unchanged(before,await lstat(target,{bigint:true}))||!sameCanonicalPath(await realpath(target),target)))return fail('Mapped file changed during verification.');
        return result;
      }finally{await file.close();}
    }catch(error){
      if(error instanceof LibraryError)throw error;
      // Never forward raw filesystem errors (which may contain paths).
      return fail('Mapped file could not be opened safely. Check the mount and file permissions.');
    }
  }
}
