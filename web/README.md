# Primuse web port — development

Independent AGPL-3.0-only web port built from the Primuse fork. Upstream native source remains intact. Copyright (c) 2026 Welape; retain upstream notices and the root LICENSE. Do not imply official affiliation. Separate assets and dependencies remain subject to their own licenses.

## Architecture
- React/TypeScript browser UI, with distinct desktop/mobile/TV layouts.
- Node.js backend on the NAS, serving the built frontend. A server-configured Navidrome URL avoids an arbitrary URL proxy; credentials stay on the backend, no secrets in browser storage or logs.
- Bounded, on-demand server paging; no full-catalog in-memory arrays.
- Metadata writes are later, opt-in and restricted to configured music mounts; validate canonical paths and verify identity before changing files, then request rescan.
- Docker first; optional Windows shell; no Apple Music, CarPlay or Apple Watch.
- UI must be distinctly branded. Avoid reusing app icons/third-party assets without verifying their separate rights.

## Roadmap
- [ ] M1: secure server configuration, authentication, ping, paged album/search browsing, playback/queue, Docker, tests.
- [ ] M2: playlists, groups, favorites and scrobbling.
- [ ] M3: synced lyrics, artwork and configurable authorized motion artwork URLs, playback offsets.
- [ ] M4: smart playlists and tag editing with path mapping, preview and rollback.
- [ ] M5: TV remote navigation, mobile PWA and optional Windows wrapper.
- [ ] M6: deployment and real-device acceptance with user; stable release requires approval.

## Native reference map
- `PrimuseKit/Sources/PrimuseKit/Streaming/SubsonicStreamResolver.swift`: salted token authentication and stream compatibility.
- `PrimuseKit/Sources/PrimuseKit/Sources/Servers/SubsonicSearch3Policy.swift`: bounded real-time search and protocol handling.
- `PrimuseKit/Sources/PrimuseKit/Sources/Servers/SubsonicCatalogPagingPolicy.swift`: bounded catalog enumeration and drift safety.
- `Primuse/Services/Sources/SubsonicSource+Search.swift`: API envelope, tolerant display results.
- `PrimuseKit/Sources/PrimuseKit/Lyrics/OpenSubsonicLyrics.swift`: future lyrics reference.

## Development status
Backend API and in-memory session authentication implemented; browser UI and Docker packaging are not yet implemented. Five automated tests pass against a local mock server, including ranged media delivery using synthetic bytes. No live server or real device has been tested. Run `node --test web/test/*.test.ts` with Node 24. No actual Navidrome account is required for these tests. User must validate deployment on the actual UGREEN NAS and TVs before claiming real-device support.

## Developer API
Use Node 24 and a Navidrome server you administer. Set `NAVIDROME_URL` to the fixed server URL, then run `node web/src/server/main.ts`. The default port is 8080. Serve through an HTTPS reverse proxy retaining the original Host header; session cookies default to Secure. For isolated local HTTP testing only, set `INSECURE_HTTP=1`. The backend must not be exposed to untrusted networks without TLS. Sessions expire after 24 hours and restart invalidates them; credentials are kept in bounded process memory, not persisted or returned to clients.

- POST /api/login JSON username/password; POST /api/logout; GET /api/session
- GET /api/albums?offset=0&limit=50; GET /api/album?id=...
- GET /api/search?q=...&offset=0&limit=50
- GET /api/stream?id=... (single HTTP byte range supported); GET /api/cover?id=...
- GET /api/health

The API never accepts a destination URL from a client. Upstream redirects are denied. Keep a trusted Navidrome server URL (HTTPS whenever traffic leaves the trusted LAN). Only the explicit media endpoints can return media data; no arbitrary API forwarding. Do not log request URLs containing upstream authentication tokens. Authentication is deliberately basic in this development milestone: global login rate limit and per-process session limit; production hardening and live testing remain outstanding.
