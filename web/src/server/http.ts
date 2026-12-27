// SPDX-License-Identifier: AGPL-3.0-only
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Navidrome, UpstreamError } from './navidrome.ts';
import { Sessions, sessionCookie, sessionId } from './sessions.ts';
import { albumResult, albumDetail, searchResult } from './catalog.ts';
import { LibraryError, playlists, playlistDetail, favoriteList, setFavorite, createPlaylist, renamePlaylist, addToPlaylist } from './library.ts';
import { ScrobbleLedger } from './scrobbles.ts';
import { serveFrontend } from './static.ts';
import { PathMapping, type PathMappingConfig } from './path-mapping.ts';
import { TagPreview } from './tag-preview.ts';
import { MotionBridge } from './motion.ts';
import { readLyrics } from '../core/lyrics.ts';
import { searchParameters } from '../core/subsonic.ts';

class HttpError extends Error { readonly status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
function send(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}
async function readJSON(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new HttpError(415,'JSON required');
  let bytes = 0; const chunks: Buffer[] = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 8192) throw new HttpError(413,'Request too large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new HttpError(400,'Invalid JSON'); }
}
function page(query: URLSearchParams) {
  const offset = Number(query.get('offset') ?? 0), limit = Number(query.get('limit') ?? 50);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10_000_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new HttpError(400,'Invalid page');
  return {offset, limit};
}
function idParam(query: URLSearchParams): string {
  const id = query.get('id');
  if (!id || id.length > 512 || /[\x00-\x1f]/.test(id)) throw new HttpError(400,'Invalid ID');
  return id;
}
function safeOrigin(req: IncomingMessage) {
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403,'Cross-site request denied');
  if (req.headers.origin) {
    let origin: URL;
    try { origin = new URL(req.headers.origin); } catch { throw new HttpError(403,'Invalid origin'); }
    if (origin.host !== req.headers.host || !['http:','https:'].includes(origin.protocol)) throw new HttpError(403,'Cross-site request denied');
  }
}

export function createApp(options: {navidromeURL: string; secureCookie?: boolean; frontendRoot?: string; canvasBridgeURL?: string; pathMapping?: PathMappingConfig; loopbackOnly?: boolean; tagPreview?: boolean; tagBackupRoot?:string}) {
  const upstream = new Navidrome(options.navidromeURL);
  const sessions = new Sessions();
  const motion=options.canvasBridgeURL?new MotionBridge(options.canvasBridgeURL):null;
  const scrobbles = new ScrobbleLedger();
  const pathMapping=options.pathMapping?new PathMapping(options.pathMapping):null;
  const tagPreview=options.tagPreview&&pathMapping?new TagPreview(pathMapping,options.tagBackupRoot):null;
  // Global bounded login protection, not based on untrusted forwarding headers.
  let loginWindow = Date.now(), loginAttempts = 0;
  const secure = options.secureCookie ?? true;
  return createServer(async (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    try {
      // Desktop mode rejects DNS-rebinding and non-loopback Host headers.
      if(options.loopbackOnly&&(req.socket.localAddress!=='127.0.0.1'||req.headers.host!=='127.0.0.1:'+req.socket.localPort))throw new HttpError(403,'Local desktop access only');
      const url = new URL(req.url ?? '/', 'http://app.invalid');
      if (options.frontendRoot && !url.pathname.startsWith('/api/')) {
        if (await serveFrontend(req,res,url.pathname,options.frontendRoot)) return;
        throw new HttpError(404,'Not found');
      }
      safeOrigin(req);
      const currentId = sessionId(req.headers.cookie);
      if (url.pathname === '/api/health' && req.method === 'GET') return send(res,200,{ok:true});
      if (url.pathname === '/api/login' && req.method === 'POST') {
        if (Date.now()-loginWindow >= 60_000) { loginWindow=Date.now(); loginAttempts=0; }
        if (++loginAttempts > 30) throw new HttpError(429,'Too many login attempts; try again in a minute');
        const data = await readJSON(req);
        if (typeof data?.username !== 'string' || !data.username || data.username.length > 256 || typeof data.password !== 'string' || !data.password || data.password.length > 1024) throw new HttpError(400,'Username and password required');
        const auth = {username:data.username,password:data.password};
        await upstream.json('ping',auth);
        sessions.revoke(currentId);
        let id: string;
        try { id=sessions.create(auth); } catch { throw new HttpError(503,'Too many active sessions'); }
        res.setHeader('Set-Cookie',sessionCookie(id,secure));
        return send(res,200,{username:auth.username});
      }
      if (url.pathname === '/api/logout' && req.method === 'POST') {
        sessions.revoke(currentId);
        res.setHeader('Set-Cookie',sessionCookie('',secure,true));
        return send(res,200,{ok:true});
      }
      const auth = sessions.get(currentId);
      if (!auth) throw new HttpError(401,'Sign in required');
      if (req.method === 'POST') {
        switch(url.pathname) {
          case '/api/metadata/tags/preview':{if(!tagPreview)throw new HttpError(404,'Tag preview is disabled');return send(res,200,await tagPreview.read(upstream,auth,idParam(url.searchParams),await readJSON(req),currentId));}
          case '/api/metadata/tags/apply':{if(!tagPreview?.writable)throw new HttpError(404,'Tag saving is disabled');return send(res,200,await tagPreview.apply(upstream,auth,idParam(url.searchParams),currentId!,await readJSON(req)));}
          case '/api/favorite':return send(res,200,await setFavorite(upstream,auth,await readJSON(req)));
          case '/api/playlists/create':return send(res,200,await createPlaylist(upstream,auth,await readJSON(req)));
          case '/api/playlists/rename':return send(res,200,await renamePlaylist(upstream,auth,await readJSON(req)));
          case '/api/playlists/add':return send(res,200,await addToPlaylist(upstream,auth,await readJSON(req)));
          case '/api/scrobble':return send(res,200,await scrobbles.submit(upstream,auth,await readJSON(req)));
          default:throw new HttpError(404,'Not found');
        }
      }
      if (req.method !== 'GET') throw new HttpError(405,'Method not allowed');
      switch (url.pathname) {
        case '/api/playlists': {const {offset,limit}=page(url.searchParams);return send(res,200,await playlists(upstream,auth,offset,limit));}
        case '/api/playlist':return send(res,200,await playlistDetail(upstream,auth,idParam(url.searchParams)));
        case '/api/favorites': {const {offset,limit}=page(url.searchParams);return send(res,200,await favoriteList(upstream,auth,offset,limit));}
        case '/api/metadata/tags/status':return send(res,200,{available:!!tagPreview&&(pathMapping?.available(auth)??false),readOnly:!tagPreview?.writable});
        case '/api/metadata/tags':{if(!tagPreview)throw new HttpError(404,'Tag preview is disabled');return send(res,200,await tagPreview.read(upstream,auth,idParam(url.searchParams)));}
        case '/api/metadata/status':return send(res,200,{available:pathMapping?.available(auth)??false,readOnly:true});
        case '/api/metadata/preview': {
          if(!pathMapping)throw new HttpError(404,'Metadata preview is disabled');
          return send(res,200,await pathMapping.preview(upstream,auth,idParam(url.searchParams)));
        }
        case '/api/motion/status':return send(res,200,{available:motion!==null});
        case '/api/motion': {
          if(!motion)throw new HttpError(404,'Motion artwork is disabled');
          const id=idParam(url.searchParams);
          const controller=new AbortController(),stop=()=>controller.abort();
          res.once('close',stop);
          try{
            const bytes=await motion.video(upstream,auth,id,controller.signal);
            if(res.destroyed)return;
            if(!bytes)throw new HttpError(404,'No motion artwork for this track');
            res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':bytes.length});
            res.end(bytes);
          }finally{res.off('close',stop);}
          return;
        }
        case '/api/lyrics': return send(res,200,readLyrics(await upstream.json('getLyricsBySongId',auth,{id:idParam(url.searchParams)})));
        case '/api/settings/status':return send(res,200,{source:'Navidrome',deployment:options.loopbackOnly?'desktop':'hosted',metadataConfigured:pathMapping?.available(auth)??false,metadataWriteConfigured:!!tagPreview?.writable&&(pathMapping?.available(auth)??false),motionConfigured:motion!==null});
        case '/api/settings/test':await upstream.json('ping',auth);return send(res,200,{connected:true});
        case '/api/session': return send(res,200,{username:auth.username});
        case '/api/search': {
          const {offset,limit}=page(url.searchParams), q=url.searchParams.get('q') ?? '';
          if (q.length > 512) throw new HttpError(400,'Search query too long');
          return send(res,200,searchResult(await upstream.json('search3',auth,searchParameters(q,offset,limit)),limit));
        }
        case '/api/albums': {
          const {offset,limit}=page(url.searchParams);
          return send(res,200,albumResult(await upstream.json('getAlbumList2',auth,{type:'newest',size:String(limit),offset:String(offset)}),limit));
        }
        case '/api/album': return send(res,200,albumDetail(await upstream.json('getAlbum',auth,{id:idParam(url.searchParams)})));
        case '/api/stream':
        case '/api/cover': {
          const stream = url.pathname === '/api/stream';
          const id = idParam(url.searchParams);
          const headers: Record<string,string> = {'Accept-Encoding':'identity'};
          if (stream && req.headers.range) {
            if (!/^bytes=(?:\d+-\d*|-\d+)$/.test(req.headers.range)) throw new HttpError(400,'Invalid Range');
            headers.Range=req.headers.range;
          }
          const controller = new AbortController();
          const stop=()=>controller.abort();
          res.once('close',stop);
          const timer=setTimeout(stop,15_000);
          let response: Response;
          try { response=await upstream.request(stream?'stream':'getCoverArt',auth,stream?{id,format:'raw'}:{id,size:'600'},headers,controller.signal); }
          finally { clearTimeout(timer); }
          try {
            if (![200,206,416].includes(response.status) || !response.body) throw new HttpError(502,'Media unavailable');
            if (response.status===416) {
              const range=response.headers.get('content-range');
              if (range) res.setHeader('Content-Range',range);
              res.writeHead(416); res.end(); return;
            }
            const contentType=response.headers.get('content-type')?.split(';')[0].toLowerCase() ?? '';
            const allowed=stream ? /^(audio\/[a-z0-9.+-]+|application\/octet-stream)$/.test(contentType) : /^image\/(jpeg|png|webp|gif|avif)$/.test(contentType);
            if (!allowed || response.headers.get('content-encoding') && response.headers.get('content-encoding') !== 'identity') throw new HttpError(502,'Unsupported media response');
            res.setHeader('Content-Type',contentType);
            for (const header of ['content-length','content-range','accept-ranges']) {
              const value=response.headers.get(header); if (value) res.setHeader(header,value);
            }
            res.writeHead(response.status);
            await pipeline(Readable.fromWeb(response.body as never),res);
          } finally {
            controller.abort(); res.off('close',stop);
          }
          return;
        }
        default: throw new HttpError(404,'Not found');
      }
    } catch(error) {
      if (res.headersSent || res.destroyed) { res.destroy(); return; }
      if (error instanceof HttpError || error instanceof LibraryError) send(res,error.status,{error:error.message});
      else if (error instanceof UpstreamError) send(res,error.status,{error:error.status===401?'Music server rejected credentials':'Music server request failed'});
      else send(res,500,{error:'Internal server error'});
    }
  });
}
