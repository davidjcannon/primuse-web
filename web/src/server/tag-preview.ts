// SPDX-License-Identifier: AGPL-3.0-only
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {mkdtemp,open,rm,type FileHandle} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LibraryError} from './library.ts';
import type {PathMapping} from './path-mapping.ts';
import type {Navidrome,Credentials} from './navidrome.ts';
import {fields,customName,normalizedField,type Field,type CustomTag} from '../core/tag-fields.ts';
const script=fileURLToPath(new URL('./m4a-preview.py',import.meta.url));
type TagValues=Partial<Record<Field,string[]>>;
const MAX_SOURCE=128*1024*1024;
export const pythonCommand=process.platform==='win32'?'py':'python3';
export const pythonArgs=process.platform==='win32'?['-3']:[];
function changes(value:unknown):TagValues{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new LibraryError(400,'Provide tag changes.');
 const input=value as Record<string,unknown>,out:TagValues={};
 for(const [key,values] of Object.entries(input)){
   if(!fields.includes(key as Field)||!Array.isArray(values)||values.length>32||values.some(v=>typeof v!=='string'||v.length>512||!v.trim()||/[\x00-\x1f\x7f]/.test(v)))throw new LibraryError(400,'Invalid tag field or value.');
   if((key==='title'||key==='artist')&&!values.length)throw new LibraryError(400,'Title and artist cannot be cleared.');
   try{out[key as Field]=normalizedField(key as Field,values);}catch(e){throw new LibraryError(400,e instanceof Error?e.message:'Invalid numeric tag.');}
 }
 return out;
}
function customChanges(value:unknown):CustomTag[]{
 if(!Array.isArray(value)||value.length>24)throw new LibraryError(400,'Use up to 24 custom tag changes at a time.');
 const seen=new Set<string>();
 return value.map(item=>{
  if(!item||typeof item!=='object'||Object.keys(item).length!==2||!Array.isArray(item.values)||item.values.length>32||item.values.some((v:unknown)=>typeof v!=='string'||v.length>512||!v.trim()||/[\x00-\x1f\x7f]/.test(v)))throw new LibraryError(400,'Invalid custom tag values.');
  let name:string;try{name=customName(item.name);}catch(e){throw new LibraryError(400,e instanceof Error?e.message:'Invalid custom tag name.');}
  if(seen.has(name))throw new LibraryError(400,'Duplicate custom tag name.');
  seen.add(name);
  return {name,values:item.values};
 });
}
function helper(input:unknown):Promise<Record<string,unknown>>{
 return new Promise((resolve,reject)=>{
   const child=execFile(pythonCommand,[...pythonArgs,script],{timeout:30000,maxBuffer:256*1024,windowsHide:true},(error,stdout)=>{
     try{
       const data=JSON.parse(stdout);
       if(error||data?.error)reject(new LibraryError(409,typeof data?.error==='string'&&data.error.length<256?data.error:'Unable to verify M4A metadata.'));
       else if(!data||typeof data!=='object'||Array.isArray(data)||typeof data.revision!=='string')reject(new LibraryError(503,'Invalid metadata preview result.'));
       else resolve(data);
     }catch{reject(new LibraryError(503,'Metadata preview helper unavailable. Install Python 3 and Mutagen.'));}
   });
   child.stdin?.on('error',()=>{});child.stdin?.end(JSON.stringify(input));
 });
}
async function copyVerified(source:FileHandle,path:string,size:number){
 const output=await open(path,'wx',0o600),hash=createHash('sha256');
 try{
   const buffer=Buffer.alloc(1024*1024);let position=0;
   while(position<size){
     const {bytesRead}=await source.read(buffer,0,Math.min(buffer.length,size-position),position);
     if(!bytesRead)throw new LibraryError(409,'Mapped file changed while copying.');
     hash.update(buffer.subarray(0,bytesRead));
     let written=0;while(written<bytesRead){const result=await output.write(buffer,written,bytesRead-written,position+written);if(!result.bytesWritten)throw new LibraryError(503,'Could not write local preview copy.');written+=result.bytesWritten;}
     position+=bytesRead;
   }
   if((await source.read(buffer,0,1,size)).bytesRead!==0)throw new LibraryError(409,'Mapped file changed while copying.');
   return hash.digest('hex');
 }finally{await output.close();}
}
export class TagPreview {
 private readonly mapping:PathMapping;
 constructor(mapping:PathMapping){this.mapping=mapping;}
 async read(upstream:Navidrome,auth:Credentials,id:string,body?:unknown){
   let proposal:TagValues|undefined,custom:CustomTag[]|undefined,revision:string|undefined;
   if(body!==undefined){
     const input=body as Record<string,unknown>|null;
     if(typeof input?.revision!=='string'||!/^[a-f0-9]{64}$/.test(input.revision))throw new LibraryError(400,'Load current tags before previewing.');
     revision=input.revision;proposal=changes(input.changes??{});custom=customChanges(input.customChanges??[]);
     if(!Object.keys(proposal).length&&!custom.length)throw new LibraryError(400,'No tag changes requested.');
   }
   return this.mapping.withVerifiedFile(upstream,auth,id,async ({file,mapping,catalog})=>{
     if(mapping.extension!=='.m4a')throw new LibraryError(409,'Tag preview currently supports M4A files only.');
     if(mapping.size>MAX_SOURCE)throw new LibraryError(409,'File exceeds the metadata preview size limit.');
     const directory=await mkdtemp(join(tmpdir(),'primuse-tag-preview-'));
     try{
       const path=join(directory,'proposal.m4a');
       const sourceRevision=await copyVerified(file,path,mapping.size);
       if(revision&&revision!==sourceRevision)throw new LibraryError(409,'File changed since tags were loaded. Reload before previewing.');
       const result=await helper({path,sourceRevision,catalog,changes:proposal,customChanges:custom,revision});
       return {...result,id,readOnly:true};
     }finally{await rm(directory,{recursive:true,force:true});}
   });
 }
}
