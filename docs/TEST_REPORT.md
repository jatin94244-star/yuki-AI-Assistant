# YUKI — Verification & Test Report

**Latest Verified Full Test Run:** `npm test` (`node --test tests/*.test.js`)  
**Result:** **24 / 24 passed (`0` failed, `0` cancelled, `0` skipped)**  
**Total Duration:** `25525.4435ms` (~25.5s, including live headless Edge PNG layer rendering + FFmpeg MP4 muxing)

---

## 1. Automated Test Results Breakdown

| # | Test Case (`tests/ultron.test.js`) | Status | Duration |
|---:|---|---:|---:|
| 1 | `memoryService stores, deduplicates, recalls, and forgets facts` | Pass | 8.96ms |
| 2 | `stocksService parses Yahoo Finance chart response` | Pass | 6.07ms |
| 3 | `youtubeService extracts videos from ytInitialData fallback` | Pass | 2.00ms |
| 4 | `calendarService creates, lists, and deletes events` | Pass | 3.14ms |
| 5 | `callsService resolves contacts and logs simulated and Twilio calls` | Pass | 5.75ms |
| 6 | `geminiBrain executes tool calls and persists conversation` | Pass | 8.53ms |
| 7 | `geminiBrain retries on 503 UNAVAILABLE and falls back to alternate model` | Pass | 7.41ms |
| 8 | `Express HTTP API endpoints respond cleanly` | Pass | 270.26ms |
| 9 | `trendingService discovers trends and plans video script` | Pass | 36.04ms |
| 10 | `videoRendererService renders full-screen PNG layers, thumbnail, and multi-panel MP4 via ffmpeg` | Pass | 23611.03ms |
| 11 | `youtubeUploadService uploads video and thumbnail via OAuth resumable API` | Pass | 10.82ms |
| 12 | `elevenLabsService falls back from 402 library voice to account premade voice` | Pass | 1.15ms |
| 13 | `elevenLabsService falls back to built-in premade voice if /v1/voices returns 401` | Pass | 0.31ms |
| 14 | `Auto-Pilot serves rendered MP4 and PNG even when stored under a dotfile parent path` | Pass | 64.58ms |
| 15 | `trendingService discovers trending Manga via AniList GraphQL API` | Pass | 0.90ms |
| 16 | `trendingService handles YouTube HTTP 400 gracefully without crashing Auto-Pilot` | Pass | 0.31ms |
| 17 | `Multi-channel API seeds Faceless Manga channel, hides secret OAuth token, and renders Manga panel style` | Pass | 50.78ms |
| 18 | `Security: API_ACCESS_TOKEN auth, CSRF origin block, Twilio signature verification, and public publish confirmation` | Pass | 114.82ms |
| 19 | `Security: SSRF validator blocks loopback, metadata, private IPs, and non-http schemes` | Pass | 0.70ms |
| 20 | `Security: agency_receptionist restricts tools & hides private memories; make_call requires confirmation when Twilio live` | Pass | 3.10ms |
| 21 | `Reliability: calendar rejects invalid endTime, youtube handles bad JSON, and AutoPilot recovers/queues/cancels cleanly` | Pass | 118.45ms |
| 22 | `Phase 3 memorySystem uses FTS5 search, supersedes contradictions, corrects facts, and summarizes long history` | Pass | 4.72ms |
| 23 | `Phase 3 geminiBrain enforces memory boundaries, unified tool envelopes, correct_memory, and duplicate call guard` | Pass | 5.21ms |
| 24 | `Phase 4 stocksService caches repeated quotes within TTL` | Pass | 0.42ms |

---

## 2. What Was Mocked vs Real in This Suite

- **Real:** SQLite `node:sqlite` + FTS5 index & triggers, Express 5 HTTP router/middleware (bound on ephemeral loopback test ports), Edge headless PNG dual-layer renderer + Edge TTS fallback + FFmpeg MP4 muxing, HMAC-SHA1 Twilio signature computation, SSRF IP/URL validator.
- **Mocked:** Google Gemini SDK responses (`createGeminiClient`), Yahoo Finance / YouTube / AniList / Google OAuth / ElevenLabs / Twilio outbound HTTP requests (`fetchImpl`).

---

## 3. Verification Boundaries (What Still Requires Live / Browser QA)

1. Interactive browser WebGL Three.js companion (`public/js/*.js`), `.vrm` file drag/URL load, Web Speech API mic capture, and login modal UX should be checked manually or with Playwright in Phase 5.
2. Live paid API calls (Twilio live outbound voice, paid ElevenLabs voice synthesis, real OAuth Google Calendar sync & real YouTube upload) require real credentials in `.env`.
