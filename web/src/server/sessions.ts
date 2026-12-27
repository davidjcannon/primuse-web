// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import type { Credentials } from './navidrome.ts';

const TTL = 24 * 60 * 60 * 1000;
export const COOKIE = 'primuse_web_session';
export class Sessions {
  private readonly entries = new Map<string, { auth: Credentials; expires: number }>();
  constructor(privateNow: () => number = Date.now, privateLimit = 256) {
    this.now = privateNow; this.limit = privateLimit;
  }
  private readonly now: () => number;
  private readonly limit: number;
  create(auth: Credentials): string {
    for (const [id, entry] of this.entries) if (entry.expires <= this.now()) this.entries.delete(id);
    if (this.entries.size >= this.limit) throw new Error('Session capacity reached');
    const id = randomBytes(32).toString('hex');
    this.entries.set(id, { auth, expires: this.now() + TTL });
    return id;
  }
  get(id: string | undefined): Credentials | undefined {
    if (!id) return;
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.expires <= this.now()) { this.entries.delete(id); return; }
    return entry.auth;
  }
  revoke(id: string | undefined) { if (id) this.entries.delete(id); }
}

export function sessionId(cookie: string | undefined): string | undefined {
  const entry = cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(COOKIE + '='));
  const id = entry?.slice(COOKIE.length + 1);
  return id && /^[a-f0-9]{64}$/.test(id) ? id : undefined;
}
export function sessionCookie(id: string, secure: boolean, clear = false): string {
  return COOKIE + '=' + id + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + (clear ? 0 : TTL / 1000) + (secure ? '; Secure' : '');
}
