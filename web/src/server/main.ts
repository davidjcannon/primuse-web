// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from 'node:url';
import { createApp } from './http.ts';
const base=process.env.NAVIDROME_URL;
if (!base) throw new Error('NAVIDROME_URL is required');
const port=Number(process.env.PORT ?? 8080);
if (!Number.isInteger(port) || port<1 || port>65535) throw new Error('Invalid PORT');
const server=createApp({navidromeURL:base,canvasBridgeURL:process.env.CANVAS_BRIDGE_LOOKUP_URL,secureCookie:process.env.INSECURE_HTTP !== '1',frontendRoot:fileURLToPath(new URL('../../dist/',import.meta.url))});
server.requestTimeout=30_000;
server.headersTimeout=10_000;
server.listen(port,'0.0.0.0',()=>console.log('Web server ready on port '+port));
