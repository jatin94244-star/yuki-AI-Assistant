import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_KEYS = [
  'API_ACCESS_TOKEN',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'ELEVENLABS_API_KEY',
  'ELEVENLABS_VOICE_ID',
  'ELEVENLABS_MODEL_ID',
  'YOUTUBE_API_KEY',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REFRESH_TOKEN',
  'GOOGLE_CALENDAR_ID',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_PHONE_NUMBER',
  'TWILIO_WEBHOOK_URL',
  'ALPHAVANTAGE_API_KEY',
];

export function createConfigManager(envPath = path.resolve(process.cwd(), '.env'), { getEnv = () => process.env } = {}) {
  function getStatus() {
    const env = getEnv();
    return {
      security: {
        authEnabled: Boolean(env.API_ACCESS_TOKEN),
      },
      gemini: {
        configured: Boolean(env.GEMINI_API_KEY),
        model: env.GEMINI_MODEL || 'gemini-3.8-flash',
      },
      elevenlabs: {
        configured: Boolean(env.ELEVENLABS_API_KEY),
        voiceId: env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb',
        modelId: env.ELEVENLABS_MODEL_ID || 'eleven_flash_v2_5',
      },
      youtube: {
        configured: Boolean(env.YOUTUBE_API_KEY),
        mode: env.YOUTUBE_API_KEY ? 'YouTube Data API v3' : 'Live Web Search (No key needed)',
      },
      calendar: {
        configured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN),
        mode:
          env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN
            ? 'Google Calendar + Local SQLite'
            : 'Local SQLite Calendar',
        calendarId: env.GOOGLE_CALENDAR_ID || 'primary',
      },
      calls: {
        configured: Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_PHONE_NUMBER),
        mode:
          env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_PHONE_NUMBER
            ? 'Twilio Programmable Voice'
            : 'Local Dialer & Call Log',
      },
      stocks: {
        configured: true,
        mode: env.ALPHAVANTAGE_API_KEY ? 'Yahoo Finance + Alpha Vantage' : 'Yahoo Finance Live',
      },
    };
  }

  function updateEnv(updates = {}) {
    const existingLines = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/) : [];
    const map = new Map();
    for (const line of existingLines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx > 0) {
        map.set(trimmed.slice(0, eqIdx).trim(), trimmed.slice(eqIdx + 1).trim());
      }
    }

    const updatedKeys = [];
    for (const key of ALLOWED_KEYS) {
      if (Object.prototype.hasOwnProperty.call(updates, key)) {
        const val = String(updates[key] ?? '').trim();
        if (val !== '') {
          // Strip newlines to keep .env safe
          const cleanVal = val.replace(/[\r\n]/g, '');
          map.set(key, cleanVal);
          process.env[key] = cleanVal;
          updatedKeys.push(key);
        }
      }
    }

    const output = Array.from(map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');
    fs.writeFileSync(envPath, output + '\n', 'utf8');

    return { updatedKeys, status: getStatus() };
  }

  return { getStatus, updateEnv };
}
