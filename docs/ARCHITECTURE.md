# YUKI — System Architecture

## 1. High-Level Architecture

YUKI runs as a modular Node.js ESM monolith backed by Express 5, `node:sqlite` (with WAL mode and FTS5), local Edge + FFmpeg media rendering, and a Three.js / `@pixiv/three-vrm` WebGL frontend.

```text
+-----------------------------------------------------------------------+
| Frontend Browser HUD (`public/`)                                      |
|  - `index.html`, `styles.css`, `app.js`                               |
|  - `js/companionEngine.js` -> `companionScene.js` + `animeAvatarRig.js` |
|  - `js/voiceSync.js` (Web Audio amplitude + fallback speech cadence)  |
|  - Auth overlay (`401` login flow), speech turn cancellation, panels  |
+-----------------------------------+-----------------------------------+
                                    | HTTP/JSON + Blob Audio/MP4
                                    | (Same-Origin + Token/HMAC Cookie)
                                    v
+-----------------------------------------------------------------------+
| Express 5 API & Security Gateway (`src/app.js` + `src/server.js`)     |
|  - Security headers, rate limiters, `sameOriginGuard`, `requireOwnerAuth` |
|  - Static vendor mounts: `/vendor/three`, `/vendor/three-vrm`         |
|  - Twilio Webhook HMAC verification (`POST /api/twilio/voice`)        |
+-------+-------------------------+------------------------+------------+
        |                         |                        |
        v                         v                        v
+------------------+   +----------------------+   +---------------------+
| Gemini Brain     |   | Assistant Services   |   | Auto-Pilot Pipeline |
| `geminiBrain.js` |   | `stocksService.js`   |   | `trendingService.js`|
| - Tool Allowlist |   | `youtubeService.js`  |   | `videoRenderer...`  |
| - 25s Timeout    |   | `calendarService.js` |   | `youtubeUpload...`  |
| - Tool Envelopes |   | `callsService.js`    |   | `autoPilotService`  |
| - Dedup Guard    |   | `elevenLabsService`  |   | - FIFO Render Queue |
+--------+---------+   | `studioService.js`   |   | - Crash Recovery    |
         |             +----------+-----------+   | - Persistent Sched. |
         v                        |               +----------+----------+
+---------------------------------+--------------------------+----------+
| Persistent Store (`src/db.js`, `data/ultron.db`) & Disk (`data/videos/`) |
|  - Tables: `memories`, `memories_fts` (FTS5), `conversation_summaries`, |
|    `messages`, `calendar_events`, `contacts`, `call_logs`, `leads`,     |
|    `app_settings`, `autopilot_jobs`, `channels`                         |
+-------------------------------------------------------------------------+
```

---

## 2. Backend Module Responsibilities (`src/`)

| File | Responsibility |
|---|---|
| `src/server.js` | Entry point: boots `dotenv`, initializes Express app on `PORT || 3456`, logs YUKI Companion OS status. |
| `src/app.js` | Dependency wiring (`createApp`), middleware stack (security headers, rate limiters, `sameOriginGuard`, `requireOwnerAuth`), HTTP endpoints, Twilio signature check, path containment checks. |
| `src/configManager.js` | Reads/writes allowed keys in `.env` (`ALLOWED_KEYS`), returns redacted integration statuses (`getStatus()`). |
| `src/db.js` | Initializes SQLite (`WAL`, `foreign_keys = ON`), idempotent column migrations, composite/active indexes, `memories_fts` virtual table + triggers (`memories_ai`, `memories_ad`, `memories_au`), and channel seeding. |
| `src/utils/security.js` | `isPrivateOrReservedIp`, `validateExternalUrl`, `safeFetch`, `computeTwilioSignature`, `verifyTwilioSignature`, `isLoopbackAddress`, `safeTokenEqual`, `createRateLimiter`, `parsePositiveId`. |
| `src/services/memoryService.js` | FTS5 BM25 memory recall, typed/provenance/confidence storage, contradiction prefix superseding, transactional `correctMemory`, safe JSON tool deserialization, and >24-message conversation compaction into `conversation_summaries`. |
| `src/services/geminiBrain.js` | `ALLOWED_TOOLS_BY_MODE` policy, untrusted memory/summary framing, multi-step tool loop (max 6 steps), unified `{ success, data, error }` envelope, duplicate call guard, `correct_memory` tool, 25s timeout, transient fallback models. |
| `src/services/autoPilotService.js` | Startup interrupted-job recovery, persistent schedule in `app_settings`, single-concurrency `renderChain` queue, cancellation tracking, per-job `logs_json` & `attempts`. |
| `src/services/trendingService.js` | YouTube Data API / `ytInitialData` / AniList GraphQL topic discovery, YouTube HTTP 400 fallback, Gemini script planner, and `planVideoFromCustomStory`. |
| `src/services/videoRendererService.js` | Synthesizes voiceover (ElevenLabs / `msedge-tts`), renders dual-layer Edge PNG visuals (`bg-i.png` + transparent `hud-i.png`), compiles MP4 via FFmpeg (`@ffmpeg-installer/win32-x64`), cleans temp HTML files in `finally`. |
| `src/services/youtubeUploadService.js` | Refreshes Google OAuth token and streams MP4 (`Readable.toWeb(fs.createReadStream(...))`) + thumbnail to YouTube resumable upload API. |
| `src/services/stocksService.js` | Yahoo Finance chart/symbol lookup with 30s per-instance TTL cache (`quoteCache`) + Alpha Vantage fallback. |
| `src/services/youtubeService.js` | YouTube search via Data API v3 or resilient HTML `ytInitialData` fallback. |
| `src/services/calendarService.js` | Local SQLite events (validating `endTime >= startTime`) + optional Google Calendar API sync. |
| `src/services/callsService.js` | Contact book + Twilio Programmable Voice calls + local `call_logs`. |
| `src/services/elevenLabsService.js` | ElevenLabs TTS with automatic fallback when library voices return HTTP 401/402. |
| `src/services/studioService.js` | Persona mode config (`personal` / `agency_receptionist`), packaging linter, chapter validator, dead-air detector, and lead CRM. |

---

## 3. Frontend 3D Companion & HUD Architecture (`public/`)

- `public/index.html` & `public/styles.css`: Cyberpunk glassmorphic HUD floating around the full-viewport Three.js canvas (`YUKI // 3D Anime AI Companion OS`), plus custom story inputs, Auto-Pilot cancel controls, and auth token login overlay.
- `public/app.js`: UI state store, centralized auth-aware fetch helper, speech turn cancellation (`stopActiveSpeech`, `speechTurnId`, `AbortController`), cached Web Speech voice selection (`voiceschanged`), and public-publish `window.confirm()` gate.
- `public/js/companionConfig.js`, `animeAvatarRig.js`, `companionScene.js`, `voiceSync.js`, `companionEngine.js`: Procedural + optional `.vrm` silver-blue cat-ear anime companion rig with 9 emotions, blinking, breathing, head/ear tracking, lighting, particles, and voice lip-sync.
