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
