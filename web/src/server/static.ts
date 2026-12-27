// SPDX-License-Identifier: AGPL-3.0-only
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {IncomingMessage,ServerResponse} from 'node:http';

const pwaAssets:Record<string,{file:string;type:string}>={
  '/manifest.webmanifest':{file:'manifest.webmanifest',type:'application/manifest+json; charset=utf-8'},
  '/service-worker.js':{file:'service-worker.js',type:'text/javascript; charset=utf-8'},
  '/icons/app-192.png':{file:'icons/app-192.png',type:'image/png'},
  '/icons/app-512.png':{file:'icons/app-512.png',type:'image/png'}
};
export async function serveFrontend(req:IncomingMessage,res:ServerResponse,path:string,root:string):Promise<boolean>{
  const isHome=path==='/';
  const match=/^\/assets\/([a-zA-Z0-9_-]+\.(?:js|css))$/.exec(path);
  const pwa=Object.hasOwn(pwaAssets,path)?pwaAssets[path]:undefined;
  if(!isHome&&!match&&!pwa)return false;
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{'Allow':'GET, HEAD'});res.end();return true;}
  const name=isHome?'index.html':pwa?.file??match![1], file=isHome||pwa?join(root,name):join(root,'assets',name);
  let content:Buffer;
  try{content=await readFile(file);}catch{res.writeHead(404);res.end('Frontend not built or file not found');return true;}
  res.writeHead(200,{
    'Content-Type':pwa?.type??(isHome?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'),
    'Content-Length':content.length,
    'Cache-Control':isHome||pwa?'no-store':'public, max-age=31536000, immutable',
    'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Frame-Options':'DENY'
  });
  res.end(req.method==='HEAD'?undefined:content);
  return true;
}
