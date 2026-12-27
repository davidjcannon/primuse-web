// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Welape (upstream Primuse)
// Adapted from the upstream SubsonicStreamResolver and SubsonicSearch3Policy.
import {createHash, randomBytes} from 'node:crypto';

export function subsonicURL(base: string, method: string, credentials: {username: string; password: string}, params: Record<string,string> = {}, salt = randomBytes(16).toString('hex')): URL {
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Invalid server URL');
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(method)) throw new Error('Invalid endpoint');
  url.pathname = url.pathname.replace(/\/+$/, '') + '/rest/' + method + '.view';
  const t = createHash('md5').update(credentials.password + salt).digest('hex');
  url.search = new URLSearchParams({...params, u: credentials.username, t, s: salt, v:'1.16.1', c:'primuse-web', f:'json'}).toString();
  // Reject caller-controlled reserved authentication parameters, including cleartext passwords.
  for (const key of ['p','apiKey']) url.searchParams.delete(key);
  return url;
}

export function searchParameters(query: string, offset = 0, limit = 50): Record<string,string> {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid page');
  return {query, songOffset:String(offset), songCount:String(limit), artistCount:'0', albumCount:'0'};
}

export function responseEnvelope(input: unknown): Record<string,unknown> {
  if (!input || typeof input !== 'object') throw new Error('Invalid Subsonic response');
  const value = (input as Record<string,unknown>)['subsonic-response'];
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Subsonic envelope');
  const envelope = value as Record<string,unknown>;
  if (envelope.status !== 'ok') throw new Error('Subsonic request failed');
  return envelope;
}
