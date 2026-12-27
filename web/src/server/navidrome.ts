// SPDX-License-Identifier: AGPL-3.0-only
import { subsonicURL, responseEnvelope } from '../core/subsonic.ts';

export type Credentials = { username: string; password: string };
export class UpstreamError extends Error {
  constructor(publicStatus: number) { super('Music server request failed'); this.status = publicStatus; }
  readonly status: number;
}

export class Navidrome {
  readonly base: string;
  constructor(base: string) {
    // Validate once at boot; the browser never supplies this URL.
    subsonicURL(base, 'ping', { username: '', password: '' });
    this.base = base;
  }

  async request(method: string, auth: Credentials, params: Record<string, string> = {}, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<Response> {
    try {
      return await fetch(subsonicURL(this.base, method, auth, params), {
        headers, redirect: 'error', signal: signal ?? AbortSignal.timeout(15_000)
      });
    } catch {
      // Fetch errors may include the salted authentication URL. Never forward them.
      throw new UpstreamError(502);
    }
  }

  async json(method: string, auth: Credentials, params: Record<string, string> = {}): Promise<Record<string, unknown>> {
    const signal = AbortSignal.timeout(15_000);
    const res = await this.request(method, auth, params, {}, signal);
    if (!res.ok) {
      await res.body?.cancel();
      throw new UpstreamError(res.status === 401 || res.status === 403 ? 401 : 502);
    }
    // Catalog calls are bounded. Refuse unexpected oversized responses.
    const reader = res.body?.getReader();
    if (!reader) throw new UpstreamError(502);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8 * 1024 * 1024) throw new UpstreamError(502);
        chunks.push(value);
      }
      const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const code = json?.['subsonic-response']?.error?.code;
      if (Number(code) >= 40 && Number(code) <= 44) throw new UpstreamError(401);
      return responseEnvelope(json);
    } catch (error) {
      throw error instanceof UpstreamError ? error : new UpstreamError(502);
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
}
