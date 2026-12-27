// SPDX-License-Identifier: AGPL-3.0-only
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {IncomingMessage,ServerResponse} from 'node:http';

export async function serveFrontend(req:IncomingMessage,res:ServerResponse,path:string,root:string):Promise<boolean>{
  const isHome=path==='/';
  const match=/^\/assets\/([a-zA-Z0-9_-]+\.(?:js|css))$/.exec(path);
  if(!isHome&&!match)return false;
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{'Allow':'GET, HEAD'});res.end();return true;}
  const name=isHome?'index.html':match![1], file=isHome?join(root,name):join(root,'assets',name);
  let content:Buffer;
  try{content=await readFile(file);}catch{res.writeHead(404);res.end('Frontend not built or file not found');return true;}
  res.writeHead(200,{
    'Content-Type':isHome?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8',
    'Content-Length':content.length,
    'Cache-Control':isHome?'no-store':'public, max-age=31536000, immutable',
    'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Frame-Options':'DENY'
  });
  res.end(req.method==='HEAD'?undefined:content);
  return true;
}
