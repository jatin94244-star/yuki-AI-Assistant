# YUKI — Modernization & Scale Roadmap

## Completed Milestones (Phases 0–4)

- **Phase 0 (Baseline Audit & Core Visual/UX Fixes):** Fixed Panel 01 FFmpeg frame freeze via dual-layer compositor, added custom story Auto-Pilot workflow, resolved YouTube HTTP 400 crash, launched YUKI silver-blue cat-ear 3D anime companion.
- **Phase 1 (Security Hardening):** Added `src/utils/security.js`, owner token/loopback auth, `sameOriginGuard` CSRF protection, SSRF URL/IP/DNS guard, Twilio webhook HMAC validation, server-side tool allowlist (`ALLOWED_TOOLS_BY_MODE`), secret redaction, and explicit confirmation gates.
- **Phase 2 (Reliability & Recovery):** Added SQLite query indexes, Auto-Pilot crash recovery on startup, persistent scheduling, sequential render queueing (`maxConcurrent = 1`), job cancellation, safe JSON parsing, calendar interval validation, temp file cleanup, and frontend speech overlap cancellation.
- **Phase 3 (AI & Memory Architecture):** Implemented SQLite FTS5 (`memories_fts`), typed/provenance/confidence memories, contradiction superseding, `correct_memory` tool, >24-message conversation compaction (`conversation_summaries`), `<untrusted_user_memory>` data boundaries, unified `{ success, data, error }` tool envelopes, duplicate call suppression, and 25s LLM timeouts.
- **Phase 4 (Performance & Verification):** Added 30s stock quote TTL caching, streaming disk MP4 YouTube uploads (`Readable.toWeb`), Phase 1–4 test suite (`24/24` passing), updated `README.md`, and complete `docs/*.md` documentation.

---

## Phase 5 — Browser QA, Resumable Upload Recovery & Smarter Summarization

1. **Automated Browser E2E Suite (Playwright)**
   - Smoke-test HUD boot, WebGL `<canvas>` context health, emotion transitions, auth overlay (`401` login), and speech-cancel behavior automatically in CI.
2. **Multi-Chunk Resumable YouTube Upload Retry (`src/services/youtubeUploadService.js`)**
   - Upload large MP4s in configurable chunks with `Content-Range` offset querying so transient disconnects resume instead of restarting from byte `0`.
3. **Optional Async LLM Conversation Summarizer (`src/services/memoryService.js` + `geminiBrain.js`)**
   - Complement deterministic turn compaction with background Gemini-condensed summaries when quota/key is configured.
4. **Dependency Cleanup (`package.json`)**
   - Audit whether `ffmpeg-static` can be removed safely in favor of `@ffmpeg-installer/win32-x64` (or platform-specific resolver).

---

## Phase 6 — Multi-Session UI, Observability & Production Deployment

1. **Multi-Session Chat Switcher in HUD**: Expose `session_id` tabs/switching in `public/app.js` using existing DB `session_id` support.
2. **Structured Metrics & Health Dashboard**: Expose queue depth, render durations, Gemini latency/fallback counts, and cache hit ratio via `/api/health`.
3. **Container / Reverse-Proxy Deployment Kit**: Add production `Dockerfile` / Caddy / Nginx TLS termination examples with required `TWILIO_WEBHOOK_URL` and `API_ACCESS_TOKEN` checks.
