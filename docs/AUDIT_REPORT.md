# YUKI — Master Engineering Audit Report

**Project:** YUKI (formerly ULTRON) — 3D Anime AI Companion & Autonomous Content/Assistant OS  
**Runtime:** Node.js (`v24.x` ESM, `node:sqlite` + FTS5) + Express 5 + Three.js / `@pixiv/three-vrm`  
**Audit Scope:** Phases 0–4 completion state across backend (`src/`), frontend (`public/`), database schema, security controls, AI/memory architecture, and automated tests (`tests/ultron.test.js`).

---

## 1. Overall System Health Score: **86 / 100**

| Dimension | Pre-Hardening Baseline | Post-Phase 4 Score | Notes |
|---|---:|---:|---|
| Security & Authorization | 32 / 100 | **88 / 100** | Token/loopback auth, CSRF guard, SSRF validator, Twilio HMAC verification, confirmation gates, mode tool allowlist |
| Reliability & Error Handling | 55 / 100 | **86 / 100** | Startup Auto-Pilot crash recovery, single-concurrency render queue, job cancellation, persistent schedule, safe JSON parsing |
| AI Brain & Tool Calling | 62 / 100 | **87 / 100** | Unified `{ success, data, error }` tool envelope, 25s timeouts, duplicate-call guard, model fallback, `correct_memory` |
| Memory Architecture | 50 / 100 | **85 / 100** | SQLite FTS5 BM25 ranking, typed memories, provenance & confidence, contradiction superseding, auto-summarization |
| Performance & Media Pipeline | 64 / 100 | **83 / 100** | Dual-layer Edge+FFmpeg full-screen compositor, 30s stock quote cache, streaming YouTube upload; `ffmpeg-static` legacy dep remains |
| Frontend & 3D Companion | 70 / 100 | **82 / 100** | 3D silver-blue cat-ear companion, WebGL fallback safety, voice overlap cleanup, login modal; needs browser E2E automation |
| Test Coverage | 58 / 100 | **88 / 100** | `24/24` automated backend/pipeline/security/memory/brain tests passing (`npm test`); frontend UI lacks headless DOM tests |

---

## 2. Executive Summary of Subsystems

### AI Architecture (`src/services/geminiBrain.js`)
- Enforces server-side tool allowlists via `ALLOWED_TOOLS_BY_MODE` (`personal` vs `agency_receptionist`), ensuring assistant personas do not rely solely on system prompt text for authorization.
- Frames recalled memories and conversation summaries inside explicit untrusted-data tags (`<untrusted_user_memory>`, `<untrusted_conversation_summary>`) to reduce prompt-injection risk from stored text.
- Normalizes tool execution through unified `{ success, data, error: { code, message } }` envelopes, caps turn steps (`< 6`), deduplicates identical `{ name, args }` calls within a single turn (`seenToolCalls`), wraps model requests in a 25s timeout (`generateWithTimeout`), and falls back across candidate models on transient `429`/`503`/`500`/`404` failures.

### Memory System (`src/db.js`, `src/services/memoryService.js`)
- Migrated from simple `LIKE` queries to SQLite `FTS5` virtual table (`memories_fts`) with automatic `INSERT`/`DELETE`/`UPDATE` triggers and BM25 relevance ordering.
- Tracks `memory_type` (`semantic`, `preference`, `task`, `episodic`, `working`), `source` (`user`, `correction`, etc.), `confidence`, and `superseded_by`.
- Handles contradictory statements automatically via prefix matching (e.g., `"My timezone is ..."`) and explicitly via `correctMemory({ id, newContent })` (invocable from Gemini's `correct_memory` tool).
- Compresses older conversation turns beyond 24 messages per session into `conversation_summaries`.

### Performance & Media Pipeline
- **Video Renderer (`src/services/videoRendererService.js`)**: Uses a dual-layer compositor (`bg-i.png` + transparent RGBA `hud-i.png`), explicit single-frame `zoompan` timing to fix Panel 01 freeze issues, and cleans temporary `.png.html` files in a `finally` block.
- **Stocks (`src/services/stocksService.js`)**: Adds a 30s per-instance TTL cache (`quoteCache`) returning `{ ...data, cached: true }`.
- **YouTube Upload (`src/services/youtubeUploadService.js`)**: Streams rendered MP4 files directly from disk via `Readable.toWeb(fs.createReadStream(filePath))` + `duplex: 'half'` on native `fetch`, avoiding loading full multi-megabyte MP4s into a single heap `Buffer`.

### Security Controls (`src/utils/security.js`, `src/app.js`, `src/configManager.js`)
- Owner auth (`API_ACCESS_TOKEN` HMAC cookie / Bearer token, or loopback-only restriction when no token is configured).
- Origin/Referer `sameOriginGuard` CSRF protection on `/api/*`.
- Rate limiters (`generalApiLimiter` and stricter `sensitiveLimiter`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, positive `:id` validation (`parsePositiveId`), and path containment checks on video/thumbnail streaming routes.
- `validateExternalUrl` and `safeFetch` blocking private IPv4/IPv6 ranges, loopback, link-local metadata (`169.254.0.0/16`), and non-`http`/`https` schemes.
- Confirmation gates for outbound live Twilio calls and public YouTube publishing (`confirmed === true`), plus `X-Twilio-Signature` HMAC-SHA1 verification on `POST /api/twilio/voice`.

---

## 3. Observed Gaps & Missing Capabilities

1. **Automated Frontend Browser / WebGL E2E Tests**: Backend/Express/service/FFmpeg flows are well tested (`24/24`), whereas interactive DOM, Three.js WebGL canvas, Web Speech API mocks, and login overlay flows in `public/app.js` and `public/js/*.js` do not yet have automated headless browser tests.
2. **Multi-Chunk YouTube Resumable Retry**: `youtubeUploadService.js` streams from disk cleanly in one PUT, but does not implement `Content-Range` chunked resume recovery if an upload drops mid-stream on large long-form videos.
3. **Live External Credential Integration Verification**: Twilio live calls, Google OAuth live calendar/YouTube publish, and live ElevenLabs paid-voice calls were tested with HTTP mocks rather than live paid credentials.
4. **Legacy Dependency Cleanup**: `package.json` still lists both `ffmpeg-static` and `@ffmpeg-installer/win32-x64`; on Windows, `@ffmpeg-installer/win32-x64` works reliably while `ffmpeg-static` should be evaluated/pruned carefully without breaking lockfiles.
5. **Single-Process Constraints**: SQLite WAL, in-memory rate limiters, and the in-process FIFO render chain assume single-node execution on one host.

---

## 4. Top 10 Engineering Improvements (Completed + Remaining Priority)

1. *(Done)* Owner authentication (`API_ACCESS_TOKEN` / loopback guard), CSRF `sameOriginGuard`, and security headers (`src/app.js`).
2. *(Done)* SSRF URL/IP/DNS validation and timeout enforcement via `safeFetch` (`src/utils/security.js`).
3. *(Done)* Server-side tool allowlist (`ALLOWED_TOOLS_BY_MODE`) and explicit confirmation gates for calls & public uploads.
4. *(Done)* Twilio webhook `X-Twilio-Signature` HMAC verification (`src/utils/security.js`, `src/app.js`).
5. *(Done)* SQLite FTS5 memory indexing, contradiction superseding, `correct_memory`, and history summarization (`src/db.js`, `src/services/memoryService.js`).
6. *(Done)* Auto-Pilot startup crash recovery, persistent schedule, sequential queue, and job cancellation (`src/services/autoPilotService.js`).
7. *(Done)* Dual-layer transparent HUD video compositor fixing stuck Panel 01 rendering (`src/services/videoRendererService.js`).
8. *(Next)* Add Playwright/Puppeteer frontend UI smoke & WebGL companion interaction tests.
9. *(Next)* Add chunked `Content-Range` resumable retry logic for large YouTube uploads.
10. *(Next)* Replace static conversation summarization heuristic with optional async Gemini-condensed summaries + per-session isolation controls in UI.

---

## 5. Production-Readiness Verdict & Effort Estimate

- **Verdict:** **Ready for Single-Owner Local / Trusted LAN Deployment** (`API_ACCESS_TOKEN` enabled) and **Staged Beta** for semi-automated YouTube channel generation; **Not Yet Hardened for Multi-Tenant Public Internet SaaS** (no per-user multi-tenant DB partitioning, Redis rate limiting, or chunked upload resume).
- **Remaining Effort to Full Multi-User Production:** ~2–3 engineering weeks covering Phase 5–6 (frontend E2E browser suite, chunked YouTube upload recovery, OAuth UI token-exchange helper, observability metrics, and containerization/reverse-proxy TLS guide).

---

## 6. Recommended Target Architecture

```text
Browser UI (Three.js + VRM Companion + HUD Controls + AudioWorklet/WebSpeech)
       │  Same-Origin + Bearer / HttpOnly HMAC Cookie
       ▼
Express 5 Security & API Gateway (src/app.js)
  ├─ Rate Limiter, CSRF Origin Guard, Owner Auth, Positive-ID & Path Guards
  ├─ Twilio Webhook Signature Verifier (/api/twilio/voice)
  ├─ Brain Orchestrator (geminiBrain.js: Mode Allowlist, Tool Envelopes, 25s Timeout)
  ├─ Memory Engine (memoryService.js + FTS5 + Contradiction & Summary Store)
  └─ AutoPilot Worker Queue (autoPilotService.js -> Edge HUD PNGs -> FFmpeg -> Stream Upload)
       │
       ▼
SQLite WAL (`data/ultron.db`) + Local Media Store (`data/videos/`) + safeFetch External Egress
```
