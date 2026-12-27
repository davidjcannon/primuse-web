// SPDX-License-Identifier: AGPL-3.0-only
import {createApp} from './http.ts';
import {validateMapping,type PathMappingConfig} from './path-policy.ts';
import {subsonicURL} from '../core/subsonic.ts';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join,relative,isAbsolute,sep} from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline/promises';
import {spawn} from 'node:child_process';

export const desktopPort=8088;
export const desktopURL='http://127.0.0.1:'+desktopPort+'/';
export function validateDesktopURL(input:unknown):string {
  if(typeof input!=='string'||input.length>2048||/[\x00-\x1f\x7f]/.test(input))throw Error('Enter a valid Navidrome server URL.');
  const url=new URL(input.trim());
  // Same validation as the server, rejecting credentials, query tokens and fragments.
  subsonicURL(url.href,'ping',{username:'',password:''});
  return url.href.replace(/\/+$/,'');
}
type DesktopSettings={navidromeURL:string;pathMapping?:PathMappingConfig;tagBackupRoot?:string};
function checkedMapping(value:unknown):PathMappingConfig{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid music file mapping');
  const data=value as Record<string,unknown>;
  if(Object.keys(data).length!==3||typeof data.sourcePrefix!=='string'||typeof data.mountRoot!=='string'||typeof data.username!=='string')throw Error('Invalid music file mapping');
  const policy=validateMapping({sourcePrefix:data.sourcePrefix,mountRoot:data.mountRoot,username:data.username});
  return {sourcePrefix:'/'+policy.source.join('/'),mountRoot:policy.root,username:policy.username};
}
function checkedBackupRoot(value:unknown,mapping:PathMappingConfig){
  if(typeof value!=='string')throw Error('Invalid metadata backup folder.');
  const root=validateMapping({...mapping,mountRoot:value}).root;
  const rel=relative(mapping.mountRoot,root);
  if(!rel||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)))throw Error('Backup folder must be outside the mapped music library.');
  return root;
}
export async function readDesktopSettings(file:string):Promise<DesktopSettings|null>{
  let raw:string;
  try{raw=await readFile(file,'utf8');}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}
  if(raw.length>16384)throw Error('Invalid desktop settings. Use Configure Primuse Web.');
  const value=JSON.parse(raw);
  const settings:DesktopSettings={navidromeURL:validateDesktopURL(value?.navidromeURL)};
  if(value?.pathMapping!==undefined)settings.pathMapping=checkedMapping(value.pathMapping);
  if(value?.tagBackupRoot!==undefined){
    if(!settings.pathMapping)throw Error('Music mapping is required for metadata saving.');
    settings.tagBackupRoot=checkedBackupRoot(value.tagBackupRoot,settings.pathMapping);
  }
  return settings;
}
export async function readDesktopURL(file:string){return (await readDesktopSettings(file))?.navidromeURL??null;}
async function saveSettings(file:string,settings:DesktopSettings){
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,JSON.stringify(settings,null,2)+'\n',{mode:0o600});
}
export async function saveDesktopURL(file:string,url:string){
  const navidromeURL=validateDesktopURL(url);
  // A server change invalidates the previous server-specific mapping.
  const previous=await readDesktopSettings(file).catch(()=>null);
  await saveSettings(file,{navidromeURL,...(previous?.navidromeURL===navidromeURL&&previous.pathMapping?{pathMapping:previous.pathMapping,...(previous.tagBackupRoot?{tagBackupRoot:previous.tagBackupRoot}:{})}:{})});
}
export async function saveDesktopMapping(file:string,mapping:PathMappingConfig|null,backupRoot?:string){
  const previous=await readDesktopSettings(file);
  if(!previous)throw Error('First configure your Navidrome server using Configure Primuse Web.cmd.');
  const checked=mapping?checkedMapping(mapping):undefined;
  if(backupRoot&&!checked)throw Error('Music mapping is required for metadata saving.');
  await saveSettings(file,{navidromeURL:previous.navidromeURL,...(checked?{pathMapping:checked,...(backupRoot?{tagBackupRoot:checkedBackupRoot(backupRoot,checked)}:{})}:{})});
}
export function createDesktopApp(navidromeURL:string,frontendRoot=fileURLToPath(new URL('../../dist/',import.meta.url)),pathMapping?:PathMappingConfig,tagBackupRoot?:string){
  return createApp({navidromeURL:validateDesktopURL(navidromeURL),frontendRoot,secureCookie:false,loopbackOnly:true,pathMapping,tagPreview:!!pathMapping,tagBackupRoot:process.platform==='win32'&&pathMapping&&tagBackupRoot?checkedBackupRoot(tagBackupRoot,pathMapping):undefined});
}
async function askURL(previous:string|null){
  const prompt=createInterface({input:process.stdin,output:process.stdout});
  try{
    console.log('Enter your Navidrome server address (for example http://192.168.1.10:4533).');
    console.log('Use HTTPS outside your trusted local network. Do not include a username or password.');
    const answer=await prompt.question(previous?'Server URL ['+previous+']: ':'Server URL: ');
    return validateDesktopURL(answer.trim()||previous);
  }finally{prompt.close();}
}
async function configureMusic(file:string){
  const settings=await readDesktopSettings(file);
  if(!settings)throw Error('First configure your Navidrome server using Configure Primuse Web.cmd.');
  const previous=settings.pathMapping;
  const prompt=createInterface({input:process.stdin,output:process.stdout});
  try{
    console.log('Music path mapping. Use the same library Navidrome indexes. Saving is disabled by default.');
    console.log('Access the share using your Windows user account first. Do not enter SMB passwords here.');
    const prefix=await prompt.question('Navidrome real path prefix ['+(previous?.sourcePrefix??'/music')+'] (or type disable): ');
    if(prefix.trim().toLowerCase()==='disable'){await saveDesktopMapping(file,null);console.log('Music file access disabled.');return;}
    const root=await prompt.question('Music folder (absolute UNC or mapped drive folder)'+(previous?' ['+previous.mountRoot+']':'')+': ');
    const user=await prompt.question('Allowed Navidrome administrator username'+(previous?' ['+previous.username+']':'')+': ');
    const mapping=checkedMapping({sourcePrefix:prefix.trim()||previous?.sourcePrefix||'/music',mountRoot:root.trim()||previous?.mountRoot||'',username:user.trim()||previous?.username||''});
    let backupRoot:string|undefined;
    if(process.platform==='win32'){
      console.log('Experimental M4A saving: use a disposable test library only. Do not use your live library yet.');
      const choice=await prompt.question('Type ENABLE to allow confirmed metadata saves, or Enter for read-only: ');
      if(choice.trim()==='ENABLE'){
        const backup=await prompt.question('Existing backup directory outside all Navidrome scan roots (UNC or drive folder)'+(settings.tagBackupRoot?' ['+settings.tagBackupRoot+']':'')+': ');
        backupRoot=checkedBackupRoot(backup.trim()||settings.tagBackupRoot||'',mapping);
      }
    }
    await saveDesktopMapping(file,mapping,backupRoot);
    console.log(backupRoot?'Experimental Windows saving configured. Test only on disposable files.':'Read-only mapping saved.');
    console.log('Restart Primuse Web and test a track in Now Playing > Metadata file mapping.');
  }finally{prompt.close();}
}
async function main(){
  const config=join(process.env.LOCALAPPDATA||homedir(),'Primuse Web','settings.json');
  const configure=process.argv.includes('--configure');
  if(process.argv.includes('--configure-music')){await configureMusic(config);return;}
  let url:string|null=null;
  try{url=await readDesktopURL(config);}catch{if(!configure)throw Error('Unable to read desktop settings. Run Configure Primuse Web.cmd.');}
  if(configure||!url){
    url=await askURL(url);
    await saveDesktopURL(config,url);
    console.log('Server address saved. Your Navidrome login is never saved to this file.');
    if(configure)return;
  }
  const frontend=fileURLToPath(new URL('../../dist/',import.meta.url));
  await readFile(join(frontend,'index.html'));
  const settings=await readDesktopSettings(config);
  const app=createDesktopApp(url,frontend,settings?.pathMapping,settings?.tagBackupRoot);
  app.requestTimeout=30_000;app.headersTimeout=10_000;
  app.on('error',(error:NodeJS.ErrnoException)=>{
    console.error(error.code==='EADDRINUSE'?'Port 8088 is in use. Close the existing Primuse Web instance or other app using that port.':'Unable to start the local Primuse Web server.');
    process.exitCode=1;
  });
  app.listen(desktopPort,'127.0.0.1',()=>{
    console.log('Primuse Web is ready: '+desktopURL+' (this PC only). Close this window to stop it.');
    if(process.platform==='win32'){
      // The opened URL is a fixed local constant, never interpolated from settings.
      const child=spawn('cmd.exe',['/d','/s','/c','start "" '+desktopURL],{windowsVerbatimArguments:true,windowsHide:true,stdio:'ignore'});
      child.on('error',()=>console.log('Open '+desktopURL+' in your browser.'));
      child.on('exit',code=>{if(code!==0)console.log('Open '+desktopURL+' in your browser.');});
    }
  });
}
if(import.meta.main)main().catch(e=>{console.error(e instanceof Error?e.message:'Unable to start Primuse Web.');process.exitCode=1;});
