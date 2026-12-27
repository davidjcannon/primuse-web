// SPDX-License-Identifier: AGPL-3.0-only
import {createApp} from './http.ts';
import {subsonicURL} from '../core/subsonic.ts';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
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
export async function readDesktopURL(file:string):Promise<string|null>{
  let raw:string;
  try{raw=await readFile(file,'utf8');}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}
  if(raw.length>4096)throw Error('Invalid desktop settings. Use Configure Primuse Web.');
  const value=JSON.parse(raw);
  return validateDesktopURL(value?.navidromeURL);
}
export async function saveDesktopURL(file:string,url:string){
  const navidromeURL=validateDesktopURL(url);
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,JSON.stringify({navidromeURL},null,2)+'\n',{mode:0o600});
}
export function createDesktopApp(navidromeURL:string,frontendRoot=fileURLToPath(new URL('../../dist/',import.meta.url))){
  return createApp({navidromeURL:validateDesktopURL(navidromeURL),frontendRoot,secureCookie:false,loopbackOnly:true});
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
async function main(){
  const config=join(process.env.LOCALAPPDATA||homedir(),'Primuse Web','settings.json');
  const configure=process.argv.includes('--configure');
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
  const app=createDesktopApp(url,frontend);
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
