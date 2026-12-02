import { createCompanionEngine } from './js/companionEngine.js';

const els = {
  statusPills: document.getElementById('statusPills'),
  companionStage: document.getElementById('companionStage'),
  companionStateLabel: document.getElementById('companionStateLabel'),
  companionEmotionBadge: document.getElementById('companionEmotionBadge'),
  companionRendererBadge: document.getElementById('companionRendererBadge'),
  perfModeToggle: document.getElementById('perfModeToggle'),
  greetCompanionBtn: document.getElementById('greetCompanionBtn'),
  vrmFileInput: document.getElementById('vrmFileInput'),
  resetAvatarBtn: document.getElementById('resetAvatarBtn'),
  vrmStatusText: document.getElementById('vrmStatusText'),
  micBtn: document.getElementById('micBtn'),
  micBtnLabel: document.getElementById('micBtnLabel'),
  recordFallbackBtn: document.getElementById('recordFallbackBtn'),
  autoSpeakToggle: document.getElementById('autoSpeakToggle'),
  wakeWordToggle: document.getElementById('wakeWordToggle'),
  clearChatBtn: document.getElementById('clearChatBtn'),
  chatFeed: document.getElementById('chatFeed'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  settingsModal: document.getElementById('settingsModal'),
  settingsForm: document.getElementById('settingsForm'),
  stockSearchForm: document.getElementById('stockSearchForm'),
  stockSymbolInput: document.getElementById('stockSymbolInput'),
  stockCard: document.getElementById('stockCard'),
  ytSearchForm: document.getElementById('ytSearchForm'),
  ytSearchInput: document.getElementById('ytSearchInput'),
  ytPlayerWrap: document.getElementById('ytPlayerWrap'),
  ytPlayerFrame: document.getElementById('ytPlayerFrame'),
  ytResults: document.getElementById('ytResults'),
  calendarForm: document.getElementById('calendarForm'),
  calTitleInput: document.getElementById('calTitleInput'),
  calStartInput: document.getElementById('calStartInput'),
  calLocationInput: document.getElementById('calLocationInput'),
  calendarList: document.getElementById('calendarList'),
  callForm: document.getElementById('callForm'),
  callRecipientInput: document.getElementById('callRecipientInput'),
  callMessageInput: document.getElementById('callMessageInput'),
  contactForm: document.getElementById('contactForm'),
  contactNameInput: document.getElementById('contactNameInput'),
  contactPhoneInput: document.getElementById('contactPhoneInput'),
  contactsList: document.getElementById('contactsList'),
  callLogsList: document.getElementById('callLogsList'),
  memoryForm: document.getElementById('memoryForm'),
  memoryContentInput: document.getElementById('memoryContentInput'),
  memoryCategoryInput: document.getElementById('memoryCategoryInput'),
  memoryList: document.getElementById('memoryList'),
};

let orbState = 'STANDBY';
let statusCache = null;
let currentAudio = null;
let recognition = null;
let isListening = false;
let mediaRecorder = null;
let recordedChunks = [];
let isRecordingClip = false;

const companion = createCompanionEngine({
  container: els.companionStage,
  onStateChange: (mode, preset) => {
    orbState = preset.label || mode.toUpperCase();
    if (els.companionStateLabel) els.companionStateLabel.textContent = orbState;
    if (els.companionEmotionBadge) els.companionEmotionBadge.textContent = `MOOD · ${mode.toUpperCase()}`;
  },
  onRendererStatus: ({ webgl, lowPower, avatarType }) => {
    if (els.companionRendererBadge) {
      if (!webgl) els.companionRendererBadge.textContent = '2D FALLBACK';
      else els.companionRendererBadge.textContent = lowPower ? 'WEBGL ECO' : avatarType?.startsWith('vrm:') ? 'VRM 3D' : 'WEBGL 3D';
    }
    if (els.perfModeToggle) els.perfModeToggle.checked = Boolean(lowPower);
  },
});

els.perfModeToggle?.addEventListener('change', () => {
  companion.setPerformanceMode(els.perfModeToggle.checked);
});

els.greetCompanionBtn?.addEventListener('click', () => companion.triggerGreeting());
els.companionStage?.addEventListener('click', () => companion.triggerGreeting());

els.vrmFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    if (els.vrmStatusText) els.vrmStatusText.textContent = `Loading ${file.name}...`;
    await companion.loadCustomVrmFile(file);
    if (els.vrmStatusText) els.vrmStatusText.textContent = `Active custom model: ${file.name}`;
    companion.triggerCelebrate();
  } catch (err) {
    if (els.vrmStatusText) els.vrmStatusText.textContent = `VRM load error: ${err.message}`;
    companion.setEmotion('sad', 3500);
  }
});

els.resetAvatarBtn?.addEventListener('click', () => {
  companion.resetBuiltInAvatar();
  if (els.vrmFileInput) els.vrmFileInput.value = '';
  if (els.vrmStatusText) els.vrmStatusText.textContent = 'Active: Built-in Procedural 3D Anime Companion';
  companion.triggerGreeting();
});

window.addEventListener('beforeunload', () => companion.dispose());

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function setOrbState(state) {
  const map = {
    STANDBY: 'neutral',
    LISTENING: 'listening',
    THINKING: 'thinking',
    SPEAKING: 'speaking',
    HAPPY: 'happy',
    EXCITED: 'excited',
    CONFUSED: 'confused',
    SAD: 'sad',
    SURPRISED: 'surprised',
  };
  const key = map[String(state || '').toUpperCase()] || 'neutral';
  companion.setEmotion(key);
}

function switchTab(tabName) {
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-content').forEach((pane) => {
    pane.classList.toggle('active', pane.id === `tab-${tabName}`);
  });
}

document.getElementById('tabBar').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (btn) switchTab(btn.dataset.tab);
});

async function api(url, opts = {}) {
  const { timeoutMs = 120_000, signal: callerSignal, ...fetchOpts } = opts;
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }
  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let res;
  try {
    res = await fetch(url, {
      ...fetchOpts,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(fetchOpts.headers || {}) },
    });
  } catch (err) {
    if (timedOut) {
      throw new Error('API request timed out before the server responded. Please retry.');
    }
    throw err;
  } finally {
    clearTimeout(timerId);
    if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
  }

  if (res.status === 401 && url !== '/api/auth/login') {
    const token = window.prompt('YUKI Security: Enter API_ACCESS_TOKEN to unlock owner session:');
    if (token) {
      const loginRes = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (loginRes.ok) {
        return api(url, opts);
      }
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function loadStatus() {
  const status = await api('/api/config/status');
  statusCache = status;
  const items = [
    { label: 'Gemini Brain', ok: status.gemini.configured, live: true },
    { label: status.elevenlabs.configured ? 'ElevenLabs Voice' : 'Browser Voice', ok: status.elevenlabs.configured, live: status.elevenlabs.configured },
    { label: 'YouTube', ok: true, live: status.youtube.configured },
    { label: 'Calendar', ok: true, live: status.calendar.configured },
    { label: 'Calls', ok: true, live: status.calls.configured },
    { label: 'Stocks', ok: true, live: true },
    { label: 'Memory', ok: true, live: true },
  ];

  els.statusPills.innerHTML = items
    .map((it) => {
      const cls = it.live && it.ok ? 'pill live' : 'pill fallback';
      const dot = it.live && it.ok ? '●' : '◐';
      return `<span class="${cls}">${dot} ${esc(it.label)}</span>`;
    })
    .join('');
}

function appendMessage(role, content, toolCalls = []) {
  const div = document.createElement('div');
  div.className = `msg ${role === 'user' ? 'user' : 'assistant'}`;
  const tagsHtml =
    toolCalls && toolCalls.length > 0
      ? `<div class="tool-tags">${toolCalls.map((t) => `<span class="tool-tag">⚡ ${esc(t.name)}</span>`).join('')}</div>`
      : '';
  div.innerHTML = `
    <div class="msg-role">${role === 'user' ? 'OPERATOR' : 'YUKI'}</div>
    <div>${esc(content)}</div>
    ${tagsHtml}
  `;
  els.chatFeed.appendChild(div);
  els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
}

async function loadHistory() {
  const { messages } = await api('/api/brain/history');
  els.chatFeed.innerHTML = '';
  if (messages.length === 0) {
    appendMessage('assistant', 'Yuki online! All subsystems standing by. Speak or transmit an order.');
  } else {
    messages.forEach((m) => appendMessage(m.role, m.content, m.toolCalls || []));
  }
}

let speechTurnId = 0;
let activeChatAbort = null;
let cachedVoices = window.speechSynthesis?.getVoices?.() || [];
if ('speechSynthesis' in window && window.speechSynthesis.addEventListener) {
  window.speechSynthesis.addEventListener('voiceschanged', () => {
    cachedVoices = window.speechSynthesis.getVoices();
  });
}

function stopActiveSpeech() {
  speechTurnId += 1;
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.src = '';
    } catch {
      // Ignore audio stop errors
    }
    currentAudio = null;
  }
  window.speechSynthesis?.cancel();
  companion.stopSpeech();
}

async function speakText(text, postEmotion = 'happy') {
  stopActiveSpeech();
  const myTurn = speechTurnId;

  if (!els.autoSpeakToggle.checked || !text) {
    companion.setEmotion(postEmotion, 3000);
    return;
  }

  try {
    if (statusCache?.elevenlabs?.configured) {
      const res = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (myTurn !== speechTurnId) return;
      if (!res.ok) throw new Error('ElevenLabs unavailable');
      const blob = await res.blob();
      if (myTurn !== speechTurnId) return;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      currentAudio = audio;
      const doneLipSync = companion.bindAudioElement(audio, postEmotion);
      await new Promise((resolve) => {
        const cleanup = () => {
          URL.revokeObjectURL(url);
          if (currentAudio === audio) currentAudio = null;
          if (myTurn === speechTurnId) doneLipSync();
          resolve();
        };
        audio.onended = cleanup;
        audio.onerror = cleanup;
        audio.play().catch(cleanup);
      });
      return;
    }
  } catch (err) {
    if (myTurn !== speechTurnId) return;
    console.warn('Falling back to browser speech synthesis:', err.message);
  }

  // Browser Web Speech Synthesis fallback with rhythmic syllable lip-sync
  if (myTurn !== speechTurnId) return;
  if ('speechSynthesis' in window) {
    const doneLipSync = companion.startSyntheticSpeech(text, postEmotion);
    await new Promise((resolve) => {
      const utter = new SpeechSynthesisUtterance(text);
      const voices = cachedVoices.length ? cachedVoices : (window.speechSynthesis.getVoices?.() || []);
      const femaleVoice = voices.find((v) => /aria|zira|swara|jenny|samantha|neerja|female/i.test(v.name));
      if (femaleVoice) utter.voice = femaleVoice;
      utter.rate = 0.98;
      utter.pitch = 1.12;
      const done = () => {
        if (myTurn === speechTurnId) doneLipSync();
        resolve();
      };
      utter.onend = done;
      utter.onerror = done;
      window.speechSynthesis.speak(utter);
    });
  } else {
    companion.setEmotion(postEmotion, 2800);
  }
}

async function sendToBrain({ text = '', audioBase64 = '', audioMimeType = '' }) {
  stopActiveSpeech();
  if (activeChatAbort) activeChatAbort.abort();
  const controller = new AbortController();
  activeChatAbort = controller;

  if (text) {
    appendMessage('user', text);
    companion.reactToUserInput(text);
  } else {
    companion.setEmotion('thinking');
  }

  try {
    const res = await api('/api/brain/chat', {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({ text, audioBase64, audioMimeType }),
    });

    if (!text && res.transcript) {
      appendMessage('user', res.transcript);
    }
    appendMessage('assistant', res.reply, res.toolCalls || []);
    await applyArtifacts(res.artifacts || {});
    const willSpeak = Boolean(els.autoSpeakToggle.checked && res.reply);
    const postEmotion = companion.reactToReply(res.reply, res.toolCalls || [], willSpeak);
    await speakText(res.reply, postEmotion);
  } catch (err) {
    if (err.name === 'AbortError') return;
    appendMessage('assistant', `Subsystem error: ${err.message}`);
    companion.setEmotion('sad', 4000);
  } finally {
    if (activeChatAbort === controller) activeChatAbort = null;
  }
}

async function applyArtifacts(artifacts) {
  if (artifacts.stockQuotes?.length) {
    renderStockCard(artifacts.stockQuotes[artifacts.stockQuotes.length - 1]);
    switchTab('stocks');
  }
  if (artifacts.activeVideo) {
    renderYoutubeResults(artifacts.youtubeResults || [artifacts.activeVideo]);
    playYoutubeVideo(artifacts.activeVideo);
    switchTab('youtube');
  } else if (artifacts.youtubeResults?.length) {
    renderYoutubeResults(artifacts.youtubeResults);
    switchTab('youtube');
  }
  if (artifacts.calendarUpdated) {
    await loadCalendar();
    switchTab('calendar');
  }
  if (artifacts.callsUpdated) {
    await loadCalls();
    switchTab('calls');
  }
  if (artifacts.memoriesUpdated) {
    await loadMemories();
  }
  if (artifacts.leadsUpdated) {
    await loadLeads();
    switchTab('studio');
  }
  if (artifacts.autopilotUpdated) {
    await loadAutoPilot();
    switchTab('autopilot');
  }
}

// Stocks Widget
function buildSparklineSvg(history) {
  if (!history || history.length < 2) return '';
  const vals = history.map((h) => h.close);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const w = 320;
  const h = 68;
  const pts = vals
    .map((v, i) => {
      const x = (i / (vals.length - 1)) * w;
      const y = h - 6 - ((v - min) / span) * (h - 12);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const isUp = vals[vals.length - 1] >= vals[0];
  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:70px;margin-top:8px;">
      <polyline fill="none" stroke="${isUp ? '#22c55e' : '#ff2e43'}" stroke-width="2.2" points="${pts}" />
    </svg>
  `;
}

function renderStockCard(q) {
  const cls = q.change >= 0 ? 'pos' : 'neg';
  const sign = q.change >= 0 ? '+' : '';
  els.stockCard.classList.remove('empty-state');
  els.stockCard.innerHTML = `
    <div class="stock-header">
      <div>
        <strong>${esc(q.symbol)}</strong>
        <div class="subtitle">${esc(q.name)} · ${esc(q.exchange)}</div>
      </div>
      <div class="stock-price">${esc(q.currency)} ${esc(q.price)}</div>
    </div>
    <div class="${cls}" style="margin-top:6px;font-family:var(--font-mono);">
      ${sign}${esc(q.change)} (${sign}${esc(q.changePercent)}%) · State: ${esc(q.marketState)}
    </div>
    <div class="subtitle" style="margin-top:4px;">
      Day Low: ${esc(q.dayLow ?? '-')} · Day High: ${esc(q.dayHigh ?? '-')} · Prev Close: ${esc(q.previousClose ?? '-')}
    </div>
    ${buildSparklineSvg(q.history)}
  `;
}

els.stockSearchForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const sym = els.stockSymbolInput.value.trim();
  if (!sym) return;
  companion.setEmotion('thinking');
  try {
    const q = await api(`/api/stocks?symbol=${encodeURIComponent(sym)}`);
    renderStockCard(q);
    companion.setEmotion(Math.abs(Number(q.changePercent) || 0) >= 3 ? 'surprised' : 'happy', 3200);
  } catch (err) {
    els.stockCard.textContent = err.message;
    companion.setEmotion('sad', 3500);
  }
});

// YouTube Widget
function playYoutubeVideo(video) {
  els.ytPlayerWrap.classList.remove('hidden');
  els.ytPlayerFrame.src = video.embedUrl;
}

function renderYoutubeResults(videos) {
  els.ytResults.innerHTML = '';
  if (!videos || videos.length === 0) {
    els.ytResults.innerHTML = '<div class="card empty-state">No videos found.</div>';
    return;
  }
  videos.forEach((v) => {
    const card = document.createElement('div');
    card.className = 'item-card yt-item';
    card.innerHTML = `
      <img class="yt-thumb" src="${esc(v.thumbnail)}" alt="" />
      <div>
        <div><strong>${esc(v.title)}</strong></div>
        <div class="subtitle">${esc(v.channel)} ${v.duration ? '· ' + esc(v.duration) : ''}</div>
      </div>
    `;
    card.addEventListener('click', () => playYoutubeVideo(v));
    els.ytResults.appendChild(card);
  });
}

els.ytSearchForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = els.ytSearchInput.value.trim();
  if (!q) return;
  try {
    const data = await api(`/api/youtube/search?q=${encodeURIComponent(q)}&max=5`);
    renderYoutubeResults(data.videos);
  } catch (err) {
    els.ytResults.innerHTML = `<div class="card empty-state">${esc(err.message)}</div>`;
  }
});

// Calendar Widget
async function loadCalendar() {
  const data = await api('/api/calendar/events');
  els.calendarList.innerHTML = '';
  if (!data.events.length) {
    els.calendarList.innerHTML = '<div class="card empty-state">No scheduled events.</div>';
    return;
  }
  data.events.forEach((ev) => {
    const div = document.createElement('div');
    div.className = 'item-card item-row';
    const dt = new Date(ev.start_time).toLocaleString();
    div.innerHTML = `
      <div>
        <strong>${esc(ev.title)}</strong>
        <div class="subtitle">${esc(dt)} ${ev.location ? '· ' + esc(ev.location) : ''} [${esc(ev.source)}]</div>
      </div>
      ${
        String(ev.id).startsWith('gcal:')
          ? ''
          : `<button class="btn-outline" data-del-ev="${esc(ev.id)}">Remove</button>`
      }
    `;
    div.querySelector('[data-del-ev]')?.addEventListener('click', async () => {
      await api(`/api/calendar/events/${ev.id}`, { method: 'DELETE' });
      loadCalendar();
    });
    els.calendarList.appendChild(div);
  });
}

els.calendarForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/calendar/events', {
    method: 'POST',
    body: JSON.stringify({
      title: els.calTitleInput.value.trim(),
      startTime: new Date(els.calStartInput.value).toISOString(),
      location: els.calLocationInput.value.trim(),
    }),
  });
  els.calTitleInput.value = '';
  els.calLocationInput.value = '';
  companion.triggerCelebrate();
  loadCalendar();
});

// Calls & Contacts Widget
async function loadCalls() {
  const [{ contacts }, { logs }] = await Promise.all([api('/api/calls/contacts'), api('/api/calls/logs')]);

  els.contactsList.innerHTML = contacts.length
    ? contacts
        .map(
          (c) => `
      <div class="item-card item-row">
        <div><strong>${esc(c.name)}</strong> <span class="subtitle">${esc(c.phone)}</span></div>
        <button class="btn-outline" data-call-contact="${esc(c.name)}">Dial</button>
      </div>`,
        )
        .join('')
    : '<div class="card empty-state">No contacts saved yet.</div>';

  els.contactsList.querySelectorAll('[data-call-contact]').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.callRecipientInput.value = btn.dataset.callContact;
    });
  });

  els.callLogsList.innerHTML = logs.length
    ? logs
        .map(
          (l) => `
      <div class="item-card">
        <div class="item-row">
          <strong>${esc(l.contact_name || l.phone)}</strong>
          <span class="pill">${esc(l.provider)} · ${esc(l.status)}</span>
        </div>
        <div class="subtitle">${esc(new Date(l.created_at).toLocaleString())} · <a href="tel:${esc(l.phone)}" style="color:#fca5a5;">Open tel: dialer</a></div>
      </div>`,
        )
        .join('')
    : '<div class="card empty-state">No call history yet.</div>';
}

els.contactForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/calls/contacts', {
    method: 'POST',
    body: JSON.stringify({
      name: els.contactNameInput.value.trim(),
      phone: els.contactPhoneInput.value.trim(),
    }),
  });
  els.contactNameInput.value = '';
  els.contactPhoneInput.value = '';
  loadCalls();
});

els.callForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/calls', {
      method: 'POST',
      body: JSON.stringify({
        recipient: els.callRecipientInput.value.trim(),
        message: els.callMessageInput.value.trim() || undefined,
      }),
    });
    els.callRecipientInput.value = '';
    els.callMessageInput.value = '';
    companion.setEmotion('happy', 2800);
    loadCalls();
  } catch (err) {
    companion.setEmotion('sad', 3500);
    alert(err.message);
  }
});

// Memory Widget
async function loadMemories() {
  const { memories } = await api('/api/memory');
  els.memoryList.innerHTML = memories.length
    ? ''
    : '<div class="card empty-state">No persistent memories stored yet.</div>';

  memories.forEach((m) => {
    const div = document.createElement('div');
    div.className = 'item-card item-row';
    div.innerHTML = `
      <div>
        <span class="tool-tag">${esc(m.category)}</span>
        <div style="margin-top:4px;">${esc(m.content)}</div>
      </div>
      <button class="btn-outline" data-del-mem="${esc(m.id)}">Forget</button>
    `;
    div.querySelector('[data-del-mem]').addEventListener('click', async () => {
      await api(`/api/memory/${m.id}`, { method: 'DELETE' });
      loadMemories();
    });
    els.memoryList.appendChild(div);
  });
}

els.memoryForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/memory', {
    method: 'POST',
    body: JSON.stringify({
      content: els.memoryContentInput.value.trim(),
      category: els.memoryCategoryInput.value,
    }),
  });
  els.memoryContentInput.value = '';
  companion.setEmotion('happy', 2400);
  loadMemories();
});

// Chat & Quick Prompts
els.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = els.chatInput.value.trim();
  if (!text) return;
  els.chatInput.value = '';
  sendToBrain({ text });
});

document.querySelectorAll('.quick-prompts .chip').forEach((chip) => {
  chip.addEventListener('click', () => sendToBrain({ text: chip.dataset.prompt }));
});

els.clearChatBtn.addEventListener('click', async () => {
  stopActiveSpeech();
  await api('/api/brain/history', { method: 'DELETE' });
  loadHistory();
});

// Voice Input (Web Speech API + Wake Word)
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

function startSpeechRecognition(continuousWakeMode = false) {
  stopActiveSpeech();
  if (!SpeechRec) {
    alert('Web Speech Recognition is unavailable in this browser. Use "Audio Clip" to send voice directly to Gemini.');
    return;
  }

  if (recognition) {
    recognition.stop();
    recognition = null;
  }

  recognition = new SpeechRec();
  recognition.lang = 'en-US';
  recognition.continuous = continuousWakeMode;
  recognition.interimResults = false;

  isListening = true;
  els.micBtn.classList.add('active');
  els.micBtnLabel.textContent = continuousWakeMode ? 'Wake Word Active' : 'Listening...';
  setOrbState('LISTENING');

  recognition.onresult = async (event) => {
    const result = event.results[event.results.length - 1];
    if (!result?.isFinal) return;
    let transcript = result[0].transcript.trim();

    if (continuousWakeMode) {
      const match = transcript.match(/^(?:hey\s+)?(?:yuki|ultron)[,\s]*(.*)$/i);
      if (!match) return;
      transcript = match[1].trim() || 'Status report.';
    } else {
      stopSpeechRecognition();
    }

    if (transcript) {
      await sendToBrain({ text: transcript });
    }
  };

  recognition.onerror = () => {
    if (!continuousWakeMode) stopSpeechRecognition();
  };

  recognition.onend = () => {
    if (els.wakeWordToggle.checked) {
      setTimeout(() => startSpeechRecognition(true), 400);
    } else {
      stopSpeechRecognition();
    }
  };

  recognition.start();
}

function stopSpeechRecognition() {
  isListening = false;
  els.micBtn.classList.remove('active');
  els.micBtnLabel.textContent = 'Speak to Yuki';
  if (orbState === 'LISTENING') setOrbState('STANDBY');
  if (recognition) {
    const ref = recognition;
    recognition = null;
    ref.onend = null;
    ref.stop();
  }
}

els.micBtn.addEventListener('click', () => {
  if (isListening) {
    els.wakeWordToggle.checked = false;
    stopSpeechRecognition();
  } else {
    startSpeechRecognition(els.wakeWordToggle.checked);
  }
});

els.wakeWordToggle.addEventListener('change', () => {
  if (els.wakeWordToggle.checked) {
    startSpeechRecognition(true);
  } else {
    stopSpeechRecognition();
  }
});

// Direct Audio Clip Fallback -> Gemini Multimodal
els.recordFallbackBtn.addEventListener('click', async () => {
  if (isRecordingClip && mediaRecorder) {
    mediaRecorder.stop();
    isRecordingClip = false;
    els.recordFallbackBtn.textContent = 'Audio Clip';
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordedChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunks.push(e.data);
    };
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = String(reader.result).split(',')[1];
        sendToBrain({ audioBase64: base64, audioMimeType: blob.type || 'audio/webm' });
      };
      reader.readAsDataURL(blob);
    };
    mediaRecorder.start();
    isRecordingClip = true;
    els.recordFallbackBtn.textContent = 'Stop Clip';
    setOrbState('LISTENING');
  } catch (err) {
    alert(`Microphone access failed: ${err.message}`);
  }
});

// Settings Modal
els.openSettingsBtn.addEventListener('click', () => els.settingsModal.classList.remove('hidden'));
els.closeSettingsBtn.addEventListener('click', () => els.settingsModal.classList.add('hidden'));

els.settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.settingsForm).entries());
  await api('/api/config', { method: 'POST', body: JSON.stringify(payload) });
  els.settingsForm.reset();
  els.settingsModal.classList.add('hidden');
  await loadStatus();
});

// Studio / Revenue & YouTube Creator Controls
async function loadStudio() {
  const [persona, { leads }] = await Promise.all([api('/api/studio/persona'), api('/api/studio/leads')]);
  document.getElementById('personaModeInput').value = persona.mode || 'personal';
  document.getElementById('personaBusinessInput').value = persona.businessName || '';
  document.getElementById('personaNicheInput').value = persona.youtubeNiche || '';
  document.getElementById('personaPriceInput').value = persona.offerPrice || '';
  renderLeads(leads);
}

async function loadLeads() {
  const { leads } = await api('/api/studio/leads');
  renderLeads(leads);
}

function renderLeads(leads) {
  const totalPipeline = leads
    .filter((l) => l.status !== 'lost')
    .reduce((sum, l) => sum + (Number(l.value_usd) || 0), 0);
  const closedWon = leads
    .filter((l) => l.status === 'closed_won')
    .reduce((sum, l) => sum + (Number(l.value_usd) || 0), 0);

  document.getElementById('pipelineSummary').textContent = `$${totalPipeline} pipeline · $${closedWon} won`;
  const listEl = document.getElementById('leadsList');
  if (!leads.length) {
    listEl.innerHTML = '<div class="card empty-state">No prospects logged yet.</div>';
    return;
  }

  listEl.innerHTML = '';
  leads.forEach((lead) => {
    const div = document.createElement('div');
    div.className = 'item-card';
    div.innerHTML = `
      <div class="item-row">
        <div><strong>${esc(lead.name)}</strong> ${lead.business ? `· <span class="subtitle">${esc(lead.business)}</span>` : ''}</div>
        <strong>$${esc(lead.value_usd)}</strong>
      </div>
      <div class="item-row" style="margin-top:6px;">
        <span class="subtitle">${esc(lead.contact || lead.offer)}</span>
        <div style="display:flex;gap:6px;">
          <select data-lead-status="${esc(lead.id)}" style="padding:4px 6px;font-size:0.78rem;">
            ${['new', 'contacted', 'demo_booked', 'closed_won', 'lost']
              .map((st) => `<option value="${st}" ${lead.status === st ? 'selected' : ''}>${st}</option>`)
              .join('')}
          </select>
          <button class="btn-outline" data-del-lead="${esc(lead.id)}" style="padding:4px 8px;">×</button>
        </div>
      </div>
    `;
    div.querySelector('[data-lead-status]').addEventListener('change', async (e) => {
      await api(`/api/studio/leads/${lead.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: e.target.value }),
      });
      loadLeads();
    });
    div.querySelector('[data-del-lead]').addEventListener('click', async () => {
      await api(`/api/studio/leads/${lead.id}`, { method: 'DELETE' });
      loadLeads();
    });
    listEl.appendChild(div);
  });
}

document.getElementById('personaForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/studio/persona', {
    method: 'POST',
    body: JSON.stringify({
      mode: document.getElementById('personaModeInput').value,
      businessName: document.getElementById('personaBusinessInput').value.trim(),
      youtubeNiche: document.getElementById('personaNicheInput').value.trim(),
      services: document.getElementById('personaNicheInput').value.trim(),
      offerPrice: document.getElementById('personaPriceInput').value.trim(),
    }),
  });
  appendMessage('assistant', `Mode updated to ${document.getElementById('personaModeInput').value}.`);
});

document.getElementById('lintPackageForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await api('/api/studio/lint-package', {
    method: 'POST',
    body: JSON.stringify({
      title: document.getElementById('pkgTitleInput').value,
      thumbnailText: document.getElementById('pkgThumbInput').value,
    }),
  });
  document.getElementById('lintResult').textContent = res.passed
    ? `Score ${res.score}/100 — Clean pairing (${res.titleLength} chars).`
    : `Score ${res.score}/100 — ${res.issues.join(' ')}`;
});

document.getElementById('downloadVoiceoverBtn').addEventListener('click', async () => {
  const text = document.getElementById('voiceoverScriptInput').value.trim();
  if (!text) return alert('Paste a script first.');
  const res = await fetch('/api/voice/speak?download=1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    return alert(err.error || 'Add ELEVENLABS_API_KEY in Settings / Keys to export MP3 voiceovers.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ultron-voiceover.mp3';
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('leadForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/studio/leads', {
    method: 'POST',
    body: JSON.stringify({
      name: document.getElementById('leadNameInput').value.trim(),
      business: document.getElementById('leadBusinessInput').value.trim(),
      contact: document.getElementById('leadContactInput').value.trim(),
      valueUsd: Number(document.getElementById('leadValueInput').value || 500),
    }),
  });
  document.getElementById('leadNameInput').value = '';
  document.getElementById('leadBusinessInput').value = '';
  document.getElementById('leadContactInput').value = '';
  loadLeads();
});

// Autonomous YouTube Auto-Pilot Controls
let channelsCache = [];
let customPanelDataUrls = [];

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

function updateCustomImageBadge() {
  const urls = (document.getElementById('apCustomImageUrls')?.value || '')
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const total = customPanelDataUrls.length + urls.length;
  const el = document.getElementById('apCustomImgCount');
  if (el) el.textContent = `${total} custom panel image${total === 1 ? '' : 's'} (blank = auto art)`;
}

document.getElementById('apCustomImagesFile')?.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []).slice(0, 8);
  customPanelDataUrls = await Promise.all(files.map(readFileAsDataUrl));
  updateCustomImageBadge();
});

document.getElementById('apCustomImageUrls')?.addEventListener('input', updateCustomImageBadge);

document.getElementById('apClearCustomImagesBtn')?.addEventListener('click', () => {
  customPanelDataUrls = [];
  const fileEl = document.getElementById('apCustomImagesFile');
  const urlEl = document.getElementById('apCustomImageUrls');
  if (fileEl) fileEl.value = '';
  if (urlEl) urlEl.value = '';
  updateCustomImageBadge();
});

function applyChannelPreset(channelId) {
  const ch = channelsCache.find((c) => Number(c.id) === Number(channelId));
  if (!ch) return;
  document.getElementById('apCategoryInput').value = ch.category || 'all';
  document.getElementById('apRegionInput').value = ch.region_code || 'IN';
  document.getElementById('apFormatInput').value = ch.format || 'shorts';
  document.getElementById('apLanguageInput').value = ch.language || 'hi';
  document.getElementById('apVoiceGenderInput').value = ch.voice_gender || 'male';
  document.getElementById('apVisualStyleInput').value = ch.visual_style || 'cyber';
}

async function loadAutoPilot() {
  const [{ channels }, sched, { jobs }] = await Promise.all([
    api('/api/autopilot/channels'),
    api('/api/autopilot/schedule'),
    api('/api/autopilot/jobs'),
  ]);
  channelsCache = channels || [];

  const chanSelect = document.getElementById('apChannelInput');
  const prevId = chanSelect.value;
  chanSelect.innerHTML = channelsCache
    .map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.category)})</option>`)
    .join('');
  if (prevId && channelsCache.some((c) => String(c.id) === prevId)) {
    chanSelect.value = prevId;
  } else if (channelsCache.length) {
    chanSelect.value = String(channelsCache[0].id);
    applyChannelPreset(channelsCache[0].id);
  }

  const oauthPill = document.getElementById('autopilotOauthPill');
  oauthPill.textContent = sched.oauthConfigured ? '● OAuth Upload Ready' : '◐ Needs Google OAuth';
  oauthPill.className = sched.oauthConfigured ? 'pill live' : 'pill fallback';

  document.getElementById('apScheduleEnabled').checked = Boolean(sched.enabled);
  document.getElementById('apIntervalHours').value = String(sched.intervalHours || 12);

  const jobsEl = document.getElementById('autopilotJobsList');
  if (!jobs.length) {
    jobsEl.innerHTML = '<div class="card empty-state">No automated videos created yet. Pick Channel 1 or Channel 2 (Faceless Manga) and click "Create Video Now".</div>';
    return;
  }

  jobsEl.innerHTML = '';
  jobs.forEach((job) => {
    const div = document.createElement('div');
    div.className = 'item-card stack-form';
    div.innerHTML = `
      <div class="item-row">
        <div>
          <strong>${esc(job.title)}</strong>
          <div class="subtitle">${esc(job.channelName || 'Channel')} · ${esc(job.category)} · ${esc(job.visual_style || 'cyber')} · ${esc(job.voice_provider || 'n/a')} · ${esc(job.status)}</div>
        </div>
        <button class="btn-outline" data-del-job="${esc(job.id)}" style="padding:4px 8px;">×</button>
      </div>
      ${
        job.hasVideo
          ? `<video controls preload="metadata" poster="${esc(job.thumbnailUrl)}" style="width:100%;max-height:220px;border-radius:8px;background:#000;" src="${esc(job.videoStreamUrl)}"></video>`
          : ''
      }
      <div class="item-row">
        ${
          job.status === 'queued' || job.status === 'rendering'
            ? `<button class="btn-outline" data-cancel-job="${esc(job.id)}">Cancel Job</button>`
            : job.youtube_url
              ? `<a href="${esc(job.youtube_url)}" target="_blank" rel="noopener" style="color:#86efac;">Published on YouTube ↗</a>`
              : `<button class="btn-primary" data-pub-job="${esc(job.id)}">Upload &amp; Publish to YouTube</button>`
        }
        ${job.hasVideo ? `<a href="${esc(job.videoStreamUrl)}" download="yuki-video-${esc(job.id)}.mp4" class="btn-outline" style="text-decoration:none;">Download MP4</a>` : ''}
      </div>
      ${job.error_message ? `<div class="subtitle neg">${esc(job.error_message)}</div>` : ''}
    `;

    div.querySelector('[data-cancel-job]')?.addEventListener('click', async () => {
      await api(`/api/autopilot/jobs/${job.id}/cancel`, { method: 'POST' });
      loadAutoPilot();
    });

    div.querySelector('[data-del-job]')?.addEventListener('click', async () => {
      try {
        await api(`/api/autopilot/jobs/${job.id}`, { method: 'DELETE' });
        loadAutoPilot();
      } catch (err) {
        alert(err.message);
      }
    });

    div.querySelector('[data-pub-job]')?.addEventListener('click', async (e) => {
      const privacyStatus = document.getElementById('apPrivacyInput').value;
      const confirmed =
        privacyStatus !== 'public' ||
        window.confirm(`Publish "${job.title}" publicly to YouTube right now?`);
      if (!confirmed) return;

      const btn = e.target;
      btn.disabled = true;
      btn.textContent = 'Uploading...';
      try {
        await api(`/api/autopilot/jobs/${job.id}/publish`, {
          method: 'POST',
          timeoutMs: 600_000,
          body: JSON.stringify({ privacyStatus, confirmed }),
        });
        await loadAutoPilot();
      } catch (err) {
        alert(err.message);
        await loadAutoPilot();
      }
    });

    jobsEl.appendChild(div);
  });
}

document.getElementById('scanTrendingBtn').addEventListener('click', async () => {
  const statusEl = document.getElementById('autopilotStatusText');
  const listEl = document.getElementById('trendingList');
  statusEl.textContent = 'Scanning YouTube for trending videos...';
  try {
    const category = document.getElementById('apCategoryInput').value;
    const regionCode = document.getElementById('apRegionInput').value;
    const topic = document.getElementById('apTopicInput').value.trim();
    const data = await api(
      `/api/autopilot/trending?category=${encodeURIComponent(category)}&regionCode=${encodeURIComponent(regionCode)}&topic=${encodeURIComponent(topic)}`,
    );
    statusEl.textContent = `Found ${data.videos.length} trending videos (${data.provider}).`;
    listEl.innerHTML = '';
    data.videos.slice(0, 6).forEach((v) => {
      const row = document.createElement('div');
      row.className = 'item-card item-row';
      row.innerHTML = `
        <div style="min-width:0;">
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><strong>${esc(v.title)}</strong></div>
          <div class="subtitle">${esc(v.channel)} ${v.views ? '· ' + esc(v.views) : ''}</div>
        </div>
        <button type="button" class="btn-outline" style="flex-shrink:0;">Use Topic</button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        document.getElementById('apTopicInput').value = v.title;
      });
      listEl.appendChild(row);
    });
  } catch (err) {
    statusEl.textContent = err.message;
  }
});

document.getElementById('apChannelInput').addEventListener('change', (e) => {
  applyChannelPreset(e.target.value);
});

document.getElementById('newChannelForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await api('/api/autopilot/channels', {
    method: 'POST',
    body: JSON.stringify({
      name: document.getElementById('newChanName').value.trim(),
      category: document.getElementById('newChanCategory').value,
      visualStyle: document.getElementById('newChanStyle').value,
      language: document.getElementById('newChanLang').value,
      youtubeRefreshToken: document.getElementById('newChanToken').value.trim(),
    }),
  });
  document.getElementById('newChannelForm').reset();
  await loadAutoPilot();
  document.getElementById('apChannelInput').value = String(res.channel.id);
  applyChannelPreset(res.channel.id);
});

document.getElementById('autopilotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById('autopilotStatusText');
  const runBtn = document.getElementById('runAutopilotBtn');
  const customStory = document.getElementById('apCustomStoryInput')?.value.trim() || '';
  const exactStory = Boolean(document.getElementById('apExactStoryInput')?.checked);
  const urlImages = (document.getElementById('apCustomImageUrls')?.value || '')
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const customImages = [...customPanelDataUrls, ...urlImages].slice(0, 8);

  const privacyStatus = document.getElementById('apPrivacyInput').value;
  const autoPublish = document.getElementById('apAutoPublishInput').checked;
  const confirmed =
    !(autoPublish && privacyStatus === 'public') ||
    window.confirm('Auto-Publish with Public visibility is enabled. Confirm publishing this video publicly when finished?');
  if (!confirmed) return;

  runBtn.disabled = true;
  runBtn.textContent = 'Rendering...';
  companion.setEmotion('thinking');
  statusEl.textContent = customStory
    ? 'Turning your story into multi-panel scenes, synthesizing voice, and rendering full-screen MP4...'
    : 'Discovering trend, writing script, synthesizing voice, and rendering MP4...';
  try {
    const res = await api('/api/autopilot/run', {
      method: 'POST',
      timeoutMs: 600_000,
      body: JSON.stringify({
        channelId: Number(document.getElementById('apChannelInput').value || 1),
        category: document.getElementById('apCategoryInput').value,
        regionCode: document.getElementById('apRegionInput').value,
        format: document.getElementById('apFormatInput').value,
        language: document.getElementById('apLanguageInput').value,
        voiceGender: document.getElementById('apVoiceGenderInput').value,
        visualStyle: document.getElementById('apVisualStyleInput').value,
        customTopic: document.getElementById('apTopicInput').value.trim(),
        customStory,
        exactStory,
        customImages,
        privacyStatus,
        autoPublish,
        confirmed,
      }),
    });
    statusEl.textContent = `Created "${res.job.title}" (${res.job.status}).`;
    companion.triggerCelebrate();
    await loadAutoPilot();
  } catch (err) {
    statusEl.textContent = `Auto-Pilot error: ${err.message}`;
    companion.setEmotion('sad', 4000);
  } finally {
    runBtn.disabled = false;
    runBtn.textContent = 'Create Video Now';
  }
});

document.getElementById('apScheduleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await api('/api/autopilot/schedule', {
    method: 'POST',
    body: JSON.stringify({
      enabled: document.getElementById('apScheduleEnabled').checked,
      intervalHours: Number(document.getElementById('apIntervalHours').value || 12),
      channelId: Number(document.getElementById('apChannelInput').value || 1),
      category: document.getElementById('apCategoryInput').value,
      regionCode: document.getElementById('apRegionInput').value,
      format: document.getElementById('apFormatInput').value,
      language: document.getElementById('apLanguageInput').value,
      voiceGender: document.getElementById('apVoiceGenderInput').value,
      visualStyle: document.getElementById('apVisualStyleInput').value,
      privacyStatus: document.getElementById('apPrivacyInput').value,
      autoPublish: document.getElementById('apAutoPublishInput').checked,
    }),
  });
  document.getElementById('autopilotStatusText').textContent = res.enabled
    ? `Auto-schedule active every ${res.intervalHours}h (next run: ${new Date(res.nextRunAt).toLocaleString()}).`
    : 'Auto-schedule paused.';
});

// Initialize HUD
(async function init() {
  await Promise.all([loadStatus(), loadHistory(), loadCalendar(), loadCalls(), loadMemories(), loadStudio(), loadAutoPilot()]);
  companion.triggerGreeting();
})();
