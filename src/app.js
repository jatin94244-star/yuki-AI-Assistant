import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  createRateLimiter,
  isLoopbackAddress,
  parsePositiveId,
  safeTokenEqual,
  verifyTwilioSignature,
} from './utils/security.js';
import { createDatabase } from './db.js';
import { createConfigManager } from './configManager.js';
import { createMemoryService } from './services/memoryService.js';
import { createStocksService } from './services/stocksService.js';
import { createYoutubeService } from './services/youtubeService.js';
import { createCalendarService } from './services/calendarService.js';
import { createCallsService } from './services/callsService.js';
import { createElevenLabsService } from './services/elevenLabsService.js';
import { createStudioService } from './services/studioService.js';
import { createTrendingService } from './services/trendingService.js';
import { createVideoRendererService } from './services/videoRendererService.js';
import { createYoutubeUploadService } from './services/youtubeUploadService.js';
import { createAutoPilotService } from './services/autoPilotService.js';
import { createGeminiBrain } from './services/geminiBrain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Builds the Express application and all Ultron subsystem services.
 */
export function createApp({
  dbPath = path.resolve(process.cwd(), 'data', 'ultron.db'),
  envPath = path.resolve(process.cwd(), '.env'),
  videosRoot = path.resolve(process.cwd(), 'data', 'videos'),
  fetchImpl = fetch,
  getConfig = () => process.env,
  createGeminiClient,
  videoRendererOverride = null,
} = {}) {
  const db = createDatabase(dbPath);
  const configManager = createConfigManager(envPath, { getEnv: getConfig });
  const memoryService = createMemoryService(db);
  const stocksService = createStocksService({ fetchImpl, getConfig });
  const youtubeService = createYoutubeService({ fetchImpl, getConfig });
  const calendarService = createCalendarService(db, { fetchImpl, getConfig });
  const callsService = createCallsService(db, { fetchImpl, getConfig });
  const elevenLabsService = createElevenLabsService({ fetchImpl, getConfig });
  const studioService = createStudioService(db);
  const trendingService = createTrendingService({
    youtubeService,
    fetchImpl,
    getConfig,
    ...(createGeminiClient ? { createGeminiClient } : {}),
  });
  const videoRendererService = videoRendererOverride || createVideoRendererService({ elevenLabsService, fetchImpl });
  const youtubeUploadService = createYoutubeUploadService({ fetchImpl, getConfig });
  const autoPilotService = createAutoPilotService(db, {
    trendingService,
    videoRendererService,
    youtubeUploadService,
    videosRoot,
  });
  const geminiBrain = createGeminiBrain({
    memoryService,
    stocksService,
    youtubeService,
    calendarService,
    callsService,
    studioService,
    trendingService,
    autoPilotService,
    getConfig,
    ...(createGeminiClient ? { createClient: createGeminiClient } : {}),
  });

  function parseCookies(cookieHeader = '') {
    const out = {};
    for (const part of String(cookieHeader).split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return out;
  }

  function signSessionToken(apiToken) {
    return crypto.createHmac('sha256', String(apiToken)).update('yuki-owner-session-v1').digest('hex');
  }

  function isOwnerAuthorized(req) {
    const cfg = getConfig();
    const token = String(cfg.API_ACCESS_TOKEN || '').trim();
    if (!token) {
      // Without API_ACCESS_TOKEN configured, restrict private APIs to local loopback requests only
      return isLoopbackAddress(req.socket?.remoteAddress || req.ip);
    }

    const authHeader = String(req.get('authorization') || '');
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const apiKey = String(req.get('x-api-key') || '').trim();
    const cookies = parseCookies(req.headers.cookie);
    const sessionSig = cookies.yuki_session || '';

    if (bearer && safeTokenEqual(bearer, token)) return true;
    if (apiKey && safeTokenEqual(apiKey, token)) return true;
    if (sessionSig && safeTokenEqual(sessionSig, signSessionToken(token))) return true;
    return false;
  }

  function sameOriginGuard(req, res, next) {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      return next();
    }
    if (req.path === '/api/twilio/voice') {
      return next();
    }
    const host = String(req.get('host') || '').toLowerCase();
    const origin = req.get('origin');
    const referer = req.get('referer');
    if (origin) {
      try {
        const originHost = new URL(origin).host.toLowerCase();
        if (host && originHost !== host) {
          return res.status(403).json({ error: 'Cross-origin mutating request blocked.' });
        }
      } catch {
        return res.status(403).json({ error: 'Invalid Origin header.' });
      }
    } else if (referer) {
      try {
        const refHost = new URL(referer).host.toLowerCase();
        if (host && refHost !== host) {
          return res.status(403).json({ error: 'Cross-site referer blocked.' });
        }
      } catch {
        return res.status(403).json({ error: 'Invalid Referer header.' });
      }
    }
    next();
  }

  function requireOwnerAuth(req, res, next) {
    if (req.path === '/health' || req.path === '/auth/status' || req.path === '/auth/login' || req.path === '/twilio/voice') {
      return next();
    }
    if (!isOwnerAuthorized(req)) {
      const hasToken = Boolean(getConfig().API_ACCESS_TOKEN);
      return res.status(hasToken ? 401 : 403).json({
        error: hasToken
          ? 'Authentication required. Provide API_ACCESS_TOKEN via Bearer header or /api/auth/login.'
          : 'Remote access blocked. Set API_ACCESS_TOKEN in .env to enable authenticated remote access.',
      });
    }
    next();
  }

  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });
  app.use('/vendor/three', express.static(path.resolve(__dirname, '..', 'node_modules', 'three')));
  app.use('/vendor/three-vrm', express.static(path.resolve(__dirname, '..', 'node_modules', '@pixiv', 'three-vrm')));
  app.use(express.static(path.resolve(__dirname, '..', 'public')));

  const generalApiLimiter = createRateLimiter({ windowMs: 60_000, max: 180 });
  const sensitiveLimiter = createRateLimiter({ windowMs: 60_000, max: 25 });

  app.use('/api', generalApiLimiter);
  app.use('/api', sameOriginGuard);
  app.use('/api', requireOwnerAuth);
  app.use(['/api/config', '/api/calls', '/api/autopilot/run', '/api/autopilot/jobs/:id/publish'], sensitiveLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, name: 'YUKI', status: configManager.getStatus() });
  });

  app.get('/api/auth/status', (req, res) => {
    const authEnabled = Boolean(getConfig().API_ACCESS_TOKEN);
    res.json({ authEnabled, authenticated: isOwnerAuthorized(req) });
  });

  app.post('/api/auth/login', (req, res) => {
    const token = String(getConfig().API_ACCESS_TOKEN || '').trim();
    if (!token) {
      return res.json({ ok: true, authEnabled: false });
    }
    const candidate = String(req.body?.token || '').trim();
    if (!safeTokenEqual(candidate, token)) {
      return res.status(401).json({ error: 'Invalid access token.' });
    }
    const sig = signSessionToken(token);
    res.setHeader('Set-Cookie', `yuki_session=${encodeURIComponent(sig)}; HttpOnly; SameSite=Strict; Path=/`);
    return res.json({ ok: true, authEnabled: true });
  });

  // Config & Integration Status
  app.get('/api/config/status', (_req, res) => {
    res.json(configManager.getStatus());
  });

  app.post('/api/config', (req, res) => {
    try {
      const result = configManager.updateEnv(req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Gemini Brain Chat & Multimodal Voice Input
  app.post('/api/brain/chat', async (req, res) => {
    const reqAbort = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) reqAbort.abort();
    };
    res.on('close', onClose);
    try {
      const { text = '', audioBase64 = '', audioMimeType = 'audio/webm', sessionId = 'default' } = req.body || {};
      if (!text && !audioBase64) {
        return res.status(400).json({ error: 'Provide text or audioBase64.' });
      }
      const result = await geminiBrain.processTurn({
        text,
        audioBase64,
        audioMimeType,
        sessionId,
        abortSignal: reqAbort.signal,
      });
      res.json(result);
    } catch (err) {
      if (reqAbort.signal.aborted && res.writableEnded) return;
      const isTimeout = err?.code === 'ETIMEDOUT' || /timed out|timeout/i.test(String(err?.message || ''));
      res.status(isTimeout ? 504 : 500).json({ error: err.message });
    } finally {
      res.off('close', onClose);
    }
  });

  app.get('/api/brain/history', (req, res) => {
    const sessionId = String(req.query.sessionId || 'default');
    res.json({ messages: memoryService.getRecentMessages(sessionId, 30) });
  });

  app.delete('/api/brain/history', (req, res) => {
    const sessionId = String(req.query.sessionId || 'default');
    res.json(memoryService.clearMessages(sessionId));
  });

  // ElevenLabs Voice Synthesis (supports ?download=1 for YouTube voiceover export)
  app.post('/api/voice/speak', async (req, res) => {
    try {
      const { text, voiceId, modelId } = req.body || {};
      const result = await elevenLabsService.synthesizeSpeech({ text, voiceId, modelId });
      res.setHeader('Content-Type', result.contentType);
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="ultron-voiceover.mp3"');
      }
      res.send(result.audioBuffer);
    } catch (err) {
      const status = err.message.includes('not configured') ? 503 : 500;
      res.status(status).json({ error: err.message });
    }
  });

  app.get('/api/voice/voices', async (_req, res) => {
    try {
      res.json(await elevenLabsService.listVoices());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Stocks
  app.get('/api/stocks', async (req, res) => {
    try {
      const symbol = String(req.query.symbol || 'NVDA');
      const range = String(req.query.range || '5d');
      res.json(await stocksService.getQuote(symbol, range));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // YouTube
  app.get('/api/youtube/search', async (req, res) => {
    try {
      const q = String(req.query.q || '');
      const max = Number(req.query.max || 5);
      res.json(await youtubeService.search(q, max));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Calendar
  app.get('/api/calendar/events', async (req, res) => {
    try {
      const from = String(req.query.from || '');
      const to = String(req.query.to || '');
      res.json(await calendarService.listEvents({ from, to }));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/calendar/events', async (req, res) => {
    try {
      const event = await calendarService.createEvent(req.body || {});
      res.status(201).json(event);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/calendar/events/:id', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid calendar event ID.' });
    res.json(calendarService.deleteEvent(id));
  });

  // Calls & Contacts
  app.get('/api/calls/contacts', (_req, res) => {
    res.json({ contacts: callsService.listContacts() });
  });

  app.post('/api/calls/contacts', (req, res) => {
    try {
      res.status(201).json(callsService.saveContact(req.body || {}));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/calls/logs', (_req, res) => {
    res.json({ logs: callsService.listCallLogs() });
  });

  app.post('/api/calls', async (req, res) => {
    try {
      const call = await callsService.placeCall(req.body || {});
      res.status(201).json(call);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Memory
  app.get('/api/memory', (req, res) => {
    const q = String(req.query.q || '');
    const memories = q ? memoryService.recall({ query: q }) : memoryService.listAll(100);
    res.json({ memories });
  });

  app.post('/api/memory', (req, res) => {
    try {
      res.status(201).json(memoryService.remember(req.body || {}));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/memory/:id', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid memory ID.' });
    res.json(memoryService.forget(id));
  });

  // YouTube Studio, Agency Persona & Revenue Leads
  app.get('/api/studio/persona', (_req, res) => {
    res.json(studioService.getPersona());
  });

  app.post('/api/studio/persona', (req, res) => {
    res.json(studioService.setPersona(req.body || {}));
  });

  app.post('/api/studio/lint-package', (req, res) => {
    res.json(studioService.lintPackage(req.body || {}));
  });

  app.post('/api/studio/chapters/validate', (req, res) => {
    res.json(studioService.validateChapters(req.body?.chaptersText || ''));
  });

  app.post('/api/studio/deadair', (req, res) => {
    res.json(studioService.detectDeadAir(req.body?.transcript || '', Number(req.body?.minGapSec || 1.5)));
  });

  app.get('/api/studio/leads', (_req, res) => {
    res.json({ leads: studioService.listLeads() });
  });

  app.post('/api/studio/leads', (req, res) => {
    try {
      res.status(201).json(studioService.addLead(req.body || {}));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.patch('/api/studio/leads/:id', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid lead ID.' });
    try {
      res.json(studioService.updateLeadStatus(id, req.body?.status));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/studio/leads/:id', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid lead ID.' });
    res.json(studioService.deleteLead(id));
  });

  // Autonomous YouTube Auto-Pilot (Discover -> Script -> Voice -> Render MP4 -> Publish)
  app.get('/api/autopilot/trending', async (req, res) => {
    try {
      const category = String(req.query.category || 'all');
      const regionCode = String(req.query.regionCode || 'IN');
      const customTopic = String(req.query.topic || '');
      res.json(await trendingService.discoverTrending({ category, regionCode, customTopic }));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/autopilot/channels', (_req, res) => {
    res.json({ channels: autoPilotService.listChannels() });
  });

  app.post('/api/autopilot/channels', (req, res) => {
    try {
      res.status(201).json({ channel: autoPilotService.createChannel(req.body || {}) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/autopilot/channels/:id', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid channel ID.' });
    res.json(autoPilotService.deleteChannel(id));
  });

  app.get('/api/autopilot/jobs', (req, res) => {
    const channelId = req.query.channelId ? parsePositiveId(req.query.channelId) : null;
    res.json({ jobs: autoPilotService.listJobs(20, channelId) });
  });

  app.post('/api/autopilot/run', async (req, res) => {
    try {
      const body = req.body || {};
      if (body.autoPublish && body.privacyStatus === 'public' && body.confirmed !== true) {
        return res.status(400).json({
          error: 'Explicit owner confirmation (confirmed: true) is required before auto-publishing publicly to YouTube.',
        });
      }
      const result = await autoPilotService.runPipeline(body);
      res.status(201).json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/autopilot/jobs/:id/publish', async (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid job ID.' });
    try {
      const privacyStatus = String(req.body?.privacyStatus || 'private');
      if (privacyStatus === 'public' && req.body?.confirmed !== true) {
        return res.status(400).json({
          error: 'Explicit owner confirmation (confirmed: true) is required before publishing publicly.',
        });
      }
      const job = await autoPilotService.publishJob(id, privacyStatus);
      res.json({ job });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/autopilot/jobs/:id', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid job ID.' });
    try {
      res.json(autoPilotService.deleteJob(id));
    } catch (err) {
      res.status(409).json({ error: err.message });
    }
  });

  app.post('/api/autopilot/jobs/:id/cancel', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid job ID.' });
    try {
      res.json(autoPilotService.cancelJob(id));
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  const resolvedVideosRoot = path.resolve(videosRoot);
  function isSafeVideoArtifactPath(candidatePath) {
    if (!candidatePath) return false;
    const abs = path.resolve(candidatePath);
    return abs === resolvedVideosRoot || abs.startsWith(resolvedVideosRoot + path.sep);
  }

  app.get('/api/autopilot/jobs/:id/video.mp4', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid job ID.' });
    const job = autoPilotService.getJob(id);
    if (!job || !job.hasVideo || !isSafeVideoArtifactPath(job.video_path)) {
      return res.status(404).json({ error: 'Video not found.' });
    }
    res.sendFile(path.resolve(job.video_path), { dotfiles: 'allow' });
  });

  app.get('/api/autopilot/jobs/:id/thumbnail.png', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid job ID.' });
    const job = autoPilotService.getJob(id);
    if (!job || !job.hasThumbnail || !isSafeVideoArtifactPath(job.thumbnail_path)) {
      return res.status(404).json({ error: 'Thumbnail not found.' });
    }
    res.sendFile(path.resolve(job.thumbnail_path), { dotfiles: 'allow' });
  });

  app.get('/api/autopilot/schedule', (_req, res) => {
    res.json(autoPilotService.getScheduleStatus());
  });

  app.post('/api/autopilot/schedule', (req, res) => {
    res.json(autoPilotService.configureSchedule(req.body || {}));
  });

  // Inbound Twilio AI Receptionist Webhook (HMAC-SHA1 verified when TWILIO_AUTH_TOKEN is set)
  app.post('/api/twilio/voice', async (req, res) => {
    const cfg = getConfig();
    if (cfg.TWILIO_AUTH_TOKEN) {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
      const webhookUrl = cfg.TWILIO_WEBHOOK_URL || `${proto}://${req.get('host')}${req.originalUrl}`;
      const ok = verifyTwilioSignature({
        authToken: cfg.TWILIO_AUTH_TOKEN,
        signature: req.get('x-twilio-signature') || '',
        url: webhookUrl,
        params: req.body || {},
      });
      if (!ok) {
        return res.status(403).type('text/plain').send('Forbidden: invalid Twilio signature.');
      }
    }

    const callSid = String(req.body?.CallSid || 'inbound');
    const speech = String(req.body?.SpeechResult || '').trim();
    const persona = studioService.getPersona();
    const safeSay = (txt) =>
      String(txt || '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');

    let replyText = `Hello, you have reached ${persona.businessName || 'our office'}. How can I help you today?`;
    if (speech) {
      try {
        const turn = await geminiBrain.processTurn({
          text: speech,
          sessionId: `twilio-${callSid}`,
          modeOverride: 'agency_receptionist',
        });
        replyText = turn.reply;
      } catch {
        replyText = 'I am experiencing brief neural latency. Please state your name and preferred appointment time.';
      }
    }

    res.setHeader('Content-Type', 'text/xml');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="speech" action="/api/twilio/voice" method="POST" speechTimeout="auto"><Say voice="Polly.Joanna">${safeSay(replyText)}</Say></Gather><Say voice="Polly.Joanna">Thank you for calling. Goodbye.</Say></Response>`,
    );
  });

  return { app, db };
}
