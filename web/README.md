# Primuse web port — development

Independent AGPL-3.0-only web port built from the Primuse fork. Upstream native source remains intact. Copyright (c) 2026 Welape; retain upstream notices and the root LICENSE. Do not imply official affiliation. Separate assets and dependencies remain subject to their own licenses.

## Architecture
- React/TypeScript browser UI, with distinct desktop/mobile/TV layouts.
- Node.js backend serving the built frontend on the NAS or local PC. Navidrome/OpenSubsonic is the sole initial catalog and playback source. Keep source-specific code isolated to allow additional sources later, but defer standalone SMB browsing, scanning and mixed-source libraries. SMB is initially an optional file-access layer for editing the original files indexed by Navidrome (similar to desktop music clients that map server paths to local/network paths). Keep credentials on the backend, never in browser storage or logs.
- Bounded, on-demand server paging; no full-catalog in-memory arrays.
- Treat safe direct file access and single-track tag editing as foundational. Writes are opt-in, restricted to configured music roots and authorized administrators, and require identity checks, explicit preview/confirmation, backup, verification and rollback before requesting a Navidrome rescan.
- Shared Windows/NAS backend and frontend, with Windows preview as the initial user testing target; Docker compatibility maintained; no Apple Music, CarPlay or Apple Watch.
- UI must be distinctly branded. Avoid reusing app icons/third-party assets without verifying their separate rights.

## Roadmap
- [ ] M1: secure server configuration, authentication, ping, paged album/search browsing, playback/queue, Docker, tests.
- [ ] M1a (next foundation priority): dedicated Settings menu, Navidrome connection configuration, SMB/UNC or mounted music path mapping, and safe single-track metadata editing of the files Navidrome indexes (with preview, backup, rollback and rescan).
- [x] M2: playlists, groups, favorites and scrobbling (browser-local groups; live-server acceptance pending).
- [x] M3: synced lyrics, artwork and configurable authorized motion artwork URLs, playback offsets (live bridge and device acceptance pending).
- [ ] M4: advanced library tools: direct smart playlist management, bulk tag/genre editing and advanced metadata/artwork/lyrics management using the M1a safe file-access and write foundation.
- [ ] M5: TV remote navigation, mobile PWA and optional Windows wrapper.
- [ ] M6: deployment and real-device acceptance with user; stable release requires approval.

## Settings and Navidrome file-editing foundation (M1a — in progress)

Focus the initial product on Navidrome. Use SMB to access the same audio files Navidrome already indexes, not as a second music library. This keeps playlists, streaming, search, play counts and scrobbling on Navidrome and avoids duplicate catalogs or unnecessary scanning. Design the connector boundary for future expansion without implementing additional sources now.

### Settings
- [x] Accessible Settings dialog for desktop/mobile, with TV keyboard navigation (browser simulation verified).
- [ ] Navidrome connection: connection test and sign-in are available; Windows launcher configures the server address without manual environment-file edits. In-app address changes remain open. Keep secure deployment configuration and backend-only credentials.
- [ ] Music file access: configure/test a path mapping from Navidrome's reported file path to a Windows UNC share, mapped drive accessible to the backend, or a NAS/Docker-mounted music root. Allow music playback without configuring file access; tag editing is disabled until a mapping is verified.
- [ ] General and Appearance: TV mode and library density implemented; theme options remain open.
- [ ] Playback, Library and Integrations: volume, saved-offset toggle, opt-in scrobbling and motion/file access status implemented; scan controls, metadata configuration and additional lyrics preferences remain open.
- [ ] Persist non-secret preferences and mapping settings appropriately; use OS-managed share authentication or protected backend credential storage, never browser-stored SMB passwords.

### File access and safe tag editing
- [ ] Extend the existing read-only metadata mapping preview to support Windows UNC paths (e.g. `\\\\192.168.1.200\\Music\\Library`) and mapped drives, while retaining POSIX/Docker mount mappings. Resolve the actual share/directory and permissions for the backend process, not the browser.
- [ ] Use Navidrome's Report Real Path support to map an exact song ID to the underlying file. Require explicitly allowed roots, segment-aware path mapping, administrator authorization, file identity and size checks, no traversal or escaping through symlinks/reparse points, and no arbitrary client-supplied filesystem paths.
- [ ] Read existing tags from M4A/AAC, MP3 and FLAC and show them in a single-track editor accessible from library and playlist views without leaving the current list. Include title, artist, album, album artist, genre, year, track/disc number and other supported fields; preserve unrelated tags, artwork and audio data.
- [ ] Implement a safe write transaction: preview changes, require explicit confirmation, detect concurrent external changes, make a recoverable backup, use a verified safe replacement strategy on the configured filesystem/share, re-read and verify the result, and support rollback. Experimental single-track Linux and Windows save paths are implemented; Windows/SMB acceptance and automated rollback are pending. Disable writes on unsupported filesystems or if safety checks fail; never silently overwrite or discard tags.
- [ ] Request an authorized Navidrome rescan after successful writes and refresh displayed metadata (optional request implemented; catalog auto-refresh remains pending). Handle failed rescans separately from successful file edits. Never require a direct Navidrome database modification.
- [ ] Validate Windows UNC over SMB and NAS-mounted library workflows with temporary test files and then opt-in live acceptance, including disconnects, read-only permissions, mismatches, backup/rollback and preservation of existing metadata. Test normal Navidrome playback with file access disabled.
- [ ] Keep catalog, playlists and playback operations source-aware internally so more source connectors can be added later. Standalone SMB library ingestion, SMB-only playback, multi-source aggregation and source-independent application access are explicitly deferred.

Single-track tag editing is a priority in M1a; bulk editing and advanced metadata features follow in M4. The Settings dialog is implemented; Windows UNC mapping and opt-in desktop saving configuration are implemented but require physical Windows/SMB validation; in-app connection/file mapping configuration remain open. Confirmed single-track M4A saves have separate Linux and experimental Windows writers; real Windows/SMB acceptance remains pending and saving is disabled by default. The existing read-only POSIX path mapping provides the verification boundary.

## Native reference map
- `PrimuseKit/Sources/PrimuseKit/Streaming/SubsonicStreamResolver.swift`: salted token authentication and stream compatibility.
- `PrimuseKit/Sources/PrimuseKit/Sources/Servers/SubsonicSearch3Policy.swift`: bounded real-time search and protocol handling.
- `PrimuseKit/Sources/PrimuseKit/Sources/Servers/SubsonicCatalogPagingPolicy.swift`: bounded catalog enumeration and drift safety.
- `Primuse/Services/Sources/SubsonicSource+Search.swift`: API envelope, tolerant display results.
- `PrimuseKit/Sources/PrimuseKit/Lyrics/OpenSubsonicLyrics.swift`: line-level lyrics and timestamp policy.

## Development status
The first runnable browser player is implemented (album browsing, song search, playback, seeking UI, volume, play album, bounded queue with add/remove/clear, logout). Forty automated unit/integration tests pass, along with Chromium player, PWA, TV keyboard, metadata preview and confirmed-save smoke tests against a local mock server using synthetic silent WAV and M4A audio. The production frontend build and TypeScript check pass. Docker recipe and Compose are supplied, but the image has not been built in this environment. No live server or real device has been tested. Run `npm test` from this directory with Node 24. No actual Navidrome account is required for these tests. User must validate deployment on the actual UGREEN NAS and TVs before claiming real-device support.

## Developer API (current Navidrome-only preview)
Use Node 24 and a Navidrome server you administer. The current preview configures the connection via environment variables. Set `NAVIDROME_URL` to the fixed server URL, then run `node web/src/server/main.ts`. The default port is 8080. Serve through an HTTPS reverse proxy retaining the original Host header; session cookies default to Secure. For isolated local HTTP testing only, set `INSECURE_HTTP=1`. The backend must not be exposed to untrusted networks without TLS. Sessions expire after 24 hours and restart invalidates them; credentials are kept in bounded process memory, not persisted or returned to clients.

- POST /api/login JSON username/password; POST /api/logout; GET /api/session
- GET /api/albums?offset=0&limit=50; GET /api/album?id=...
- GET /api/search?q=...&offset=0&limit=50
- GET /api/stream?id=... (single HTTP byte range supported); GET /api/cover?id=...
- GET /api/lyrics?id=... (OpenSubsonic structured main lyric track)
- GET /api/motion/status; GET /api/motion?id=... (optional silent MP4)
- GET /api/metadata/status; GET /api/metadata/preview?id=... (optional read-only path and file-size verification)
- GET /api/metadata/tags/status; GET /api/metadata/tags?id=...; POST /api/metadata/tags/preview?id=...; POST /api/metadata/tags/apply?id=... (confirmed session-bound token, experimental opt-in)
- GET /api/health

The API never accepts a destination URL from a client. Upstream redirects are denied. Keep a trusted Navidrome server URL (HTTPS whenever traffic leaves the trusted LAN). Only the explicit media endpoints can return media data; no arbitrary API forwarding. Do not log request URLs containing upstream authentication tokens. Authentication is deliberately basic in this development milestone: global login rate limit and per-process session limit; production hardening and live testing remain outstanding.

## Run the development preview
From the repository root, use Node.js 24 and run:
```sh
cd web
npm ci
npm run build
NAVIDROME_URL=http://your-navidrome-host:4533 INSECURE_HTTP=1 npm start
```
Open http://localhost:8080. Use a trusted local test environment only when disabling Secure cookies; production should use HTTPS and omit INSECURE_HTTP.

## Docker (development preview, build verification pending)
From the repository root:
```sh
NAVIDROME_URL=http://your-navidrome-host:4533 docker compose -f web/compose.yaml up -d --build
```
The image runs as a non-root user; the Compose example binds host port 8088 to loopback and does not expose credentials. Configure a trusted HTTPS reverse proxy retaining the Host header. A proxy in a separate container must be able to reach the app via a shared private Docker network (and may use the service name and port 8080). The Navidrome URL must be reachable from inside the app container, not the container's own localhost. Do not expose the insecure local test mode to the internet. No music folders are mounted by default. The optional metadata preview overlay mounts one library read-only. No music is modified by the default or read-only overlay. Do not call this a stable release. Review the root LICENSE and provide access to the exact corresponding source of any distributed or hosted build.

## Verification commands
```sh
cd web
npm ci
npm test
npm run build
npx playwright install chromium
node test/browser-smoke.mjs
```
Set CHROMIUM_PATH to an existing compatible Chromium executable if browser downloads are unavailable. The smoke test exercises public static asset serving, sign-in, album selection, synthetic playback, Now Playing lyrics and seek, motion artwork opt-in and fallback, start/stop offsets and manual seeking, skipping, queue, search, mobile width, playlist addition and rename, favorites, group creation/assignment/reload/removal, smart playlist export, metadata path preview, and logout. This is not a codec compatibility or physical TV test. Apple-specific functionality is excluded. M1 remains open until the Docker image is built and deployment steps are checked.

## Playlist, favorite and scrobble behavior
- Favorites: browse favorite songs and explicitly set/unset song favorites. The backend verifies song identity before writes and reads back the result.
- Playlists: browse, play, create, rename and add a song to an owned editable playlist. Renaming checks the previously observed name; addition skips existing members. Writes are serialized per playlist within this process and read back. Unknown owner/read-only/smart playlists are not editable. Playlist deletion and member removal/reordering are not implemented. External clients can still race concurrent changes; no claim of atomic upstream compare-and-swap.
- Playlist groups support creation, rename, ordering, assignment and removal; removal only ungroups playlists, never deletes them. Groups are stored per login name and browser origin in localStorage (not synchronized between devices or accounts on other browsers). The page displays only loaded playlists while retaining assignments for unloaded playlists. Corrupt/unavailable storage disables changes rather than overwriting existing data. Concurrent browser-tab edits are best effort, not transactional. Playlist and favorite lists use standard Subsonic list calls with a bounded response and page displayed results; very large responses beyond 8 MiB fail safely.
- Scrobbling is **opt-in per browser sign-in** and starts with the next playback start after enabling it. For tracks longer than 30 seconds, it records a listen after half the track duration or four minutes of measured listening, whichever comes first. Seeking, pauses and stalls do not count. One submission per playback receipt, plus a bounded in-memory server dedup ledger. Exact song/account/timestamp duplicates are suppressed even with different receipt IDs; reuse of a receipt ID for another listen is rejected. An uncertain result is never retried automatically. The ledger is not durable across restart; real-world play-count behavior still requires user validation. Submission goes to Navidrome only (which can forward to your configured integrations); no direct external scrobbling is added.
- All tests use synthetic server data and never modify an actual library. Browser smoke also covers groups surviving a reload and removal preserving playlist contents.

## Now Playing and lyrics
Select the current track in the footer to open the full-window player. Audio continues in the same underlying element. Album art, transport, seek and line-synchronized lyrics are available; select a timed line to seek and disable Follow playback for manual scrolling. Lyrics are requested by exact song ID only from your configured Navidrome instance, never from an external provider. The selected main track prefers complete timing, applies the upstream millisecond offset convention, and falls back to plain text for partial timing. Missing lyrics and unsupported/error responses are distinguished. Word timing, translations, embedded LRC parsing and TTML are not implemented yet. Optional motion artwork bridge support is implemented (see below). Native dialogs and codec support on older TV browsers require physical validation.

## Optional motion artwork (Canvas bridge)
By default the feature is disabled. Configure `CANVAS_BRIDGE_LOOKUP_URL` on the server with the exact lookup URL from your trusted bridge's scraper manifest (the `dynamicCover.url` field). Examples, using placeholders only:

- Local unsecured bridge on a trusted network: `http://canvas-bridge:8766/api/canvas`
- Protected HTTPS bridge: `https://your-host.example/canvas/private/YOUR_32_TO_128_CHARACTER_TOKEN/api/canvas`

The lookup and returned signed `/video/<token>.mp4` URLs must use the same origin and prefix (excluding the private lookup segment). Do not put the private token in committed config, browser settings or logs. After opening Now Playing, explicitly enable Motion artwork. This sends the current song title, artist and album to your configured bridge, which may use external providers. Configure only a bridge and sources you have permission to use; the bridge is expected to supply silent MP4 artwork, not music. No lookup is performed without the checkbox enabled. The setting resets on closing Now Playing. The browser shows static album art when artwork is missing, unavailable, or cannot decode. Motion pauses with playback. The backend limits conversions to two requests in flight, rejects redirects and unrelated video URLs, verifies song ID and MP4 type, bounds responses to 12 MiB, and never returns the provider URL or credentials to the browser. It uses a single bounded download per displayed track. An actual bridge and target display have not been tested; browser smoke uses a local mock returning no artwork and a synthetic video-only MP4 (tests playback pause/resume when the browser supports H.264, or fallback otherwise). API tests use synthetic container bytes.

## Per-track playback offsets
Open Now Playing, expand Playback start and stop, and enter start and optional stop times in seconds or clock format (m:ss or h:mm:ss, with optional decimal seconds). Values are saved locally per browser and login name; no tags or audio files are changed. The global Apply saved offsets checkbox and edits apply on the next fresh track start, not while a track is already playing. Start is applied once when finite duration metadata arrives; invalid bounds are ignored. Seeking is never clamped or forced back into the saved interval. A natural playback crossing of the stop advances to the next track once, or pauses at the end of the queue. A manual seek past the stop does not skip the track; returning below the stop permits a later natural crossing. The test suite uses synthetic silent audio to verify start, manual seek and natural stop. Offsets are not yet synchronized across devices. Stop precision is limited by browser media event cadence, not sample-accurate.

## Optional read-only metadata path preview
This is the first safe stage of metadata editing, not a tag editor. This mapping-preview endpoint cannot write or request a rescan. It requires both an explicitly permitted login name and the Navidrome administrator role, checked against `getUser` at each preview. Enable Navidrome's Report Real Path setting so `getSong` reports the absolute server path and file size. In Docker, add the preview override and mount the *same* library that Navidrome sees, read-only:

```sh
export NAVIDROME_URL=http://your-navidrome-host:4533
export METADATA_SOURCE_PREFIX=/music
export METADATA_MUSIC_HOST_PATH=/volume2/Music/Library
export METADATA_NAVIDROME_USER=your-admin-username
docker compose -f web/compose.yaml -f web/compose.metadata-preview.yaml up -d --build
```

The example maps `/music/2025/Example.m4a` to `/metadata-music/2025/Example.m4a` inside the app, corresponding to `/volume2/Music/Library/2025/Example.m4a` on a UGREEN NAS. The Docker-native bind mount avoids the Windows SMB drive letter and UNC translation altogether. The container user needs read access. No credentials or local host paths are hardcoded. Native process deployments can instead set `METADATA_SOURCE_PREFIX`, `METADATA_MOUNT_ROOT` and `METADATA_NAVIDROME_USER` together; the mapping implementation supports Linux/POSIX mounts and Windows UNC or absolute drive folders for read-only previews. Physical Windows/SMB validation remains pending. Never mount unrelated directories or the NAS root.

In Now Playing expand Metadata file mapping and select Check file mapping. Only the exact upstream song ID is accepted, not a user-entered path. The preview demands a segment-by-segment prefix match, refuses relative/traversal paths and symlinks, checks that the target is a single-link regular M4A, MP3 or FLAC file under the configured root, opens read-only and compares file identity and reported size. This does **not** establish that tags/audio match the track, nor protect against every possible concurrent filesystem race. It is not a write authorization. A later writer must independently verify identity, implement explicit preview/confirmation, race-safe backup/atomic replacement and rescan handling; the mapping-preview endpoint itself cannot write. All tests use temporary fixtures; real NAS mapping remains unverified.

## Smart playlists (M4 preview)
Open Playlists and expand Smart playlist builder. Name the playlist, choose All or Any conditions, add rules for title, artist, album, genre, year, play count, rating, favorites, recent dates or another playlist ID, set sorting and a bounded 1–5,000 track limit. The JSON preview is the exact content of the downloadable `.nsp` file. Use your existing Navidrome playlist import folder and scan to import it; see [Navidrome's smart playlist instructions](https://www.navidrome.org/docs/usage/smartplaylists/). The playlist owner and rules are handled by Navidrome, not the browser. This first editor supports creating flat rule groups only. It does not evaluate matching tracks, edit existing rule files, directly save to Navidrome, or modify the music mount. The live import on the user's Navidrome version has not been tested. The automated suite validates the generated rules and Chromium verifies the downloaded JSON. Read-only metadata path preview is implemented separately; tag editing remains open.

## Install on mobile or desktop (M5 preview)
The built web app supplies a standalone web app manifest, original Primuse Web icons and a network-only service worker. Use the browser's install or Add to Home Screen option after opening the app through a trusted HTTPS reverse proxy. On iPhone/iPad, use Safari's Share menu and Add to Home Screen. The service worker registers only in a secure context in production, and intercepts only root-page navigation; it shows a generic reconnect page when the network is unreachable. No API responses, audio, lyrics, artwork, credentials or personal library data are written to Cache Storage. Offline music and background playback guarantees are not implemented. Native install UI, iOS background playback and physical devices still require acceptance testing. For development verification, run `npm run build`, `npm test`, and `CHROMIUM_PATH=/path/to/chromium node test/browser-pwa.mjs` (omit CHROMIUM_PATH when using Playwright's installed browser). The browser test uses a local mock server and checks manifest, service worker activation, offline fallback, empty Cache Storage, reconnection and logout. TV keyboard navigation and a Windows local launcher are available; real-device acceptance and an optional native wrapper remain open.

## Windows PC preview — no Primuse Docker container required
Navidrome can stay on your NAS while the Primuse Web server runs locally on your Windows PC. Install [Node.js 24 or later](https://nodejs.org/), extract the development branch ZIP to a normal writable folder, open the `web` directory and double-click **Start Primuse Web.cmd**. The first launch installs the pinned dependencies (internet access required), then builds and starts the app, prompts for your Navidrome address, and opens your default browser to `http://127.0.0.1:8088/`. For example, enter `http://192.168.1.200:4533` if that is your Navidrome address. Sign in normally in the browser. Only the server URL is saved under `%LOCALAPPDATA%/Primuse Web/settings.json`; the password stays in the same bounded server memory used by the NAS deployment. Close the launcher window to stop the server. Use **Configure Primuse Web.cmd** to change the server address, then restart. The desktop launcher binds to loopback only, rejects other Host headers, and allows optional file mapping and experimental Windows saving via Configure Music Files.cmd; motion provider configuration remains disabled in the local launcher. No Docker or PowerShell is necessary. For a standalone app window, use the browser's install option where supported; this is not a native executable installer. A port collision fails rather than silently connecting to another service. Automated tests validate URL-only settings and the local HTTP boundary; the Windows batch launch and native installation UI have not yet been tested on a physical Windows PC.

## TV mode (M5 preview)
Enable TV mode on sign-in or in Settings, or open the app with `?tv=1` (use `?tv=0` to explicitly start without it). It enlarges controls on wide displays, highlights focus and maps directional keys to nearby enabled controls without wrapping. Enter activates the focused button; Escape/Back returns from album/playlist detail or dismisses supported dialogs. Text caret, select and slider native arrow behavior is preserved where applicable; Tab remains available. D-pad focus stays inside open dialogs. The preference is saved in the browser when storage permits. A Chromium smoke test (`node test/browser-tv.mjs`) exercises simulated arrows, Enter, modal focus and Back/Escape, and opt-out persistence. Physical LG/Google TV browser behavior, native remote Back handling, codec compatibility and focus behavior on older browsers remain unverified.

## Settings (M1a preview)
Select Settings from the sidebar. The dialog includes a real authenticated Navidrome ping (Test connection), account and deployment configuration guidance, browser/account-local library density, TV mode, current volume, the global saved-offset switch, opt-in session scrobbling, and file-mapping/motion-bridge configuration status. Only validated non-secret density is stored in the new local browser preference record; credentials remain server-side. The test never accepts a client-supplied URL or returns upstream URLs or credentials. Music file access status indicates whether preview is configured for the account, not a verified path or write authorization. The Windows configuration launcher is still the supported way to change server addresses; in-app server and SMB/UNC configuration, scan controls and tag writes remain open. The separate Configure Music Files.cmd launcher configures file mapping and explicit Windows test-save opt-in. The Chromium keyboard smoke test also verifies the connection test, density/offset persistence and scrobble opt-in reset. The PWA and player smoke tests pass separately.

## Windows music file access (read-only M1a)
1. Enable Navidrome's Report Real Path setting, then determine the absolute POSIX path prefix Navidrome actually reports for the library (for example `/music`, not a Windows path).
2. Make the matching music folder accessible in Windows File Explorer, using Windows-managed SMB credentials. Close the local Primuse Web process and open **Configure Music Files.cmd** in `web/`.
3. Enter the Navidrome prefix, an explicit matching Windows UNC share/folder such as `\\\\NAS\\Music\\Library` or an absolute mapped-drive folder such as `Z:\\Library`, and the Navidrome administrator username permitted to inspect files. Drive roots, administrative shares, device namespaces, alternate data streams, unsafe Win32 filenames and ambiguous path segments are rejected. The UNC share root is permitted only as an explicit configured share. Nothing is mounted or modified by the launcher; it saves only the mapping and username in local settings, never SMB credentials. Changing the Navidrome server clears the mapping. Type `disable` at the prefix prompt to disable it.
4. Restart Primuse Web, sign in as that administrator, select a track, and use Now Playing > Metadata file mapping > Check file mapping. This checks exact upstream ID, administrator role, path prefix, canonical path, regular single-link file, file identity and size. It opens only read-only and allows one mapping check at a time. SMB servers that do not report a usable file identity, or that resolve the root to a different path/namespace, fail closed. Windows canonical comparisons tolerate case and trailing separator differences only; the check does **not** prove that all reparse-point/race conditions are safe for writes, nor that the file's embedded tags identify the expected song.

Windows path parsing and adversarial cases run on the Linux test environment, plus a desktop API test against a temporary POSIX fixture. Actual UNC/mapped-drive behavior, share authentication, disconnects and reparse handling require Windows acceptance before enabling writes. The mapping milestone passed 36 automated tests; the subsequent embedded-tag milestone verified the full build, 37 tests and four Chromium smoke tests. The embedded M4A tag reader/proposal verifier is now implemented as described below; Windows/SMB metadata writes are opt-in and require acceptance testing.

## Embedded M4A/AAC tags (read-only editor, M1a)
With verified music file mapping configured, install [Python 3.11+ for Windows](https://www.python.org/downloads/windows/) with the Python launcher enabled and double-click **Install Metadata Support.cmd** once (installs the pinned `mutagen==1.47.0` package in the Windows user's Python environment). Restart Primuse Web. Select **Tags** beside a song in an album, search results, favorites or playlist; no playback or navigation change is necessary. Choose Load embedded tags. Edit title, artist, album, album artist, date/year, comment or genres (one value per line). **Add genre** appends a distinct value to the existing list without replacing it; Verify proposed tags shows the actual before/after values. More standard tags includes composer, grouping, copyright, track/disc numbers (number or number/total) and BPM. Other formats remain pending.

The Node backend opens the mapped resource read-only using the same exact-ID/admin/path/identity checks and copies at most 128 MiB through the verified file handle into a private temporary directory on the host. The local Mutagen helper receives only the copy, never the original SMB/NAS path. It verifies the SHA-256 revision, normalized title/artist/album identity (some multi-artist or stale catalog entries may require a rescan before preview succeeds), writes the requested fields to the copy, reopens it, compares all unrelated tags readable by Mutagen including artwork/freeform values, and checks the MP4 media-data box hashes. The backend rechecks file identity and timestamps after the operation. It deletes the copy on normal completion; an abrupt process interruption can leave local temporary files. The preview is not a guarantee about every MP4 atom, NAS filesystem attribute or atomic write behavior. The read-only editor remains the default; see the separate opt-in Linux save workflow below.

For Docker use the existing read-only overlay (`METADATA_TAG_PREVIEW=1`); the Docker recipe installs Python and Debian's Mutagen and the overlay provides a size-limited temporary filesystem. The Docker image has not been built here. For Windows the local launcher enables the tag API only when a mapping is configured; missing Python/Mutagen is reported when loading metadata. Tests run against a synthetic silent AAC fixture, including an embedded image, unrelated/freeform tags, stale revisions, mismatched identity, Unicode and original-byte preservation. `node test/browser-tags.mjs` requires Python/Mutagen and Chromium; verifies the library entry point, genre append/deduplication, verified preview, unchanged original and mobile layout. All 39 tests ran with Mutagen installed, and all four Chromium smoke tests passed. Actual Windows/SMB file identity and Python launcher behavior remain unverified on a physical PC.

## Additional standard and custom tags (M1a)
The M4A editor now has More standard tags and an **Add tag** control. Type a custom name such as `MOOD`, `LABEL`, `ISRC`, `BARCODE`, `CATALOGNUMBER`, `LANGUAGE` or your own named text field. Values are multi-valued, one per line. Existing editable iTunes UTF-8 freeform text tags are discovered automatically, shown as named fields and may be previewed for editing or removal; new names are canonicalized to uppercase, while existing atom spelling is preserved. Standard track/disc numbers and BPM use native typed MP4 atoms. New custom text fields use `----:com.apple.iTunes:NAME`. Names, values and counts are bounded; standard aliases, iTunes playback-critical names, binary or ambiguous case-duplicate custom tags are not edited. Other namespaces, unsupported values, artwork and unrelated readable metadata remain preserved by verification. Navidrome can import custom tags; some require its [custom tag configuration](https://navidrome.org/docs/usage/customtags/) to become available for display/filtering. This does not change Navidrome configuration or its live library. Preview changes only apply to a temporary copy; the separate save workflow can apply a confirmed proposal. The expanded synthetic integration test checks freeform additions/updates/removals, numeric tags, unsupported/ambiguous tag rejection and original byte preservation. The browser editor smoke test verifies adding a named multi-valued tag and track number. All 39 automated tests and four Chromium smoke tests passed. Windows/SMB and Docker deployment acceptance remain open.


## Confirmed single-track M4A file saving (experimental local Linux only)

**Default remains read-only. Do not enable this against a live music library yet.** This section describes Linux only; see the separate Windows procedure below. On Linux, CIFS/SMB, NFS, tmpfs and unknown filesystem types are refused; the Linux helper recognizes ext-family, XFS, Btrfs and overlay filesystem types and requires a successful native atomic exchange. Only ext4 was exercised for actual saves here. Docker deployment, UGREEN NAS and physical Windows/SMB acceptance remain pending.

For a disposable Linux test library only, configure the existing path mapping and `METADATA_TAG_PREVIEW=1`, then set `METADATA_WRITE_ENABLED=1` and `METADATA_BACKUP_ROOT` to an existing absolute, non-symlink directory outside the mapped music root, owned by the service UID with mode 0700. Music and backup directories must support local filesystem operations and be writable by the service. Do not run the app as root to bypass permissions. The optional `compose.metadata-write.yaml` override is separate from the default and read-only preview override. Use it only with a disposable Navidrome catalog indexing the same disposable files. Do not combine the two metadata overrides.

In the tag editor, load tags, edit, and verify proposed tags. Only a changed, verified proposal can expose Save to music file. The user must explicitly confirm the exact proposal. Optional rescan is requested only after verified save; the app distinguishes a successful save from an unavailable/not-requested rescan. A refresh may require waiting for the scan or initiating a full scan manually. The original modification time is recorded; the new file receives a new modification time to help scanners detect the edit.

Safety properties:
- Exact upstream song ID and allowed administrator, path/size checks, embedded title/artist/album identity, revision SHA-256, and a ten-minute one-use token bound to the logged-in session and exact proposed file bytes. The server re-verifies the proposal at save time.
- No in-place overwrite. A private full-byte original backup and a prepared transaction journal are written, synced and hash-verified before staging. The staged replacement must match the verified hash, preserve owner/group, mode and extended attributes (including ACLs exposed as xattrs), and be on the same filesystem as the target. Unsupported operations refuse saving. The original is rechecked immediately before native Linux `renameat2(RENAME_EXCHANGE)`; there is no unsafe fallback.
- The replacement and displaced original are verified after exchange and a committed journal is persisted. Mutagen checks the audio media-data hashes, edited tags and unrelated readable tags including artwork; this is not a guarantee about every proprietary or unparsed MP4 atom.
- The original is retained twice: `<backup root>/<transaction>/original.m4a` plus a hidden `.primuse-<transaction>.pending` file adjacent to the track after successful exchange. The journal records both hashes, original path, metadata and staging filename. Neither is automatically pruned. Plan for extra disk space and operator-managed retention; do not delete the displaced file until reviewing the journal. A failed or interrupted operation may leave a partial backup/journal or staged file. An uncertain result never triggers a rescan; inspect the transaction before retrying.
- Advisory locking cannot stop non-cooperating external writers. Stop other music editors or download/repair processes touching the disposable test files. The exchange retains the displaced inode rather than destroying it if another process has it open. Do not use on a live library without additional recovery and filesystem acceptance testing.

**Recovery:** There is not yet an automatic restore button. On an uncertain or unwanted save, stop Primuse Web and other writers, inspect the private prepared/committed journal, compare SHA-256 of the target, displaced file and backup, and preserve all versions. Restore only the exact verified original to the intended location using an offline administrator-controlled process after checking the current file for newer edits. The journal records the original mode, owner, group, timestamps and base64 extended attributes; the retained displaced inode is preferred when verified. Do not blindly overwrite a more recently changed file. A guarded automated rollback remains a roadmap task.

The automated test uses a disposable synthetic silent M4A on ext4 and a mock Navidrome server: exact backup, source/preview checks, confirmed save, preserved mode and xattr, custom tag/genre readback, cross-session/refused/stale/replayed saves and optional rescan. The additional Chromium test exercises the explicit confirmation and real fixture save (`PRIMUSE_TEST_WRITE=1 node test/browser-tags.mjs`). Existing preview tests continue to assert zero changes to the mapped source without confirmation. No user's live music, NAS, Navidrome database or Windows share was accessed.


## Windows desktop metadata saving (experimental; no Docker)

Windows uses its existing SMB client, not a container or Navidrome database
write. Use a **disposable test catalog/library** first. Do not enable this on
your main library until native Windows and the actual NAS share pass acceptance.

1. Install Python 3.11+ with the Windows Python launcher and run **Install
   Metadata Support.cmd**. The existing Mutagen editor supports M4A only.
2. Create a dedicated, private, writable backup folder in File Explorer,
   outside **every** directory Navidrome indexes. For example, if the music
   root is `\\NAS\Share\Music\Library`, use
   `\\NAS\Share\Metadata-Backups` (adjust to the actual share
   and ensure Navidrome does not index it). Use Windows-managed SMB credentials;
   the app never stores them. The Windows user needs read/create/rename/delete
   permissions on the test music folder and backup folder. Use a canonical
   UNC path if a mapped drive resolves to another namespace.
3. Close Primuse Web. Run **Configure Music Files.cmd**, enter the actual
   Navidrome real-path prefix, matching Windows directory and administrator
   username, type `ENABLE` at the experimental saving prompt, and enter
   the existing backup folder. Enter alone leaves saving disabled. A server
   change clears both mapping and write configuration.
4. Restart, sign in, open Tags on a test M4A, load embedded tags, edit, verify,
   and explicitly confirm Save to music file. A successful save shows the
   transaction ID and optional rescan result. Check the original audio and
   embedded tags in an independent player/tag tool, and check Navidrome after
   its scan. No manual database modifications are needed.

The Windows writer copies the original bytes to
`<backup root>/<transaction>/original.m4a`, flushes and hashes them, records
`prepared.json`, then stages the already-verified edited bytes next to the
track with a non-audio extension. It uses native `ReplaceFileW` (with an
adjacent displaced-original file; no ignore-merge flags), not an in-place
overwrite or delete-and-copy fallback. A read handle denies concurrent write
opens; directory/reparse, source identity, size, hash, visible permissions
and staged bytes are checked. It verifies the replacement and displaced
original hashes, Windows owner/group/DACL, basic exposed attributes and new
mtime before recording `committed.json`. Native Windows security descriptors
do not prove preservation of NAS-specific Linux xattrs, server-side ACL
semantics, all alternate streams, SMB crash durability or protection from
non-cooperating directory renames. Unsupported replacement/permission
operations fail closed; errors after replacement begins are uncertain, not
reported as success. Keep both backup and displaced original; neither is
pruned automatically.

A `.primuse-windows-write.lock` in the backup root prevents another save
during an active transaction and remains if the helper crashes or the
replacement outcome is uncertain. Stop all writers, inspect the transaction
journal, compare SHA-256 of original/target/stage/displaced files and preserve
every version before restoring manually. Do not remove the lock until the
outcome is verified and recovery is complete. Pre-replacement failures can
leave partial backups or staging files; no replacement has been attempted.
There is no automated restore UI yet. Keep the backup folder private and
maintain a separate independent backup for NAS/drive failure.

### Windows acceptance checks

Run from the web directory (Command Prompt, not PowerShell):
```cmd
node --test test/windows-write-helper.test.ts test/desktop.test.ts test/tag-write.test.ts
```
To exercise the same confirmed-save integration test on SMB, set the root to
an existing disposable, writable test share directory. The test creates a
unique subfolder, synthetic silent fixture and backup directory, uses a mock
Navidrome server and removes its own subfolder only after all assertions pass.
A failed SMB test keeps its isolated subfolder for inspection. The Windows
writer uses a non-dot-prefixed `primuse-<transaction>.stage` filename to avoid
SMB servers marking the replacement track hidden. It still verifies hashes,
permissions, file attributes and timestamp separately before committing:
```cmd
set "PRIMUSE_TEST_SMB_ROOT=\\NAS\Share\DisposableTest"
node --test test/tag-write.test.ts
set PRIMUSE_TEST_SMB_ROOT=
```
Also test denied backup permissions, file open for writing in another editor,
NAS disconnect before and during replacement, retained lock/journal and
manual recovery using disposable files only. The simulation tests cover
backup integrity, stale source refusal, backup-root confinement and ambiguous
replacement recovery; native ReplaceFileW and the actual NAS have not been
tested in the Linux development environment. The Linux writer and Docker
configuration are unchanged. Remaining M1a work: Windows/SMB acceptance,
guarded restore and backup retention, catalog refresh after rescan, in-app
file mapping/settings; MP3/FLAC, artwork editing, batch tags and advanced
metadata are subsequent work.

Development verification for this Windows writer change: production TypeScript/Vite
build, all 42 Node tests (including the four Python transaction subtests), and
Chromium confirmed-save smoke passed on Linux with Mutagen 1.47.0. The native
Windows replacement and physical share tests remain unverified. The full
upstream Swift architecture gate was not available in this web-only workspace.


### Windows SMB diagnostic test update

The confirmed-save SMB integration test preserves its uniquely created test directory if a Windows save reports an uncertain outcome. It prints the preserved directory path and does not recursively delete transaction evidence. On success, it removes only its own uniquely created subdirectory; pre-existing test folders are not modified. The Windows writer reports the transaction phase and Windows error code where available, distinguishing pre-replacement refusal from an uncertain ReplaceFileW/post-replacement outcome. Do not retry an uncertain transaction until its backup and adjacent files have been inspected.
