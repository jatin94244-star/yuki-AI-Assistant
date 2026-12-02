# YUKI — Implementation Log

Chronological log of major modernization upgrades delivered directly on the active codebase (`ultron-assistant`).

---

## Pre-Hardening Feature & Bugfix Upgrades

1. **Full-Screen Dual-Layer Video Compositor (`src/services/videoRendererService.js`)**
   - Split headless Edge rendering into full-bleed background PNGs (`bg-i.png`) and transparent RGBA HUD overlay PNGs (`hud-i.png`), fixing Panel 01 stuck-frame issues during FFmpeg `zoompan` transitions.
2. **Custom Story Support & YouTube HTTP 400 Resilience (`src/services/trendingService.js`, `public/index.html`, `public/app.js`)**
   - Added `planVideoFromCustomStory`, UI inputs for user-supplied story scripts, AniList trending manga discovery, and safe topic-seed fallback when YouTube search returns HTTP 400.
3. **3D Anime Companion & YUKI Rebrand (`public/js/*.js`, `public/index.html`, `public/styles.css`, `src/app.js`, `src/server.js`, `src/services/geminiBrain.js`)**
   - Replaced static/conventional dashboard styling with a live Three.js + `@pixiv/three-vrm` WebGL scene featuring **YUKI**, an expressive silver-blue wolf-bob cat-ear 3D anime companion with 9 emotional expressions, blinking, idle breathing, lip-sync (`voiceSync.js`), and holographic glass controls.

---

## Phase 1 — Security Hardening

- **Created `src/utils/security.js`**: Implemented IPv4/IPv6 private-range classifier, SSRF external URL & DNS validator, timeout-enforced `safeFetch`, Twilio HMAC-SHA1 signature verification, loopback detector, constant-time token comparison, positive ID parser, and sliding-window rate limiter.
- **Updated `.env.example` & `src/configManager.js`**: Added `API_ACCESS_TOKEN`, `TWILIO_WEBHOOK_URL`, and `security.authEnabled` status without leaking secret values.
- **Updated `src/app.js`**: Added `sameOriginGuard` CSRF check, `requireOwnerAuth` (Bearer/cookie/loopback), `POST /api/auth/login`, `GET /api/auth/status`, security headers, rate limiters, positive-ID checks, media path containment checks, public publish `confirmed: true` gate, and `X-Twilio-Signature` enforcement.
- **Updated `src/services/geminiBrain.js`**: Enforced server-side `ALLOWED_TOOLS_BY_MODE`, excluded owner memories in `agency_receptionist` mode, and required `confirmed: true` for live Twilio `make_call`.
- **Updated all external fetch services**: Wired `safeFetch` timeouts & SSRF guards across stocks, YouTube, calendar, calls, ElevenLabs, trending, YouTube upload, and video renderer services.
- **Updated `public/app.js`**: Added `401` login modal handling and `window.confirm()` before public YouTube uploads.

---

## Phase 2 — Reliability, Recovery & Audio Hygiene

- **Updated `src/db.js`**: Migrated `autopilot_jobs` (`logs_json`, `attempts`, `updated_at`) and added query indexes (`idx_memories_cat_imp`, `idx_messages_session_id`, `idx_calendar_start`, `idx_autopilot_jobs_status_chan`).
- **Updated `src/services/autoPilotService.js` & `src/app.js`**: Added startup recovery for interrupted `queued`/`rendering` jobs, persistent `autopilot_schedule` storage in `app_settings`, single-concurrency FIFO `renderChain`, `cancelJob(id)`, per-job logs, and `POST /api/autopilot/jobs/:id/cancel`.
- **Updated `src/services/calendarService.js`, `youtubeService.js`, `memoryService.js`**: Validated `endTime >= startTime` and wrapped JSON deserialization in safe parsers.
- **Updated `src/services/videoRendererService.js`**: Ensured temporary `.png.html` files are cleaned in `finally`.
- **Updated `public/app.js`**: Implemented `stopActiveSpeech()`, `speechTurnId`, `AbortController`, `voiceschanged` caching, and Auto-Pilot job cancel button.

---

## Phase 3 — Memory Modernization & Gemini Brain Reliability

- **Updated `src/db.js`**: Added `memory_type`, `source`, `confidence`, `superseded_by` columns, `idx_memories_active`, `conversation_summaries` table, and `memories_fts` (`FTS5`) virtual table + `INSERT`/`DELETE`/`UPDATE` sync triggers.
- **Updated `src/services/memoryService.js`**: Added FTS5 BM25 query recall, safe FTS token sanitizer (`buildFtsMatchQuery`), automatic contradiction prefix superseding, transactional `correctMemory()`, and >24-message session compaction (`summarizeHistoryIfNeeded`).
- **Updated `src/services/geminiBrain.js`**: Added `correct_memory` tool, FTS5 query-relevant injection + `<untrusted_user_memory>` / `<untrusted_conversation_summary>` boundaries, unified `{ success, data, error }` tool envelope, per-turn identical tool-call deduplication (`seenToolCalls`), and 25s model request timeout (`generateWithTimeout`).

---

## Phase 4 — Performance & Verification

- **Updated `src/services/stocksService.js`**: Added 30s per-instance TTL quote cache (`quoteCache`).
- **Updated `src/services/youtubeUploadService.js`**: Streamed MP4 file uploads from disk (`Readable.toWeb(fs.createReadStream(filePath))` + `duplex: 'half'`) on native `fetch` while preserving mocked `Buffer` compatibility.
- **Updated `tests/ultron.test.js` & `docs/*.md` & `README.md`**: Added Phase 1–4 regression tests (`24/24` passing) and produced complete engineering documentation.
