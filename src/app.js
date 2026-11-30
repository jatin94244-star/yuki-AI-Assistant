import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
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
  createGeminiClient,
  videoRendererOverride = null,
} = {}) {
  const db = createDatabase(dbPath);
  const configManager = createConfigManager(envPath);
  const memoryService = createMemoryService(db);
  const stocksService = createStocksService({ fetchImpl });
  const youtubeService = createYoutubeService({ fetchImpl });
  const calendarService = createCalendarService(db, { fetchImpl });
  const callsService = createCallsService(db, { fetchImpl });
  const elevenLabsService = createElevenLabsService({ fetchImpl });
  const studioService = createStudioService(db);
  const trendingService = createTrendingService({
    youtubeService,
    fetchImpl,
    ...(createGeminiClient ? { createGeminiClient } : {}),
  });
  const videoRendererService = videoRendererOverride || createVideoRendererService({ elevenLabsService });
  const youtubeUploadService = createYoutubeUploadService({ fetchImpl });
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
    ...(createGeminiClient ? { createClient: createGeminiClient } : {}),
  });

  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use('/vendor/three', express.static(path.resolve(__dirname, '..', 'node_modules', 'three')));
  app.use('/vendor/three-vrm', express.static(path.resolve(__dirname, '..', 'node_modules', '@pixiv', 'three-vrm')));
  app.use(express.static(path.resolve(__dirname, '..', 'public')));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, name: 'YUKI', status: configManager.getStatus() });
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
    try {
      const { text = '', audioBase64 = '', audioMimeType = 'audio/webm', sessionId = 'default' } = req.body || {};
      if (!text && !audioBase64) {
        return res.status(400).json({ error: 'Provide text or audioBase64.' });
      }
      const result = await geminiBrain.processTurn({ text, audioBase64, audioMimeType, sessionId });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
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
    res.json(calendarService.deleteEvent(req.params.id));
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
    res.json(memoryService.forget(req.params.id));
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
    try {
      res.json(studioService.updateLeadStatus(req.params.id, req.body?.status));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/studio/leads/:id', (req, res) => {
    res.json(studioService.deleteLead(req.params.id));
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
    res.json(autoPilotService.deleteChannel(req.params.id));
  });

  app.get('/api/autopilot/jobs', (req, res) => {
    const channelId = req.query.channelId ? Number(req.query.channelId) : null;
    res.json({ jobs: autoPilotService.listJobs(20, channelId) });
  });

  app.post('/api/autopilot/run', async (req, res) => {
    try {
      const result = await autoPilotService.runPipeline(req.body || {});
      res.status(201).json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/autopilot/jobs/:id/publish', async (req, res) => {
    try {
      const privacyStatus = String(req.body?.privacyStatus || 'private');
      const job = await autoPilotService.publishJob(req.params.id, privacyStatus);
      res.json({ job });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/autopilot/jobs/:id', (req, res) => {
    res.json(autoPilotService.deleteJob(req.params.id));
  });

  app.get('/api/autopilot/jobs/:id/video.mp4', (req, res) => {
    const job = autoPilotService.getJob(req.params.id);
    if (!job || !job.hasVideo) return res.status(404).json({ error: 'Video not found.' });
    res.sendFile(path.resolve(job.video_path), { dotfiles: 'allow' });
  });

  app.get('/api/autopilot/jobs/:id/thumbnail.png', (req, res) => {
    const job = autoPilotService.getJob(req.params.id);
    if (!job || !job.hasThumbnail) return res.status(404).json({ error: 'Thumbnail not found.' });
    res.sendFile(path.resolve(job.thumbnail_path), { dotfiles: 'allow' });
  });

  app.get('/api/autopilot/schedule', (_req, res) => {
    res.json(autoPilotService.getScheduleStatus());
  });

  app.post('/api/autopilot/schedule', (req, res) => {
    res.json(autoPilotService.configureSchedule(req.body || {}));
  });

  // Inbound Twilio AI Receptionist Webhook
  app.post('/api/twilio/voice', async (req, res) => {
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
      } catch (err) {
        replyText = 'I am experiencing brief neural latency. Please state your name and preferred appointment time.';
      }
    }

    res.setHeader('Content-Type', 'text/xml');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="speech" action="/api/twilio/voice" method="POST" speechTimeout="auto"><Say voice="Polly.Matthew">${safeSay(replyText)}</Say></Gather><Say voice="Polly.Matthew">Thank you for calling. Goodbye.</Say></Response>`,
    );
  });

  return { app, db };
}
