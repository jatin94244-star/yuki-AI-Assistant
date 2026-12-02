import { safeFetch } from '../utils/security.js';

const DEFAULT_VOICE_ID = 'JBFqnCBsd6RMkjVDRZzb'; // George (premade deep male voice)
const DEFAULT_MODEL_ID = 'eleven_flash_v2_5';
const PREFERRED_FREE_NAMES = ['george', 'brian', 'daniel', 'liam', 'adam', 'bill', 'charlie'];
const BUILTIN_PREMADE_VOICES = [
  'JBFqnCBsd6RMkjVDRZzb', // George
  'TX3LPaxmHKxFdv7VOQHJ', // Liam
  'onwK4e9ZLuTAKqWW03F9', // Daniel
  'nPczCjzI2devNBz1zQrb', // Brian
];

/**
 * ElevenLabs text-to-speech integration for Ultron's voice output.
 */
export function createElevenLabsService({ fetchImpl = fetch, getConfig = () => process.env } = {}) {
  let cachedAllowedVoiceId = '';

  function isConfigured() {
    return Boolean(getConfig().ELEVENLABS_API_KEY);
  }

  async function requestTts({ apiKey, voiceId, modelId, text }) {
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`;
    return safeFetch(
      fetchImpl,
      url,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: modelId,
          voice_settings: {
            stability: 0.48,
            similarity_boost: 0.82,
            style: 0.35,
            use_speaker_boost: true,
          },
        }),
      },
      { timeoutMs: 20_000 },
    );
  }

  async function pickAllowedAccountVoice(excludedVoiceId) {
    const { voices } = await listVoices();
    const candidates = voices.filter(
      (v) => v.voice_id !== excludedVoiceId && v.category !== 'library' && v.category !== 'professional',
    );
    const pool = candidates.length ? candidates : voices.filter((v) => v.voice_id !== excludedVoiceId);
    if (!pool.length) return '';

    const preferred = pool.find((v) => PREFERRED_FREE_NAMES.some((n) => v.name.toLowerCase().includes(n)));
    return (preferred || pool[0]).voice_id;
  }

  async function synthesizeSpeech({ text, voiceId, modelId } = {}) {
    const cleanText = String(text || '').trim();
    if (!cleanText) throw new Error('Text is required for speech synthesis.');

    const cfg = getConfig();
    if (!cfg.ELEVENLABS_API_KEY) {
      throw new Error('ELEVENLABS_API_KEY is not configured.');
    }

    let vid = voiceId || cachedAllowedVoiceId || cfg.ELEVENLABS_VOICE_ID || DEFAULT_VOICE_ID;
    const mid = modelId || cfg.ELEVENLABS_MODEL_ID || DEFAULT_MODEL_ID;

    let res = await requestTts({ apiKey: cfg.ELEVENLABS_API_KEY, voiceId: vid, modelId: mid, text: cleanText });

    // Free ElevenLabs plans cannot use Voice Library voices (402 paid_plan_required).
    // Automatically discover an allowed premade/cloned voice (or try built-in premade IDs if /v1/voices is 401/restricted).
    if (!res.ok && (res.status === 402 || res.status === 404)) {
      let candidateVids = [];
      try {
        const accountVid = await pickAllowedAccountVoice(vid);
        if (accountVid) candidateVids.push(accountVid);
      } catch {
        // API key may lack voices_read permission; try built-in premade voices directly
      }
      for (const fallbackId of BUILTIN_PREMADE_VOICES) {
        if (fallbackId !== vid && !candidateVids.includes(fallbackId)) {
          candidateVids.push(fallbackId);
        }
      }

      for (const fallbackVid of candidateVids) {
        const retryRes = await requestTts({
          apiKey: cfg.ELEVENLABS_API_KEY,
          voiceId: fallbackVid,
          modelId: mid,
          text: cleanText,
        });
        if (retryRes.ok) {
          res = retryRes;
          vid = fallbackVid;
          cachedAllowedVoiceId = fallbackVid;
          break;
        }
      }
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`ElevenLabs TTS failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    return {
      audioBuffer: Buffer.from(arrayBuffer),
      contentType: res.headers.get('content-type') || 'audio/mpeg',
      voiceId: vid,
      modelId: mid,
    };
  }

  async function listVoices() {
    const cfg = getConfig();
    if (!cfg.ELEVENLABS_API_KEY) {
      return { configured: false, voices: [] };
    }
    const res = await safeFetch(
      fetchImpl,
      'https://api.elevenlabs.io/v1/voices',
      { headers: { 'xi-api-key': cfg.ELEVENLABS_API_KEY } },
      { timeoutMs: 12_000 },
    );
    if (!res.ok) {
      throw new Error(`Failed to fetch ElevenLabs voices (${res.status}).`);
    }
    const json = await res.json();
    const voices = (json.voices || []).map((v) => ({
      voice_id: v.voice_id,
      name: v.name,
      category: v.category || 'premade',
      accent: v.labels?.accent || '',
      description: v.labels?.description || '',
    }));
    return { configured: true, voices };
  }

  return {
    isConfigured,
    synthesizeSpeech,
    listVoices,
  };
}
