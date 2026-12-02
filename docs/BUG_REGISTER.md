# YUKI — Bug Register

This register records observed defects found during audit & modernization (Phases 0–4) along with their root causes, applied fixes, regression risks, and verification procedures. No speculative bugs are presented as confirmed.

---

## Section A: Confirmed Bugs (Fixed & Verified)

### BUG-001 — Video Renderer Froze on Panel 1 During Multi-Panel MP4 Assembly
- **File:** `src/services/videoRendererService.js`
- **Exact line:** MP4 assembly `zoompan` filter construction (reworked in Phase 0 prior to Phases 1–4; current implementation writes dual-layer `bg-i.png` + `hud-i.png` with per-panel duration framing)
- **Existing behavior (historical):** Single composited panel frames caused `zoompan` timing mismatches so FFmpeg held Panel 1 visually across the entire video duration, and solid panel backgrounds covered too small/awkward a region.
- **Problem:** Multi-panel shorts/videos appeared frozen on the first panel after rendering.
- **Root cause:** FFmpeg `zoompan` duration/frame-rate alignment and single-layer overlay layout did not isolate animated full-screen background motion from crisp transparent HUD text/card overlays.
- **Severity:** High
- **Corrected design:** Dual-layer Edge headless render producing full-screen `bg-i.png` and transparent RGBA `hud-i.png` per panel, composed with aligned per-panel `zoompan` frame counts and cleaned temp `.png.html` files in a `finally` block.
- **Reason for correction:** Keeps UI HUD cards razor-sharp while animating full-screen backdrop motion smoothly across all panels.
- **Regression risks:** Higher headless Edge screenshot time (~23s in tests for full multi-panel render); depends on local Edge/Chromium availability.
- **Test procedure:** `npm test` -> `videoRendererService renders full-screen PNG layers, thumbnail, and multi-panel MP4 via ffmpeg` (passed in 23611ms).

---

### BUG-002 — YouTube Trending Search Returned HTTP 400 and Crashed Auto-Pilot Run
- **File:** `src/services/trendingService.js`
- **Exact line:** Trending search + fallback seed path (observed in test logs `[Trending] YouTube search failed, falling back to topic seed: YouTube search failed with HTTP 400.`)
- **Existing behavior (historical):** Unhandled upstream HTTP 400 from YouTube search aborted Auto-Pilot topic discovery before script planning.
- **Problem:** Triggering Auto-Pilot failed whenever YouTube returned HTTP 400 (e.g., query/parameter or region edge case).
- **Root cause:** Missing fallback from YouTube search failure to built-in curated topic seeds / AniList manga discovery.
- **Severity:** High
- **Corrected design:** Catch upstream search error, log sanitized failure reason, and fall back to category/topic seed planning (`trendingService discovers trending Manga via AniList GraphQL API`, `trendingService handles YouTube HTTP 400 gracefully without crashing Auto-Pilot`).
- **Reason for correction:** Ensures Auto-Pilot continues generating content even when external search temporarily rejects a request.
- **Regression risks:** Fallback topics are static seeds rather than live-scraped trends when upstream search is down.
- **Test procedure:** `npm test` -> `trendingService handles YouTube HTTP 400 gracefully without crashing Auto-Pilot` (passed).

---

### BUG-003 — Unauthenticated Network Access & Missing SSRF/CSRF Protection
- **File:** `src/app.js`, `src/utils/security.js`
- **Exact line:** `src/app.js:92-177`, `src/utils/security.js:8-95`
- **Existing behavior (historical):** `/api/*` routes accepted unauthenticated calls from any origin, exposed sensitive operations without CSRF/origin validation, accepted arbitrary external URLs without private-IP blocking, and accepted Twilio webhooks without signature verification.
- **Problem:** Any network-adjacent caller or malicious webpage could trigger configuration updates, AI calls, or internal HTTP probes (SSRF).
- **Root cause:** Absence of auth middleware, origin/referer enforcement, SSRF filter, and Twilio HMAC validation.
- **Severity:** Critical
- **Corrected code:** Added `sameOriginGuard`, `requireOwnerAuth` (token or loopback-only), `createRateLimiter`, `verifyTwilioSignature`, `validateExternalUrl`, and `safeFetch`.
- **Reason for correction:** Enforces defense-in-depth at the Express boundary and all outbound HTTP client boundaries.
- **Regression risks:** Remote non-loopback browsers must set `API_ACCESS_TOKEN` and sign in via `POST /api/auth/login` or send `Authorization: Bearer <token>`; reverse proxies altering Twilio's URL require setting `TWILIO_WEBHOOK_URL`.
- **Test procedure:** `npm test` -> `Security: API_ACCESS_TOKEN auth, CSRF origin block, Twilio signature verification, and public publish confirmation` and `Security: SSRF validator blocks loopback, metadata, private IPs, and non-http schemes` (both passed).

---

### BUG-004 — AI Prompt-Only Tool Restrictions & Missing Action Confirmation Gates
- **File:** `src/services/geminiBrain.js`, `src/app.js`
- **Exact line:** `ALLOWED_TOOLS_BY_MODE` & tool execution handlers in `src/services/geminiBrain.js`; `src/app.js:458-473`
- **Existing behavior (historical):** Receptionist mode relied on prompt wording rather than hard server-side tool rejection, injected owner memories regardless of mode, and allowed live outbound actions without explicit `confirmed: true`.
- **Problem:** Prompt injection or model hallucination in `agency_receptionist` mode could invoke privileged tools (`make_call`, `remember_fact`, etc.) or expose private owner facts.
- **Root cause:** Missing server-side tool allowlist and confirmation check inside `executeTool` / route handlers.
- **Severity:** Critical
- **Corrected design:** Restrict `agency_receptionist` strictly to `['list_calendar_events', 'create_calendar_event', 'add_lead']`, withhold private owner memories in `buildSystemInstruction` when in receptionist mode, and require `confirmed: true` for live Twilio `make_call` and public YouTube `publish`.
- **Reason for correction:** Treats model output as untrusted until validated by server-side authorization policy.
- **Regression risks:** Programmatic callers triggering public publish or live Twilio calls must explicitly supply `confirmed: true`.
- **Test procedure:** `npm test` -> `Security: agency_receptionist restricts tools & hides private memories; make_call requires confirmation when Twilio live` (passed).

---

### BUG-005 — Calendar Allowed Malformed `endTime` & Services Crashed on Corrupt JSON
- **File:** `src/services/calendarService.js`, `src/services/youtubeService.js`, `src/services/memoryService.js`
- **Exact line:** Calendar validation (`endTime < startTime` / invalid ISO date), `safeParseJson` wrappers
- **Existing behavior (historical):** Invalid `endTime` values or reversed time intervals were stored, and unguarded `JSON.parse` on persisted DB strings (`tool_calls_json`, etc.) or external payloads could throw uncaught exceptions.
- **Problem:** Malformed inputs returned 500 errors or broke message history deserialization.
- **Root cause:** Missing input interval checks and missing `try/catch` around `JSON.parse`.
- **Severity:** Medium
- **Corrected design:** Validate date timestamps and `endTime >= startTime` in `calendarService.js`; use defensive `safeParseJson` / `safeJsonParse` helpers returning safe fallbacks.
- **Reason for correction:** Keeps API validation predictable (4xx instead of 500) and prevents one corrupt DB JSON row from breaking `/api/brain/history`.
- **Regression risks:** Callers passing non-ISO dates or inverted end times now receive validation errors (desired behavior).
- **Test procedure:** `npm test` -> `Reliability: calendar rejects invalid endTime, youtube handles bad JSON, and AutoPilot recovers/queues/cancels cleanly` (passed).

---

### BUG-006 — Auto-Pilot Jobs Stuck Forever After Restart & Concurrent FFmpeg Contention
- **File:** `src/services/autoPilotService.js`
- **Exact line:** `src/services/autoPilotService.js:26-100` (startup recovery + `renderChain` queue + `cancelledJobs`)
- **Existing behavior (historical):** Interrupted jobs remained permanently in `queued`/`rendering` across restarts, schedule settings were lost on restart, and simultaneous runs raced FFmpeg/Edge CPU/disk usage.
- **Problem:** Stale jobs stayed spinning in UI after crashes and concurrent pipeline runs competed for system resources.
- **Root cause:** No startup DB reconciliation, no persisted `autopilot_schedule` key in `app_settings`, and no render queue serialization.
- **Severity:** High
- **Corrected code:** Startup query updates `status IN ('rendering', 'queued')` to `'failed'`; persists schedule in `app_settings`; serializes renders through `renderChain = Promise.resolve()`; adds `cancelJob(id)` and `logs_json`.
- **Reason for correction:** Guarantees deterministic recovery and stable single-concurrency rendering on consumer Windows hardware.
- **Regression risks:** Queued jobs wait sequentially behind active renders (intended).
- **Test procedure:** `npm test` -> `Reliability: calendar rejects invalid endTime, youtube handles bad JSON, and AutoPilot recovers/queues/cancels cleanly` (passed).

---

### BUG-007 — Speech Output Overlapped Previous Responses & Speech Voices Race
- **File:** `public/app.js`
- **Exact line:** `stopActiveSpeech()`, `speechTurnId`, `AbortController`, and `voiceschanged` caching in `public/app.js`
- **Existing behavior (historical):** Starting a new turn while previous TTS audio/browser synthesis was fetching or playing caused dual-voice overlap.
- **Problem:** Audio responses talked over each other when interrupted.
- **Root cause:** No turn-scoped abort/generation token cancelling in-flight `/api/voice/speak` requests or `speechSynthesis` utterances.
- **Severity:** Medium
- **Corrected design:** Increment `speechTurnId`, abort previous fetch via `AbortController`, pause/revoke `<audio>` element, call `speechSynthesis.cancel()`, and notify `companionEngine` lip-sync end cleanly.
- **Reason for correction:** Ensures only the active assistant turn speaks.
- **Regression risks:** Browser `speechSynthesis` quirks vary slightly across Chromium/Edge profiles.
- **Test procedure:** Manual browser verification of rapid consecutive voice/chat sends; automated backend `/api/voice/speak` tests pass.

---

### BUG-008 — Test Assertion Mismatch Against Default Memory Classification
- **File:** `tests/ultron.test.js`
- **Exact line:** `tests/ultron.test.js:1074` (`src/services/memoryService.js:1-11`)
- **Existing code:** Test asserted `first.memory_type === 'fact'`, while `VALID_MEMORY_TYPES` uses `'semantic'` as default type for `'personal'` category (`inferMemoryType`).
- **Problem:** Phase 3 test failed on first run (`'semantic' !== 'fact'`).
- **Root cause:** Test expectation used legacy word `'fact'` instead of schema vocabulary (`working`, `episodic`, `semantic`, `preference`, `task`).
- **Severity:** Low (Test Bug)
- **Corrected code:** Updated assertion in `tests/ultron.test.js:1074` to `assert.equal(first.memory_type, 'semantic')`.
- **Reason for correction:** Aligns test assertion with canonical `VALID_MEMORY_TYPES`.
- **Regression risks:** None.
- **Test procedure:** Re-ran `npm test` -> `24/24` passing.

---

## Section B: Potential Bugs Requiring Live Environment / UI Testing

1. **YouTube Upload Network Interruption on Large Files (`src/services/youtubeUploadService.js`)**
   - Uses `Readable.toWeb(fs.createReadStream(filePath))` with `duplex: 'half'`, verified in mocked tests via Buffer fallback. Requires live multi-hundred-MB upload testing against Google's upload endpoint to validate proxy/timeout stability (`timeoutMs`).
2. **Twilio Webhook behind Reverse Proxies (`src/app.js`, `src/configManager.js`)**
   - `verifyTwilioSignature` validates against `TWILIO_WEBHOOK_URL` if set or reconstructed protocol/host URL. If deployed behind ngrok/Cloudflare without setting `TWILIO_WEBHOOK_URL`, header mismatch could reject valid webhooks (`403 Forbidden`).
3. **Browser `.vrm` External Model Loading & AudioWorklet Compatibility (`public/js/*.js`)**
   - WebGL 3D procedural companion works standalone; optional `.vrm` loading and `AudioContext` autoplay policies require live interactive Chromium/Edge QA across user environments.

---

## Section C: Architectural Weaknesses & Technical Debt

1. **Unused/Dual FFmpeg Dependency (`package.json:13,19`)**: Both `@ffmpeg-installer/win32-x64` and `ffmpeg-static` remain declared. Leaving `package.json` stable preserved clean installs, but `ffmpeg-static` should be audited/removed if unused on target platforms.
2. **Prefix-Only Automatic Contradiction Detection (`src/services/memoryService.js:24-38`)**: Implicit superseding matches 5 structured regex prefixes (`my name is`, `i live in`, `my favorite ... is`, `user prefers`/`operator prefers`/`i prefer`, `my timezone is`). Phrasings outside these prefixes require Gemini calling `correct_memory` explicitly.
3. **In-Memory Rate Limiter Store (`src/app.js`, `src/utils/security.js`)**: Rate limits reset on server restart and are per-process only.
4. **Heuristic Conversation Summarization (`src/services/memoryService.js`)**: Older turns (>24 messages) are compacted deterministically into structured text summaries in `conversation_summaries` without spending extra Gemini quota; while fast and offline-safe, semantic density could be improved with optional background LLM summarization in Phase 5.
