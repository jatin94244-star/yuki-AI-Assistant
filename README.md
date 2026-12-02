# YUKI — 3D Anime AI Companion OS

A full-stack Voice & 3D AI Personal Assistant powered by **Three.js + `@pixiv/three-vrm`** (live animated silver-blue cat-ear 3D companion), **Google Gemini** (multi-step brain & tool calling), **ElevenLabs / Edge / Web Speech** (voice output with lip-sync), **Auto-Pilot YouTube Pipeline** (Edge headless dual-layer PNG HUD + FFmpeg MP4 renderer + resumable YouTube uploader), **YouTube Search**, **Google & SQLite Calendar**, **Twilio & Local Calls**, **Stocks** (Yahoo Finance + Alpha Vantage fallback), **Studio / Receptionist Mode**, and **Persistent FTS5 Memory** (`node:sqlite`).

> **Note:** Never commit `.env` or share secrets (`API_ACCESS_TOKEN`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `TWILIO_AUTH_TOKEN`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`). Use `.env.example` as your template.

---

## Core Modules

- **3D Companion (`public/js/companionEngine.js`, `animeAvatarRig.js`, `companionScene.js`, `voiceSync.js`, `companionConfig.js`)**: Expressive 3D anime companion with procedural idle breathing, blinking, cat-ear micro-twitches, 9 emotional states (`neutral`, `happy`, `thinking`, `excited`, `confused`, `sad`, `surprised`, `listening`, `speaking`), optional `.vrm` loader, and Web Audio / speech-cadence lip-sync.
- **Gemini Brain (`src/services/geminiBrain.js`)**: Multi-step tool-calling loop with query-relevant FTS5 memory injection, `<untrusted_user_memory>` / `<untrusted_conversation_summary>` data boundaries, unified `{ success, data, error }` tool envelopes, duplicate identical call suppression, 25s request timeouts, mode-based tool allowlists, and `correct_memory`.
- **Voice Input & Output (`public/app.js`, `src/services/elevenLabsService.js`)**: Push-to-talk Web Speech API, optional `"Yuki"` wake-word listener, direct audio recording to Gemini, ElevenLabs TTS with premade-voice fallbacks, and Web Speech cancellation (`stopActiveSpeech`) to prevent overlapping audio.
- **Auto-Pilot & Multi-Channel Video Pipeline (`src/services/autoPilotService.js`, `trendingService.js`, `videoRendererService.js`, `youtubeUploadService.js`)**: Discovers YouTube/AniList trends or plans custom stories, renders dual-layer HTML/PNG panels + FFmpeg zoompan MP4 (`1080x1920` Shorts or `1920x1080` Long), queues renders sequentially (`maxConcurrent = 1`), recovers crashed jobs on startup, supports job cancellation, and streams uploads to YouTube Data API v3.
- **Stocks (`src/services/stocksService.js`)**: Live stock quotes and history with 30s per-instance TTL cache (`cached: true` on hits) and Alpha Vantage fallback.
- **Calendar, Calls & Studio (`src/services/calendarService.js`, `callsService.js`, `studioService.js`)**: Local SQLite + optional Google Calendar sync, Twilio programmable voice + inbound webhook verification, lead CRM, title/thumbnail packaging linter, YouTube chapter validator, and dead-air analyzer.
- **Persistent FTS5 Memory (`src/db.js`, `src/services/memoryService.js`)**: Typed memories (`semantic`, `preference`, `task`, `episodic`, `working`), provenance (`source`), `confidence`, contradiction superseding (`superseded_by`), explicit corrections (`correctMemory`), FTS5 BM25 ranking (`memories_fts`), and automatic conversation summarization (`conversation_summaries`).

---

## Windows 11 PowerShell Setup

1. **Install dependencies** (Node.js 24+ recommended for built-in `node:sqlite` with `FTS5`):
   ```powershell
   npm install
   ```
2. **Create `.env` from `.env.example`**:
   ```powershell
   Copy-Item .env.example .env
   ```
   Edit `.env` and add your keys (or configure them later in **Settings / Keys** inside the HUD).
   - **Security recommendations**:
     - Set a strong random `API_ACCESS_TOKEN` in `.env` so API access requires login (`POST /api/auth/login` or `Authorization: Bearer <token>`). Without `API_ACCESS_TOKEN`, private endpoints accept local loopback (`127.0.0.1` / `::1`) connections only.
     - Set `TWILIO_WEBHOOK_URL` to your exact public HTTPS webhook URL when using Twilio inbound calls so `X-Twilio-Signature` HMAC verification matches the public URL.
3. **Start the server**:
   ```powershell
   npm start
   ```
   Or auto-reload in development:
   ```powershell
   npm run dev
   ```
4. **Open in browser**:
   Navigate to `http://localhost:3456`.

---

## Key HTTP API Routes (`src/app.js`)

| Group | Endpoints | Notes |
|---|---|---|
| Health & Auth | `GET /api/health`, `GET /api/auth/status`, `POST /api/auth/login` | `sameOriginGuard` CSRF check + `requireOwnerAuth` on `/api/*` |
| Config | `GET /api/config/status`, `POST /api/config` | Never exposes raw secret values to frontend |
| Brain & Memory | `POST /api/brain/chat`, `GET/DELETE /api/brain/history`, `GET/POST /api/memory`, `DELETE /api/memory/:id` | Supports audio clips + `modeOverride` |
| Voice | `POST /api/voice/speak`, `GET /api/voice/voices` | ElevenLabs TTS or browser fallback hint |
| Stocks & YouTube | `GET /api/stocks`, `GET /api/youtube/search` | SSRF-protected external fetches |
| Calendar & Calls | `GET/POST/DELETE /api/calendar/events`, `GET/POST /api/calls/contacts`, `GET/POST /api/calls/logs`, `POST /api/calls`, `POST /api/twilio/voice` | Live Twilio calls require `confirmed: true`; webhook verifies `X-Twilio-Signature` |
| Studio / Agency | `GET/POST /api/studio/persona`, `POST /api/studio/lint-package`, `POST /api/studio/chapters/validate`, `POST /api/studio/deadair`, `GET/POST/PATCH/DELETE /api/studio/leads` | Persona mode switches tool permissions |
| Auto-Pilot | `GET /api/autopilot/trending`, `GET/POST/DELETE /api/autopilot/channels`, `GET /api/autopilot/jobs`, `POST /api/autopilot/run`, `POST /api/autopilot/jobs/:id/publish`, `POST /api/autopilot/jobs/:id/cancel`, `DELETE /api/autopilot/jobs/:id`, `GET .../video.mp4`, `GET .../thumbnail.png`, `GET/POST /api/autopilot/schedule` | Public uploads require `{ privacyStatus: "public", confirmed: true }` |

---

## Testing & Engineering Docs

Run the automated test suite (`node --test tests/*.test.js`):
```powershell
npm test
```

Detailed engineering documentation is maintained in `docs/`:
- [Audit Report](docs/AUDIT_REPORT.md)
- [Bug Register](docs/BUG_REGISTER.md)
- [Security Report](docs/SECURITY_REPORT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Implementation Log](docs/IMPLEMENTATION_LOG.md)
- [Test Report](docs/TEST_REPORT.md)
- [Roadmap](docs/ROADMAP.md)
