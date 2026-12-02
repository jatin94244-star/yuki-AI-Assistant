import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createDatabase } from '../src/db.js';
import { createMemoryService } from '../src/services/memoryService.js';
import { createStocksService } from '../src/services/stocksService.js';
import { createYoutubeService } from '../src/services/youtubeService.js';
import { createCalendarService } from '../src/services/calendarService.js';
import { createCallsService } from '../src/services/callsService.js';
import { createGeminiBrain } from '../src/services/geminiBrain.js';
import { createTrendingService } from '../src/services/trendingService.js';
import { createVideoRendererService } from '../src/services/videoRendererService.js';
import { createYoutubeUploadService } from '../src/services/youtubeUploadService.js';
import { createElevenLabsService } from '../src/services/elevenLabsService.js';
import { createAutoPilotService } from '../src/services/autoPilotService.js';
import { computeTwilioSignature, validateExternalUrl } from '../src/utils/security.js';
import { createApp } from '../src/app.js';

test('memoryService stores, deduplicates, recalls, and forgets facts', () => {
  const db = createDatabase(':memory:');
  const memory = createMemoryService(db);

  const first = memory.remember({ content: 'Operator prefers concise briefings', category: 'preference', importance: 4 });
  assert.equal(first.updated, false);

  const dup = memory.remember({ content: 'Operator prefers concise briefings', category: 'preference', importance: 5 });
  assert.equal(dup.updated, true);
  assert.equal(dup.importance, 5);

  memory.remember({ content: 'Primary stock watchlist includes NVDA and AAPL', category: 'finance', importance: 3 });

  const hits = memory.recall({ query: 'briefings' });
  assert.equal(hits.length, 1);
  assert.match(hits[0].content, /concise briefings/);

  const del = memory.forget(first.id);
  assert.equal(del.deleted, true);
  assert.equal(memory.listAll().length, 1);
  db.close();
});

test('stocksService parses Yahoo Finance chart response', async () => {
  const mockFetch = async () => ({
    ok: true,
    json: async () => ({
      chart: {
        result: [
          {
            meta: {
              symbol: 'NVDA',
              shortName: 'NVIDIA Corporation',
              currency: 'USD',
              exchangeName: 'NMS',
              regularMarketPrice: 142.5,
              chartPreviousClose: 140.0,
              regularMarketDayHigh: 144.0,
              regularMarketDayLow: 139.2,
              marketState: 'REGULAR',
            },
            timestamp: [1700000000, 1700086400],
            indicators: { quote: [{ close: [140.0, 142.5] }] },
          },
        ],
      },
    }),
  });

  const stocks = createStocksService({ fetchImpl: mockFetch });
  const quote = await stocks.getQuote('nvda');
  assert.equal(quote.symbol, 'NVDA');
  assert.equal(quote.price, 142.5);
  assert.equal(quote.change, 2.5);
  assert.equal(quote.history.length, 2);
});

test('youtubeService extracts videos from ytInitialData fallback', async () => {
  const fakeInitialData = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    {
                      videoRenderer: {
                        videoId: 'abc123xyz',
                        title: { runs: [{ text: 'Synthwave Coding Mix' }] },
                        ownerText: { runs: [{ text: 'Ultron Beats' }] },
                        lengthText: { simpleText: '42:10' },
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  };
  const mockFetch = async () => ({
    ok: true,
    text: async () => `<html><script>var ytInitialData = ${JSON.stringify(fakeInitialData)};</script></html>`,
  });

  const yt = createYoutubeService({ fetchImpl: mockFetch, getConfig: () => ({}) });
  const res = await yt.search('synthwave', 3);
  assert.equal(res.provider, 'youtube-web');
  assert.equal(res.videos.length, 1);
  assert.equal(res.videos[0].videoId, 'abc123xyz');
  assert.equal(res.videos[0].embedUrl, 'https://www.youtube.com/embed/abc123xyz?autoplay=1');
});

test('calendarService creates, lists, and deletes events', async () => {
  const db = createDatabase(':memory:');
  const cal = createCalendarService(db, { getConfig: () => ({}) });

  const created = await cal.createEvent({
    title: 'Design Review',
    startTime: '2026-12-01T10:00:00.000Z',
    location: 'Lab 1',
  });
  assert.equal(created.title, 'Design Review');

  const listed = await cal.listEvents();
  assert.equal(listed.events.length, 1);

  const removed = cal.deleteEvent(created.id);
  assert.equal(removed.deleted, true);
  db.close();
});

test('callsService resolves contacts and logs simulated and Twilio calls', async () => {
  const db = createDatabase(':memory:');
  const callsLocal = createCallsService(db, { getConfig: () => ({}) });

  callsLocal.saveContact({ name: 'Pepper', phone: '+15551112222' });
  const simCall = await callsLocal.placeCall({ recipient: 'Pepper', message: 'Check in' });
  assert.equal(simCall.provider, 'local-dialer');
  assert.equal(simCall.phone, '+15551112222');

  const callsTwilio = createCallsService(db, {
    getConfig: () => ({
      TWILIO_ACCOUNT_SID: 'AC123',
      TWILIO_AUTH_TOKEN: 'secret',
      TWILIO_PHONE_NUMBER: '+15559990000',
    }),
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ sid: 'CA999', status: 'queued' }),
    }),
  });
  const liveCall = await callsTwilio.placeCall({ recipient: 'Pepper', message: 'Status report' });
  assert.equal(liveCall.provider, 'twilio');
  assert.equal(liveCall.external_sid, 'CA999');
  db.close();
});

test('geminiBrain executes tool calls and persists conversation', async () => {
  const db = createDatabase(':memory:');
  const memoryService = createMemoryService(db);
  const stocksService = createStocksService({
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        chart: {
          result: [
            {
              meta: { symbol: 'AAPL', shortName: 'Apple Inc.', currency: 'USD', regularMarketPrice: 230.0, chartPreviousClose: 225.0 },
              timestamp: [1700000000],
              indicators: { quote: [{ close: [230.0] }] },
            },
          ],
        },
      }),
    }),
  });
  const youtubeService = createYoutubeService({ getConfig: () => ({}) });
  const calendarService = createCalendarService(db, { getConfig: () => ({}) });
  const callsService = createCallsService(db, { getConfig: () => ({}) });

  let step = 0;
  const fakeClient = () => ({
    models: {
      generateContent: async () => {
        step += 1;
        if (step === 1) {
          return {
            functionCalls: [{ name: 'get_stock_quote', args: { symbol: 'AAPL' } }],
            candidates: [{ content: { role: 'model', parts: [{ text: '' }] } }],
          };
        }
        return { text: 'Apple is trading at 230 dollars, up 5 dollars.' };
      },
    },
  });

  const brain = createGeminiBrain({
    memoryService,
    stocksService,
    youtubeService,
    calendarService,
    callsService,
    getConfig: () => ({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-2.5-flash' }),
    createClient: fakeClient,
  });

  const result = await brain.processTurn({ text: 'Check Apple stock' });
  assert.equal(result.configured, true);
  assert.match(result.reply, /230/);
  assert.equal(result.toolCalls[0].name, 'get_stock_quote');
  assert.equal(result.artifacts.stockQuotes[0].symbol, 'AAPL');
  db.close();
});

test('geminiBrain retries on 503 UNAVAILABLE and falls back to alternate model', async () => {
  const db = createDatabase(':memory:');
  const memoryService = createMemoryService(db);
  const stocksService = createStocksService({});
  const youtubeService = createYoutubeService({ getConfig: () => ({}) });
  const calendarService = createCalendarService(db, { getConfig: () => ({}) });
  const callsService = createCallsService(db, { getConfig: () => ({}) });

  const triedModels = [];
  const fakeClient = () => ({
    models: {
      generateContent: async ({ model }) => {
        triedModels.push(model);
        if (model === 'gemini-3.8-flash') {
          throw new Error(
            JSON.stringify({
              error: {
                code: 503,
                message: 'This model is currently experiencing high demand.',
                status: 'UNAVAILABLE',
              },
            }),
          );
        }
        return { text: 'Fallback neural core engaged.' };
      },
    },
  });

  const brain = createGeminiBrain({
    memoryService,
    stocksService,
    youtubeService,
    calendarService,
    callsService,
    getConfig: () => ({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-3.8-flash' }),
    createClient: fakeClient,
    delayFn: async () => {},
  });

  const result = await brain.processTurn({ text: 'Status report' });
  assert.equal(result.reply, 'Fallback neural core engaged.');
  assert.equal(result.modelUsed, 'gemini-3.5-flash-lite');
  assert.deepEqual(triedModels, ['gemini-3.8-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  db.close();
});

test('Express HTTP API endpoints respond cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ultron-test-'));
  const { app, db } = createApp({
    dbPath: ':memory:',
    envPath: path.join(tmpDir, '.env'),
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.name, 'YUKI');

    const memRes = await fetch(`${base}/api/memory`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Test memory item', category: 'general' }),
    }).then((r) => r.json());
    assert.equal(memRes.content, 'Test memory item');

    const calRes = await fetch(`${base}/api/calendar/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Standup', startTime: '2026-12-01T09:00:00Z' }),
    }).then((r) => r.json());
    assert.equal(calRes.title, 'Standup');

    const pkgLint = await fetch(`${base}/api/studio/lint-package`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'I Automated My Morning With AI', thumbnailText: '2 HOURS SAVED' }),
    }).then((r) => r.json());
    assert.equal(pkgLint.passed, true);
    assert.equal(pkgLint.score, 100);

    const chapCheck = await fetch(`${base}/api/studio/chapters/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chaptersText: '00:00 Intro\n00:45 Setup\n02:10 Demo' }),
    }).then((r) => r.json());
    assert.equal(chapCheck.valid, true);
    assert.equal(chapCheck.chapters.length, 3);

    const deadAir = await fetch(`${base}/api/studio/deadair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: '1\n00:00:00,000 --> 00:00:01,000\nHello\n\n2\n00:00:04,000 --> 00:00:05,000\num\n',
        minGapSec: 1.5,
      }),
    }).then((r) => r.json());
    assert.equal(deadAir.cuts.length, 2);

    const lead = await fetch(`${base}/api/studio/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Dr. Rao', business: 'Smile Dental', valueUsd: 750 }),
    }).then((r) => r.json());
    assert.equal(lead.name, 'Dr. Rao');

    const twiml = await fetch(`${base}/api/twilio/voice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'CallSid=CA123',
    }).then((r) => r.text());
    assert.match(twiml, /<Response><Gather/);

    const [indexHtml, threeMod, vrmMod, engineMod] = await Promise.all([
      fetch(`${base}/`).then((r) => r.text()),
      fetch(`${base}/vendor/three/build/three.module.js`),
      fetch(`${base}/vendor/three-vrm/lib/three-vrm.module.min.js`),
      fetch(`${base}/js/companionEngine.js`),
    ]);
    assert.match(indexHtml, /companionStage/);
    assert.equal(threeMod.status, 200);
    assert.equal(vrmMod.status, 200);
    assert.equal(engineMod.status, 200);
  } finally {
    server.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('trendingService discovers trends and plans video script', async () => {
  const yt = createYoutubeService({
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        items: [
          {
            id: 'trend123',
            snippet: { title: 'AI Agents Breakthrough', channelTitle: 'TechDaily', thumbnails: { high: { url: 'http://img' } } },
            statistics: { viewCount: '500000' },
          },
        ],
      }),
    }),
    getConfig: () => ({ YOUTUBE_API_KEY: 'yt-key' }),
  });

  const trending = createTrendingService({
    youtubeService: yt,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        items: [
          {
            id: 'trend123',
            snippet: { title: 'AI Agents Breakthrough', channelTitle: 'TechDaily', thumbnails: { high: { url: 'http://img' } } },
            statistics: { viewCount: '500000' },
          },
        ],
      }),
    }),
    getConfig: () => ({ YOUTUBE_API_KEY: 'yt-key' }),
  });

  const found = await trending.discoverTrending({ category: 'ai', regionCode: 'IN' });
  assert.equal(found.videos.length, 1);
  assert.equal(found.videos[0].videoId, 'trend123');

  const plan = await trending.planVideoFromTrends({ trendingVideos: found.videos, category: 'ai', format: 'shorts', language: 'hi' });
  assert.ok(plan.title.length > 0);
  assert.ok(plan.scenes.length >= 4);
  assert.match(plan.scenes[0].narration, /[\u0900-\u097F]/);
});

test('videoRendererService renders full-screen PNG layers, thumbnail, and multi-panel MP4 via ffmpeg', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ultron-render-'));
  try {
    const renderer = createVideoRendererService({});
    const scenes = [
      { headline: 'रुकिए! यह देखिए', caption: 'दुनिया का सबसे अनोखा मोड़', narration: 'Everything changed in chapter one right away.' },
      { headline: 'असली सच', caption: 'दूसरा पैनल अब पूरी स्क्रीन पर', narration: 'The second panel switches cleanly at the midpoint.' },
    ];
    const { slidePaths, bgPaths, hudPaths, thumbnailPath } = await renderer.renderVisualAssets({
      title: 'Overgeared का नया धमाका! #shorts',
      thumbnailText: 'बड़ा खुलासा!',
      category: 'manga',
      visualStyle: 'manga',
      scenes,
      format: 'shorts',
      outDir: tmpDir,
    });
    assert.equal(slidePaths.length, 2);
    assert.equal(bgPaths.length, 2);
    assert.equal(hudPaths.length, 2);
    assert.ok(fs.existsSync(thumbnailPath));
    assert.ok(fs.statSync(slidePaths[0]).size > 1000);
    assert.ok(fs.statSync(hudPaths[1]).size > 1000);

    // Create a minimal valid 4-second silent WAV file to test multi-panel transitions
    const wavPath = path.join(tmpDir, 'silence.wav');
    const sampleRate = 8000;
    const totalSec = 4;
    const numSamples = sampleRate * totalSec;
    const wavBuf = Buffer.alloc(44 + numSamples * 2);
    wavBuf.write('RIFF', 0);
    wavBuf.writeUInt32LE(36 + numSamples * 2, 4);
    wavBuf.write('WAVEfmt ', 8);
    wavBuf.writeUInt32LE(16, 16);
    wavBuf.writeUInt16LE(1, 20);
    wavBuf.writeUInt16LE(1, 22);
    wavBuf.writeUInt32LE(sampleRate, 24);
    wavBuf.writeUInt32LE(sampleRate * 2, 28);
    wavBuf.writeUInt16LE(2, 32);
    wavBuf.writeUInt16LE(16, 34);
    wavBuf.write('data', 36);
    wavBuf.writeUInt32LE(numSamples * 2, 40);
    fs.writeFileSync(wavPath, wavBuf);

    const mp4Path = path.join(tmpDir, 'out.mp4');
    const res = await renderer.renderMp4({
      slidePaths,
      bgPaths,
      hudPaths,
      scenes,
      audioPath: wavPath,
      outputMp4Path: mp4Path,
    });
    assert.ok(fs.existsSync(res.outputMp4Path));
    assert.ok(fs.statSync(res.outputMp4Path).size > 2000);
    assert.equal(res.durationSec, 4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('youtubeUploadService uploads video and thumbnail via OAuth resumable API', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ultron-upload-'));
  try {
    const mp4 = path.join(tmpDir, 'test.mp4');
    const png = path.join(tmpDir, 'thumb.png');
    fs.writeFileSync(mp4, Buffer.from('fake-mp4-bytes'));
    fs.writeFileSync(png, Buffer.from('fake-png-bytes'));

    const mockFetch = async (url) => {
      if (url.includes('oauth2.googleapis.com/token')) {
        return { ok: true, json: async () => ({ access_token: 'tok-123' }) };
      }
      if (url.includes('uploadType=resumable')) {
        return { ok: true, headers: new Map([['location', 'https://upload.example.com/session1']]) };
      }
      if (url.includes('upload.example.com/session1')) {
        return { ok: true, json: async () => ({ id: 'yt-vid-999', status: { privacyStatus: 'public' } }) };
      }
      if (url.includes('thumbnails/set')) {
        return { ok: true, json: async () => ({ items: [] }) };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const uploader = createYoutubeUploadService({
      fetchImpl: mockFetch,
      getConfig: () => ({
        GOOGLE_CLIENT_ID: 'cid',
        GOOGLE_CLIENT_SECRET: 'csec',
        GOOGLE_REFRESH_TOKEN: 'rtok',
      }),
    });

    const result = await uploader.uploadVideo({
      filePath: mp4,
      thumbnailPath: png,
      title: 'Test Upload',
      privacyStatus: 'public',
    });
    assert.equal(result.videoId, 'yt-vid-999');
    assert.equal(result.privacyStatus, 'public');
    assert.equal(result.thumbnailUploaded, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('elevenLabsService falls back from 402 library voice to account premade voice', async () => {
  const calls = [];
  const el = createElevenLabsService({
    getConfig: () => ({ ELEVENLABS_API_KEY: 'sk-test', ELEVENLABS_VOICE_ID: 'lib-voice-1' }),
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('lib-voice-1')) {
        return { ok: false, status: 402, text: async () => '{"detail":{"code":"paid_plan_required"}}' };
      }
      if (url.endsWith('/v1/voices')) {
        return {
          ok: true,
          json: async () => ({
            voices: [
              { voice_id: 'lib-voice-1', name: 'Paid Voice', category: 'library' },
              { voice_id: 'free-george', name: 'George', category: 'premade' },
            ],
          }),
        };
      }
      if (url.includes('free-george')) {
        return {
          ok: true,
          headers: { get: () => 'audio/mpeg' },
          arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer,
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const out = await el.synthesizeSpeech({ text: 'Ultron online.' });
  assert.equal(out.voiceId, 'free-george');
  assert.equal(out.audioBuffer.length, 3);
  assert.equal(calls.length, 3);
});

test('elevenLabsService falls back to built-in premade voice if /v1/voices returns 401', async () => {
  const el = createElevenLabsService({
    getConfig: () => ({ ELEVENLABS_API_KEY: 'sk-tts-only', ELEVENLABS_VOICE_ID: 'lib-voice-1' }),
    fetchImpl: async (url) => {
      if (url.includes('lib-voice-1')) {
        return { ok: false, status: 402, text: async () => '{"detail":{"code":"paid_plan_required"}}' };
      }
      if (url.endsWith('/v1/voices')) {
        return { ok: false, status: 401, text: async () => 'missing voices_read scope' };
      }
      if (url.includes('JBFqnCBsd6RMkjVDRZzb')) {
        return {
          ok: true,
          headers: { get: () => 'audio/mpeg' },
          arrayBuffer: async () => Uint8Array.from([9, 8, 7]).buffer,
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const out = await el.synthesizeSpeech({ text: 'Ultron online.' });
  assert.equal(out.voiceId, 'JBFqnCBsd6RMkjVDRZzb');
  assert.equal(out.audioBuffer.length, 3);
});

test('Auto-Pilot serves rendered MP4 and PNG even when stored under a dotfile parent path', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ultron-dot-'));
  const dotVideosRoot = path.join(tmpRoot, '.gemini', 'videos');
  fs.mkdirSync(dotVideosRoot, { recursive: true });

  const { app, db } = createApp({
    dbPath: ':memory:',
    envPath: path.join(tmpRoot, '.env'),
    videosRoot: dotVideosRoot,
    fetchImpl: async () => ({
      ok: true,
      text: async () =>
        `<html><script>var ytInitialData = {"contents":{"twoColumnSearchResultsRenderer":{"primaryContents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":[{"videoRenderer":{"videoId":"vid1","title":{"runs":[{"text":"Test Trend"}]}}}]}}]}}}}};</script></html>`,
    }),
    videoRendererOverride: {
      synthesizeVoice: async ({ outDir }) => {
        fs.mkdirSync(outDir, { recursive: true });
        const audioPath = path.join(outDir, 'voice.wav');
        fs.writeFileSync(audioPath, 'wav');
        return { audioPath, voiceProvider: 'mock-tts' };
      },
      renderVisualAssets: ({ outDir }) => {
        const slidePath = path.join(outDir, 'slide-0.png');
        const thumbnailPath = path.join(outDir, 'thumbnail.png');
        fs.writeFileSync(slidePath, 'png');
        fs.writeFileSync(thumbnailPath, 'thumb-png');
        return { slidePaths: [slidePath], thumbnailPath };
      },
      renderMp4: async ({ outputMp4Path }) => {
        fs.writeFileSync(outputMp4Path, 'mp4-bytes');
        return { outputMp4Path, durationSec: 2 };
      },
    },
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;
    const created = await fetch(`${base}/api/autopilot/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'ai', format: 'shorts' }),
    }).then((r) => r.json());

    const vidRes = await fetch(`${base}${created.job.videoStreamUrl}`);
    const thumbRes = await fetch(`${base}${created.job.thumbnailUrl}`);
    assert.equal(vidRes.status, 200);
    assert.equal(thumbRes.status, 200);
    assert.equal(await vidRes.text(), 'mp4-bytes');
    assert.equal(await thumbRes.text(), 'thumb-png');
  } finally {
    server.close();
    db.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('trendingService discovers trending Manga via AniList GraphQL API', async () => {
  const yt = createYoutubeService({ getConfig: () => ({}) });
  const trending = createTrendingService({
    youtubeService: yt,
    fetchImpl: async (url) => {
      assert.match(url, /graphql\.anilist\.co/);
      return {
        ok: true,
        json: async () => ({
          data: {
            Page: {
              media: [
                {
                  id: 105398,
                  title: { english: 'Solo Leveling', romaji: 'Na Honjaman Level Up' },
                  popularity: 420000,
                  genres: ['Action', 'Adventure', 'Fantasy'],
                  description: 'Weakest hunter awakens the System.',
                  coverImage: { extraLarge: 'https://img.example/solo.jpg' },
                  bannerImage: 'https://img.example/solo-banner.jpg',
                  characters: { nodes: [{ image: { large: 'https://img.example/jinwoo.jpg' } }] },
                  siteUrl: 'https://anilist.co/manga/105398',
                },
              ],
            },
          },
        }),
      };
    },
    getConfig: () => ({}),
  });

  const res = await trending.discoverTrending({ category: 'manga' });
  assert.equal(res.provider, 'anilist-trending-api');
  assert.equal(res.videos[0].title, 'Solo Leveling');
  assert.equal(res.videos[0].bannerImage, 'https://img.example/solo-banner.jpg');
  assert.ok(res.videos[0].gallery.includes('https://img.example/jinwoo.jpg'));
});

test('trendingService handles YouTube HTTP 400 gracefully without crashing Auto-Pilot', async () => {
  const yt = createYoutubeService({
    fetchImpl: async () => ({ ok: false, status: 400 }),
    getConfig: () => ({}),
  });
  const trending = createTrendingService({
    youtubeService: yt,
    fetchImpl: async () => ({ ok: false, status: 400 }),
    getConfig: () => ({}),
  });

  const found = await trending.discoverTrending({ category: 'ai', customTopic: 'AI Agents 2026' });
  assert.equal(found.provider, 'topic-seed-fallback');
  assert.equal(found.videos[0].title, 'AI Agents 2026');
});

test('Multi-channel API seeds Faceless Manga channel, hides secret OAuth token, and renders Manga panel style', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ultron-manga-'));
  const { app, db } = createApp({
    dbPath: ':memory:',
    envPath: path.join(tmpRoot, '.env'),
    videosRoot: tmpRoot,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        data: {
          Page: {
            media: [
              {
                id: 1,
                title: { english: 'Kagurabachi' },
                popularity: 180000,
                genres: ['Action'],
                description: 'Enchanted blades clash.',
                coverImage: { extraLarge: '' },
                bannerImage: '',
                siteUrl: 'https://anilist.co/manga/1',
              },
            ],
          },
        },
      }),
    }),
    videoRendererOverride: {
      synthesizeVoice: async ({ outDir }) => {
        fs.mkdirSync(outDir, { recursive: true });
        const audioPath = path.join(outDir, 'voice.wav');
        fs.writeFileSync(audioPath, 'wav');
        return { audioPath, voiceProvider: 'mock-hi' };
      },
      renderVisualAssets: async ({ visualStyle, outDir }) => {
        const slidePath = path.join(outDir, 'slide-0.png');
        const thumbnailPath = path.join(outDir, 'thumbnail.png');
        fs.writeFileSync(slidePath, `style:${visualStyle}`);
        fs.writeFileSync(thumbnailPath, 'thumb');
        return { slidePaths: [slidePath], thumbnailPath };
      },
      renderMp4: async ({ outputMp4Path }) => {
        fs.writeFileSync(outputMp4Path, 'mp4');
        return { outputMp4Path, durationSec: 2 };
      },
    },
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    const list1 = await fetch(`${base}/api/autopilot/channels`).then((r) => r.json());
    assert.equal(list1.channels.length, 2);
    assert.equal(list1.channels[1].category, 'manga');
    assert.equal(list1.channels[1].visual_style, 'manga');

    const createdChan = await fetch(`${base}/api/autopilot/channels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Dark Anime Lore',
        category: 'anime',
        visualStyle: 'manga',
        language: 'hi',
        youtubeRefreshToken: 'super-secret-refresh-token',
      }),
    }).then((r) => r.json());
    assert.equal(createdChan.channel.hasCustomOAuth, true);
    assert.equal(createdChan.channel.youtube_refresh_token, undefined);

    const runRes = await fetch(`${base}/api/autopilot/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId: list1.channels[1].id }),
    }).then((r) => r.json());
    assert.equal(runRes.job.category, 'manga');
    assert.equal(runRes.job.visual_style, 'manga');

    const storyRun = await fetch(`${base}/api/autopilot/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channelId: list1.channels[1].id,
        customTopic: 'Shadow Monarch',
        customStory: 'पैनल एक की असली कहानी।\n\nपैनल दो में बड़ा ट्विस्ट आया।\n\nपैनल तीन में हीरो जीत गया।',
        exactStory: true,
        customImages: ['data:image/png;base64,iVBORw0KGgo=', 'data:image/png;base64,AAAA'],
      }),
    }).then((r) => r.json());
    assert.equal(storyRun.job.script.scenes.length, 3);
    assert.equal(storyRun.job.script.scenes[0].narration, 'पैनल एक की असली कहानी।');
    assert.equal(storyRun.job.script.scenes[2].narration, 'पैनल तीन में हीरो जीत गया।');
    assert.equal(storyRun.job.script.backgroundUrls[0], 'data:image/png;base64,iVBORw0KGgo=');
  } finally {
    server.close();
    db.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Security: API_ACCESS_TOKEN auth, CSRF origin block, Twilio signature verification, and public publish confirmation', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuki-sec-'));
  const secretToken = 'owner-test-token-12345';
  const twilioAuthToken = 'twilio-hmac-secret-999';
  const { app, db } = createApp({
    dbPath: ':memory:',
    envPath: path.join(tmpRoot, '.env'),
    videosRoot: tmpRoot,
    getConfig: () => ({
      API_ACCESS_TOKEN: secretToken,
      TWILIO_AUTH_TOKEN: twilioAuthToken,
    }),
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    // Unauthenticated API access returns 401 when API_ACCESS_TOKEN is enabled
    const unauth = await fetch(`${base}/api/memory`);
    assert.equal(unauth.status, 401);

    // Bearer token unlocks API access
    const authRes = await fetch(`${base}/api/memory`, {
      headers: { Authorization: `Bearer ${secretToken}` },
    });
    assert.equal(authRes.status, 200);

    // Cookie login unlocks browser session
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: secretToken }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie')?.split(';')[0] || '';
    assert.match(cookie, /yuki_session=/);
    const withCookie = await fetch(`${base}/api/memory`, { headers: { Cookie: cookie } });
    assert.equal(withCookie.status, 200);

    // Cross-origin CSRF mutating request rejected with 403
    const csrfRes = await fetch(`${base}/api/memory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secretToken}`,
        Origin: 'https://evil-attacker.example',
      },
      body: JSON.stringify({ content: 'CSRF test' }),
    });
    assert.equal(csrfRes.status, 403);

    // Invalid ID rejected cleanly with 400
    const badIdRes = await fetch(`${base}/api/memory/not-a-number`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${secretToken}` },
    });
    assert.equal(badIdRes.status, 400);

    // Public YouTube publish blocked without explicit confirmation
    const pubBlocked = await fetch(`${base}/api/autopilot/jobs/1/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secretToken}` },
      body: JSON.stringify({ privacyStatus: 'public' }),
    });
    assert.equal(pubBlocked.status, 400);

    // Twilio webhook rejects forged signature with 403 and accepts valid HMAC-SHA1 signature
    const twilioBad = await fetch(`${base}/api/twilio/voice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-twilio-signature': 'bad-sig' },
      body: 'CallSid=CA555',
    });
    assert.equal(twilioBad.status, 403);

    const params = { CallSid: 'CA555' };
    const sig = computeTwilioSignature(twilioAuthToken, `http://127.0.0.1:${port}/api/twilio/voice`, params);
    const twilioGood = await fetch(`${base}/api/twilio/voice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-twilio-signature': sig },
      body: 'CallSid=CA555',
    });
    assert.equal(twilioGood.status, 200);
    assert.match(await twilioGood.text(), /Polly\.Joanna/);
  } finally {
    server.close();
    db.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Security: SSRF validator blocks loopback, metadata, private IPs, and non-http schemes', async () => {
  for (const badUrl of [
    'http://127.0.0.1:3456/api/config',
    'http://localhost:8080/secret',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.1.10/admin',
    'http://10.0.0.1/internal',
    'file:///C:/Windows/win.ini',
  ]) {
    await assert.rejects(() => validateExternalUrl(badUrl));
  }
  const okUrl = await validateExternalUrl('https://graphql.anilist.co');
  assert.equal(okUrl, 'https://graphql.anilist.co/');
});

test('Security: agency_receptionist restricts tools & hides private memories; make_call requires confirmation when Twilio live', async () => {
  const db = createDatabase(':memory:');
  const memoryService = createMemoryService(db);
  memoryService.remember({ content: 'Private bank PIN is 9999', category: 'personal', importance: 5 });

  let twilioDialAttempted = false;
  const callsService = createCallsService(db, {
    getConfig: () => ({
      TWILIO_ACCOUNT_SID: 'AC123',
      TWILIO_AUTH_TOKEN: 'sec',
      TWILIO_PHONE_NUMBER: '+15550001',
    }),
    fetchImpl: async () => {
      twilioDialAttempted = true;
      return { ok: true, json: async () => ({ sid: 'CA1', status: 'queued' }) };
    },
  });
  callsService.saveContact({ name: 'Pepper', phone: '+15551112222' });

  let seenSystemPrompt = '';
  let seenToolNames = [];
  let turnPhase = 0;
  const brain = createGeminiBrain({
    memoryService,
    stocksService: createStocksService({}),
    youtubeService: createYoutubeService({ getConfig: () => ({}) }),
    calendarService: createCalendarService(db, { getConfig: () => ({}) }),
    callsService,
    getConfig: () => ({ GEMINI_API_KEY: 'test-key' }),
    createClient: () => ({
      models: {
        generateContent: async ({ config }) => {
          seenSystemPrompt = config.systemInstruction;
          seenToolNames = config.tools[0].functionDeclarations.map((d) => d.name);
          turnPhase += 1;
          if (turnPhase === 1) {
            return { functionCalls: [{ name: 'make_call', args: { recipient: 'Pepper' } }] };
          }
          if (turnPhase === 3) {
            return { functionCalls: [{ name: 'make_call', args: { recipient: 'Pepper' } }] };
          }
          return { text: 'Handled safely.' };
        },
      },
    }),
  });

  // 1. Receptionist mode blocks make_call & redacts personal memories
  const recRes = await brain.processTurn({ text: 'Call Pepper now', modeOverride: 'agency_receptionist' });
  assert.equal(recRes.toolCalls[0].status, 'forbidden');
  assert.equal(twilioDialAttempted, false);
  assert.doesNotMatch(seenSystemPrompt, /9999/);
  assert.deepEqual(seenToolNames, ['list_calendar_events', 'create_calendar_event', 'add_lead']);

  // 2. Owner personal mode requires confirmed=true before placing live Twilio call
  const ownRes = await brain.processTurn({ text: 'Call Pepper', modeOverride: 'personal' });
  assert.equal(ownRes.toolCalls[0].name, 'make_call');
  assert.equal(twilioDialAttempted, false);
  db.close();
});

test('Reliability: calendar rejects invalid endTime, youtube handles bad JSON, and AutoPilot recovers/queues/cancels cleanly', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuki-rel-'));
  const db = createDatabase(':memory:');
  try {
    // 1. Calendar invalid endTime & inverted range checks
    const cal = createCalendarService(db, { getConfig: () => ({}) });
    await assert.rejects(
      () => cal.createEvent({ title: 'Bad End', startTime: '2026-12-01T10:00:00Z', endTime: 'not-a-date' }),
      /Invalid endTime/,
    );
    await assert.rejects(
      () => cal.createEvent({ title: 'Backwards', startTime: '2026-12-01T10:00:00Z', endTime: '2026-12-01T09:00:00Z' }),
      /earlier than startTime/,
    );

    // 2. YouTube search tolerates malformed ytInitialData JSON safely
    const ytBad = createYoutubeService({
      fetchImpl: async () => ({
        ok: true,
        text: async () => '<html><script>var ytInitialData = {broken_json: ;</script></html>',
      }),
      getConfig: () => ({}),
    });
    const ytRes = await ytBad.search('test query', 2);
    assert.deepEqual(ytRes.videos, []);

    // 3. AutoPilot startup recovery & persistent schedule across service restarts
    db.prepare(`
      INSERT INTO autopilot_jobs (category, region_code, format, title, status, created_at)
      VALUES ('ai', 'IN', 'shorts', 'Stuck Job', 'rendering', ?)
    `).run(new Date().toISOString());

    let activeRenders = 0;
    let maxConcurrent = 0;
    const ytSvc = createYoutubeService({ getConfig: () => ({}) });
    const trendingSvc = createTrendingService({
      youtubeService: ytSvc,
      fetchImpl: async () => ({ ok: false, status: 400 }),
      getConfig: () => ({}),
    });

    const ap1 = createAutoPilotService(db, {
      trendingService: trendingSvc,
      youtubeUploadService: createYoutubeUploadService({ getConfig: () => ({}) }),
      videosRoot: tmpRoot,
      videoRendererService: {
        synthesizeVoice: async ({ outDir }) => {
          activeRenders += 1;
          maxConcurrent = Math.max(maxConcurrent, activeRenders);
          await new Promise((r) => setTimeout(r, 40));
          fs.mkdirSync(outDir, { recursive: true });
          const audioPath = path.join(outDir, 'voice.wav');
          fs.writeFileSync(audioPath, 'wav');
          return { audioPath, voiceProvider: 'mock' };
        },
        renderVisualAssets: async ({ outDir }) => {
          const slidePath = path.join(outDir, 'slide-0.png');
          const thumbnailPath = path.join(outDir, 'thumbnail.png');
          fs.writeFileSync(slidePath, 'png');
          fs.writeFileSync(thumbnailPath, 'thumb');
          return { slidePaths: [slidePath], thumbnailPath };
        },
        renderMp4: async ({ outputMp4Path }) => {
          fs.writeFileSync(outputMp4Path, 'mp4');
          activeRenders -= 1;
          return { outputMp4Path, durationSec: 2 };
        },
      },
    });

    const recovered = ap1.listJobs(10).find((j) => j.title === 'Stuck Job');
    assert.equal(recovered.status, 'failed');
    assert.match(recovered.error_message, /Interrupted by server restart/);

    // Persistent schedule saved & restored cleanly
    ap1.configureSchedule({ enabled: true, intervalHours: 6, category: 'manga' });
    ap1.stopScheduler();

    const ap2 = createAutoPilotService(db, {
      trendingService: trendingSvc,
      youtubeUploadService: createYoutubeUploadService({ getConfig: () => ({}) }),
      videosRoot: tmpRoot,
      videoRendererService: { synthesizeVoice: async () => {}, renderVisualAssets: async () => {}, renderMp4: async () => {} },
    });
    assert.equal(ap2.getScheduleStatus().enabled, true);
    assert.equal(ap2.getScheduleStatus().intervalHours, 6);
    assert.equal(ap2.getScheduleStatus().category, 'manga');
    ap2.stopScheduler();

    // Concurrent runs execute sequentially (maxConcurrent === 1) and record logs
    const [r1, r2] = await Promise.all([
      ap1.runPipeline({ customStory: 'First queued story.\n\nSecond panel.' }),
      ap1.runPipeline({ customStory: 'Second queued story.\n\nSecond panel.' }),
    ]);
    assert.equal(maxConcurrent, 1);
    assert.equal(r1.job.status, 'rendered');
    assert.equal(r2.job.status, 'rendered');
    assert.ok(r1.job.logs.length >= 4);
  } finally {
    db.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Phase 3 memorySystem uses FTS5 search, supersedes contradictions, corrects facts, and summarizes long history', () => {
  const db = createDatabase(':memory:');
  try {
    const memory = createMemoryService(db);

    const first = memory.remember({ content: 'My timezone is Asia/Kolkata', category: 'personal', importance: 4 });
    assert.equal(first.memory_type, 'semantic');
    assert.equal(first.source, 'user');

    // Contradictory prefix update supersedes old record
    const second = memory.remember({ content: 'My timezone is America/Los_Angeles', category: 'personal', importance: 5 });
    assert.equal(second.supersededCount, 1);

    const ftsHits = memory.recall({ query: 'timezone' });
    assert.equal(ftsHits.length, 1);
    assert.match(ftsHits[0].content, /America\/Los_Angeles/);

    // Explicit correction replaces target memory with source='correction'
    const corrected = memory.correctMemory({
      id: second.id,
      newContent: 'My timezone is Europe/London',
      importance: 5,
    });
    assert.equal(corrected.replacedId, second.id);
    assert.equal(corrected.source, 'correction');

    const active = memory.listAll();
    assert.equal(active.length, 1);
    assert.equal(active[0].content, 'My timezone is Europe/London');

    // Long conversation (>24 messages) triggers automatic summarization
    for (let i = 1; i <= 26; i++) {
      memory.addMessage({
        sessionId: 'long_session',
        role: i % 2 === 1 ? 'user' : 'assistant',
        content: `Turn message number ${i} about anime channel growth`,
      });
    }
    const summary = memory.getConversationSummary('long_session');
    assert.ok(summary.length > 20);
    assert.match(summary, /Turn message number 1/);
  } finally {
    db.close();
  }
});

test('Phase 3 geminiBrain enforces memory boundaries, unified tool envelopes, correct_memory, and duplicate call guard', async () => {
  const db = createDatabase(':memory:');
  try {
    const memory = createMemoryService(db);
    const seedMem = memory.remember({ content: 'Operator prefers dark purple cyberpunk UI', category: 'preference', importance: 5 });
    for (let i = 1; i <= 26; i++) {
      memory.addMessage({ sessionId: 'default', role: i % 2 ? 'user' : 'assistant', content: `History line ${i}` });
    }

    let stockCalls = 0;
    const mockStocks = {
      getQuote: async (symbol) => {
        stockCalls += 1;
        return { symbol, price: 210.5, changePercent: 1.2 };
      },
    };

    const requests = [];
    let turnStep = 0;
    const brain = createGeminiBrain({
      memoryService: memory,
      stocksService: mockStocks,
      youtubeService: {},
      calendarService: {},
      callsService: {},
      getConfig: () => ({ GEMINI_API_KEY: 'test-key' }),
      delayFn: async () => {},
      createClient: () => ({
        models: {
          generateContent: async (req) => {
            requests.push(req);
            turnStep += 1;
            if (turnStep === 1) {
              return {
                functionCalls: [
                  { name: 'get_stock_quote', args: { symbol: 'NVDA' } },
                  { name: 'get_stock_quote', args: { symbol: 'NVDA' } }, // duplicate identical call
                  { name: 'correct_memory', args: { id: seedMem.id, newContent: 'Operator prefers silver-blue anime UI' } },
                ],
                candidates: [{ content: { role: 'model', parts: [] } }],
              };
            }
            return { text: 'Updated UI preference and checked NVDA quote.' };
          },
        },
      }),
    });

    const result = await brain.processTurn({ text: 'Check NVDA and update UI preference to silver-blue anime' });
    assert.match(requests[0].config.systemInstruction, /<untrusted_user_memory>/);
    assert.match(requests[0].config.systemInstruction, /<untrusted_conversation_summary>/);

    // Duplicate tool call was deduplicated instead of hitting mockStocks twice
    assert.equal(stockCalls, 1);
    assert.equal(result.toolCalls.length, 3);
    assert.equal(result.toolCalls[0].deduplicated, false);
    assert.equal(result.toolCalls[1].deduplicated, true);
    assert.equal(result.toolCalls[2].name, 'correct_memory');
    assert.equal(result.toolCalls[2].status, 'ok');

    // Verify unified { success, data, error } envelope sent back to Gemini
    const secondReqLastContent = requests[1].contents.at(-1);
    const firstEnvelope = secondReqLastContent.parts[0].functionResponse.response;
    assert.equal(firstEnvelope.success, true);
    assert.equal(firstEnvelope.data.symbol, 'NVDA');
    assert.equal(firstEnvelope.error, null);

    // Verify memory was actually updated via correct_memory tool
    const updated = memory.listAll();
    assert.equal(updated.length, 1);
    assert.match(updated[0].content, /silver-blue anime UI/);
  } finally {
    db.close();
  }
});

test('Phase 4 stocksService caches repeated quotes within TTL', async () => {
  let fetchCount = 0;
  const stocks = createStocksService({
    cacheTtlMs: 30_000,
    fetchImpl: async () => {
      fetchCount += 1;
      return {
        ok: true,
        json: async () => ({
          chart: {
            result: [{
              meta: { regularMarketPrice: 185.25, chartPreviousClose: 180.0, currency: 'USD', exchangeName: 'NMS', shortName: 'Apple Inc.' },
              timestamp: [1700000000],
              indicators: { quote: [{ close: [185.25] }] },
            }],
          },
        }),
      };
    },
  });

  const first = await stocks.getQuote('AAPL');
  const second = await stocks.getQuote('AAPL');
  assert.equal(fetchCount, 1);
  assert.equal(first.price, 185.25);
  assert.equal(first.cached, undefined);
  assert.equal(second.price, 185.25);
  assert.equal(second.cached, true);
});

test('Timeout hardening: geminiBrain aborts hung model and falls back to next model; trendingService recovers from AI timeout', async () => {
  const db = createDatabase(':memory:');
  try {
    const memory = createMemoryService(db);
    let abortedFirstCall = false;
    const calledModels = [];

    const brain = createGeminiBrain({
      memoryService: memory,
      stocksService: {},
      youtubeService: {},
      calendarService: {},
      callsService: {},
      getConfig: () => ({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-3.8-flash' }),
      requestTimeoutMs: 40,
      delayFn: async () => {},
      createClient: () => ({
        models: {
          generateContent: (req) => {
            calledModels.push(req.model);
            if (req.model === 'gemini-3.8-flash') {
              return new Promise((_resolve, reject) => {
                req.config?.abortSignal?.addEventListener('abort', () => {
                  abortedFirstCall = true;
                  const e = new Error('aborted');
                  e.name = 'AbortError';
                  reject(e);
                });
              });
            }
            return Promise.resolve({ text: 'Recovered via fallback model after timeout.' });
          },
        },
      }),
    });

    const out = await brain.processTurn({ text: 'Hello Yuki' });
    assert.equal(abortedFirstCall, true);
    assert.deepEqual(calledModels, ['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    assert.equal(out.modelUsed, 'gemini-3.5-flash-lite');
    assert.match(out.reply, /Recovered via fallback model/);

    // Verify trendingService does not hang forever if Gemini planning stalls
    let abortedPlanningCalls = 0;
    const trending = createTrendingService({
      youtubeService: {
        search: async () => ({ provider: 'mock', items: [{ videoId: 'v1', title: 'Test Trend', channel: 'Test', thumbnail: '' }] }),
      },
      getConfig: () => ({ GEMINI_API_KEY: 'test-key' }),
      requestTimeoutMs: 30,
      createGeminiClient: () => ({
        models: {
          generateContent: (req) =>
            new Promise((_resolve, reject) => {
              req.config?.abortSignal?.addEventListener('abort', () => {
                abortedPlanningCalls += 1;
                reject(new Error('Aborted planning call'));
              });
            }),
        },
      }),
    });

    const plan = await trending.planVideoFromTrends({
      trendingVideos: [{ videoId: 'v1', title: 'Test Trend', channel: 'Test', thumbnail: '' }],
      category: 'tech',
      format: 'shorts',
      language: 'en',
    });
    assert.ok(abortedPlanningCalls >= 1);
    assert.equal(plan.plannedBy, 'deterministic-fallback');
    assert.ok(Array.isArray(plan.scenes) && plan.scenes.length >= 3);
  } finally {
    db.close();
  }
});
