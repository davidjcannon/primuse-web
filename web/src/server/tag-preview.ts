// SPDX-License-Identifier: AGPL-3.0-only
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {mkdtemp,open,rm,readFile,type FileHandle} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LibraryError} from './library.ts';
import type {PathMapping} from './path-mapping.ts';
import type {Navidrome,Credentials} from './navidrome.ts';
import {fields,customName,normalizedField,type Field,type CustomTag} from '../core/tag-fields.ts';
const script=fileURLToPath(new URL('./m4a-preview.py',import.meta.url));
type TagValues=Partial<Record<Field,string[]>>;
const writeScript=fileURLToPath(new URL(process.platform==='win32'?'./m4a-write-windows.py':'./m4a-write.py',import.meta.url));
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
type Permit={session:string;id:string;expires:number;body:unknown;proposalRevision:string};
function writeHelper(input:Record<string,unknown>):Promise<{saved:true;transaction:string;revision:string}>{
 return new Promise((resolve,reject)=>{
  const child=execFile(pythonCommand,[...pythonArgs,writeScript],{timeout:120000,maxBuffer:64*1024,windowsHide:true},(error,stdout)=>{
   const uncertain=()=>new LibraryError(409,'Save outcome uncertain. Review backup transaction '+input.transaction+' before retrying.');
   try{
    const data=JSON.parse(stdout);
    if(data?.uncertain){const phase=typeof data.phase==='string'?data.phase:'unknown phase';const code=Number.isInteger(data.winerror)?' (Windows error '+data.winerror+')':'';return reject(new LibraryError(409,'Save outcome uncertain during '+phase+code+'. Preserve the transaction backup and files; do not retry yet. '+(typeof data.detail==='string'?data.detail:'')));}
    if(error)return reject(new LibraryError(409,'Windows metadata helper failed before a confirmed save.'));
    if(data.saved===true&&data.transaction===input.transaction&&data.revision===input.proposalRevision)return resolve(data);
    if(typeof data.error==='string'&&data.error.length<256)return reject(new LibraryError(409,data.error+' Transaction: '+input.transaction));
    reject(uncertain());
   }catch{reject(uncertain());}
  });
  child.stdin?.on('error',()=>{});child.stdin?.end(JSON.stringify(input));
 });
}
export class TagPreview {
 private readonly mapping:PathMapping;
 private readonly permits=new Map<string,Permit>();
 private readonly backupRoot?:string;
 constructor(mapping:PathMapping,backupRoot?:string){this.mapping=mapping;this.backupRoot=backupRoot;}
 get writable(){return (process.platform==='linux'||process.platform==='win32')&&!!this.backupRoot;}
 async apply(upstream:Navidrome,auth:Credentials,id:string,session:string,body:unknown){
   if(!this.writable)throw new LibraryError(404,'Tag saving is disabled.');
   const input=body as Record<string,unknown>|null;
   if(input?.confirm!==true||typeof input.token!=='string')throw new LibraryError(400,'Confirm the verified proposal before saving.');
   const permit=this.permits.get(input.token);
   if(!permit||permit.session!==session||permit.id!==id||permit.expires<Date.now())throw new LibraryError(409,'Preview expired or does not match this session. Verify again.');
   this.permits.delete(input.token);
   const result=await this.read(upstream,auth,id,permit.body,session,permit);
   let rescanRequested=false;
   if(input.rescan===true){try{await upstream.json('startScan',auth);rescanRequested=true;}catch{/* save remains successful */}}
   return {...result,rescanRequested};
 }
 async read(upstream:Navidrome,auth:Credentials,id:string,body?:unknown,session?:string,permit?:Permit){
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
       const before=await file.stat({bigint:true});
       const sourceRevision=await copyVerified(file,path,mapping.size);
       if(revision&&revision!==sourceRevision)throw new LibraryError(409,'File changed since tags were loaded. Reload before previewing.');
       const result=await helper({path,sourceRevision,catalog,changes:proposal,customChanges:custom,revision});
       if(proposal&&result.verified===true&&this.writable&&session){
         const bytes=await readFile(path);
         if(bytes.length>MAX_SOURCE)throw new LibraryError(409,'Proposal exceeds write size limit.');
         const proposalRevision=createHash('sha256').update(bytes).digest('hex');
         if(permit){
           if(permit.proposalRevision!==proposalRevision)throw new LibraryError(409,'Verified proposal changed. Preview again.');
           if(process.platform==='win32'){
             // Check the same open handle again before handing off to the native
             // writer. The helper independently checks path, size and SHA-256.
             const current=await file.stat({bigint:true});
             if(current.dev!==before.dev||current.ino!==before.ino||current.size!==before.size||current.mtimeNs!==before.mtimeNs||current.ctimeNs!==before.ctimeNs)throw new LibraryError(409,'Source changed; reload before saving.');
           }
           const transaction=randomBytes(16).toString('hex');
           return await writeHelper({target:mapping.mappedPath,musicRoot:this.mapping.musicRoot,backupRoot:this.backupRoot,proposal:path,revision:sourceRevision,proposalRevision,transaction,songId:id,identity:[before.dev,before.ino,before.size,before.mtimeNs,before.ctimeNs].map(String)});
         }
         if(proposalRevision!==sourceRevision){
           for(const [token,value] of this.permits)if(value.expires<Date.now()||value.session===session&&value.id===id)this.permits.delete(token);
           while(this.permits.size>=64)this.permits.delete(this.permits.keys().next().value!);
           const token=randomBytes(32).toString('hex');
           this.permits.set(token,{session,id,expires:Date.now()+600000,body:{revision,changes:proposal,customChanges:custom},proposalRevision});
           return {...result,id,readOnly:false,token};
         }
       }
       if(permit)throw new LibraryError(409,'Proposal is not writable.');
       return {...result,id,readOnly:!this.writable};
     }finally{await rm(directory,{recursive:true,force:true});}
   },!!permit);
 }
}
