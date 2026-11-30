# ULTRON — Voice AI Command HUD

A full-stack Voice AI Assistant powered by **Google Gemini** (brain & tool calling), **ElevenLabs** (voice synthesis), **YouTube**, **Calendar** (local SQLite + optional Google Calendar), **Calls** (Twilio + local contact dialer), **Stocks** (live Yahoo Finance + Alpha Vantage), and **Persistent Memory** (Node 24 SQLite).

## Features

- **Gemini Brain (`src/services/geminiBrain.js`)**: Multi-step tool-calling loop with Ultron persona, persistent memory injection, and native audio clip processing.
- **ElevenLabs Voice (`src/services/elevenLabsService.js`)**: Speaks responses via ElevenLabs TTS with automatic browser `speechSynthesis` fallback when no key is set.
- **Voice Input (`public/app.js`)**: Push-to-talk Web Speech API recognition, optional continuous `"Ultron"` wake-word mode, and direct microphone audio clip upload to Gemini.
- **Stocks (`src/services/stocksService.js`)**: Live stock quotes, day range, and SVG sparkline charts via Yahoo Finance (zero API key required).
- **YouTube (`src/services/youtubeService.js`)**: Video search and embedded HUD player (works via YouTube Data API v3 or zero-key search fallback).
- **Calendar (`src/services/calendarService.js`)**: Persistent SQLite schedule with optional Google Calendar OAuth sync.
- **Calls (`src/services/callsService.js`)**: Contact book, Twilio outbound voice calls, and local call log with `tel:` dialer links.
- **Persistent Memory (`src/services/memoryService.js`)**: Long-term facts and conversation history stored in `data/ultron.db`.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` (or configure keys directly inside the **Settings / Keys** drawer in the HUD):
   ```bash
   cp .env.example .env
   ```
3. Start the server:
   ```bash
   npm start
   ```
4. Open `http://localhost:3456` in your browser.

## Tests

```bash
npm test
```
