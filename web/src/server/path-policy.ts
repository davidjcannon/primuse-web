// SPDX-License-Identifier: AGPL-3.0-only
// The source is always an absolute POSIX path reported by Navidrome.
// The target is an administrator-configured host path, never a request path.
import {posix,win32} from 'node:path';
import {LibraryError} from './library.ts';
export type PathMappingConfig={sourcePrefix:string;mountRoot:string;username:string};
export type HostStyle='posix'|'windows';
export const hostStyle:HostStyle=process.platform==='win32'?'windows':'posix';
const fail=(message:string):never=>{throw new LibraryError(409,message);};
const control=/[\x00-\x1f\x7f]/;
function posixParts(value:unknown):string[]{
 if(typeof value!=='string'||!value.startsWith('/')||value.length>4096||/[\\\x00-\x1f\x7f]/.test(value))return fail('Navidrome must report an absolute POSIX real path.');
 const parts=value.slice(1).split('/');
 if(parts.some(x=>!x||x==='.'||x==='..'))return fail('Path contains an unsafe or ambiguous segment.');
 return parts;
}
function validWindowsPart(value:string){
 // Reject Win32 normalization ambiguities, DOS device names (including
 // superscript device digits), alternate data streams and wildcard syntax.
 return !!value&&value.length<=255&&!/[<>:"/\\|?*\x00-\x1f\x7f]/.test(value)&&!/[. ]$/.test(value)&&
 !/^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(value);
}
function windowsRoot(value:string){
 if(!value||value.length>4096||control.test(value)||value.includes('/'))return fail('Invalid Windows music root.');
 // Do not accept Win32 device/extended namespaces, relative drives or UNC aliases.
 const drive=/^[A-Za-z]:\\/.exec(value);
 if(drive){
   const tail=value.slice(3).replace(/\\$/,'').split('\\');
   if(!tail.every(validWindowsPart))return fail('Use a specific, absolute drive folder, not a drive root.');
   return win32.normalize(value.replace(/\\$/,''));
 }
 if(!value.startsWith('\\\\'))return fail('Use an absolute Windows drive folder or UNC share.');
 const parts=value.slice(2).replace(/\\$/,'').split('\\'),[host,share,...tail]=parts;
 if(!host||!/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(host)||host.endsWith('.')||!share||!validWindowsPart(share)||/^(?:[A-Za-z]\$|admin\$|ipc\$)$/i.test(share)||!tail.every(validWindowsPart))return fail('Use a normal UNC server and music share, not a device or administrative share.');
 return win32.normalize('\\\\'+[host,share,...tail].join('\\'));
}
export function validateMapping(config:PathMappingConfig,style=hostStyle){
 if(!config||typeof config.mountRoot!=='string'||typeof config.username!=='string'||!config.username||config.username.length>256||control.test(config.username))throw Error('Invalid metadata mapping configuration');
 const source=posixParts(config.sourcePrefix);
 const root=style==='windows'?windowsRoot(config.mountRoot):'/'+posixParts(config.mountRoot).join('/');
 return {source,root,username:config.username,style};
}
const extensions=new Set(['.m4a','.mp3','.flac']);
export function mappedPath(config:ReturnType<typeof validateMapping>,reported:unknown){
 const parts=posixParts(reported);
 if(parts.length<=config.source.length||!config.source.every((part,i)=>part===parts[i]))return fail('Reported path is outside the configured Navidrome prefix.');
 const tail=parts.slice(config.source.length);
 if(config.style==='windows'&&!tail.every(validWindowsPart))return fail('Reported path cannot be mapped safely to Windows.');
 const path=config.style==='windows'?win32:posix;
 const target=path.resolve(config.root,...tail);
 const rel=path.relative(config.root,target);
 if(!rel||rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel))return fail('Mapped path is outside the configured music mount.');
 const extension=path.extname(target).toLowerCase();
 if(!extensions.has(extension))return fail('This file extension is not supported for metadata preview.');
 return {tail,target,extension};
}
export function sameCanonicalPath(a:string,b:string,style=hostStyle){
 // Windows comparison tolerates case only, never a different namespace,
 // server alias, share, drive, or reparse point destination.
 return style==='windows'?a.replace(/\\+$/,'').toLowerCase()===b.replace(/\\+$/,'').toLowerCase():a===b;
}
