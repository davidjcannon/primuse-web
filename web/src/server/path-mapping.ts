// SPDX-License-Identifier: AGPL-3.0-only
// Read-only mapping of an upstream song ID to an explicitly mounted library.
// This is not a write authorization or proof of embedded metadata identity.
import {constants} from 'node:fs';
import {lstat,open,realpath} from 'node:fs/promises';
import {isAbsolute,resolve,relative,sep,extname} from 'node:path';
import type {Credentials,Navidrome} from './navidrome.ts';
import {LibraryError} from './library.ts';

const fail=(message:string,status=409):never=>{throw new LibraryError(status,message);};
function pathParts(value:unknown):string[]{
  if(typeof value!=='string'||!value.startsWith('/')||value.length>4096||/[\\\x00-\x1f\x7f]/.test(value))return fail('Navidrome must report an absolute POSIX real path.');
  const parts=value.slice(1).split('/');
  if(parts.some(x=>!x||x==='.'||x==='..'))return fail('Path contains an unsafe or ambiguous segment.');
  return parts;
}
const within=(root:string,path:string)=>{const rel=relative(root,path);return rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel);};
const allowedExtensions=new Set(['.m4a','.mp3','.flac']);

export type PathMappingConfig={sourcePrefix:string;mountRoot:string;username:string};
export class PathMapping {
  private readonly source:string[];
  private readonly root:string;
  private readonly account:string;
  constructor(config:PathMappingConfig){
    this.source=pathParts(config.sourcePrefix);
    if(!isAbsolute(config.mountRoot)||resolve(config.mountRoot)===resolve(sep)||/[\x00-\x1f\x7f]/.test(config.mountRoot))throw Error('Invalid metadata mount root');
    this.root=resolve(config.mountRoot);
    if(!config.username||config.username.length>256||/[\x00-\x1f\x7f]/.test(config.username))throw Error('Invalid metadata account');
    this.account=config.username;
  }
  available(auth:Credentials){return auth.username===this.account;}
  async requireAdmin(upstream:Navidrome,auth:Credentials){
    if(!this.available(auth))return fail('Metadata preview is not enabled for this account.',403);
    const response=await upstream.json('getUser',auth,{username:auth.username});
    const user=response.user as Record<string,unknown>|null;
    if(!user||user.username!==auth.username||user.adminRole!==true)return fail('Metadata preview requires a Navidrome administrator.',403);
  }
  async preview(upstream:Navidrome,auth:Credentials,id:string){
    await this.requireAdmin(upstream,auth);
    const response=await upstream.json('getSong',auth,{id});
    const song=response.song as Record<string,unknown>|null;
    if(!song||song.id!==id)return fail('Song identity could not be verified.',502);
    const parts=pathParts(song.path);
    if(parts.length<=this.source.length||!this.source.every((part,i)=>part===parts[i]))return fail('Reported path is outside the configured Navidrome prefix.');
    const tail=parts.slice(this.source.length);
    const target=resolve(this.root,...tail);
    if(!within(this.root,target))return fail('Mapped path is outside the configured music mount.');
    if(!allowedExtensions.has(extname(target).toLowerCase()))return fail('This file extension is not supported for metadata preview.');
    const size=song.size;
    if(typeof size!=='number'||!Number.isSafeInteger(size)||size<=0)return fail('Navidrome did not report a usable file size.');
    // Verify each component without following symlinks. Open only a regular,
    // single-link file and compare inode + size again after opening.
    try{
      const canonicalRoot=await realpath(this.root);
      if(canonicalRoot!==this.root||!(await lstat(this.root)).isDirectory())return fail('Music mount must be a real directory, not a symbolic link.');
      let path=this.root;
      for(const part of tail.slice(0,-1)){
        path=resolve(path,part);
        if(!(await lstat(path)).isDirectory())return fail('A mapped directory is not a real directory.');
      }
      const before=await lstat(target);
      if(!before.isFile()||before.nlink!==1)return fail('Mapped file is not a regular single-link file.');
      if(await realpath(target)!==target)return fail('Mapped path contains a symbolic link.');
      const file=await open(target,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
      try{
        const actual=await file.stat();
        if(!actual.isFile()||actual.nlink!==1||actual.dev!==before.dev||actual.ino!==before.ino||actual.size!==before.size||await realpath(target)!==target)return fail('Mapped file changed during validation.');
        if(actual.size!==size)return fail('File size differs from Navidrome. Rescan and verify the path.');
      }finally{await file.close();}
      return {id,reportedPath:song.path,mappedPath:target,relativePath:tail.join('/'),size,extension:extname(target).toLowerCase(),readOnly:true};
    }catch(error){
      if(error instanceof LibraryError)throw error;
      // Never forward raw filesystem errors (which may contain paths).
      return fail('Mapped file could not be opened safely. Check the mount and file permissions.');
    }
  }
}
