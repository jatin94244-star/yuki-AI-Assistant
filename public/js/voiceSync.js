/**
 * Real-time Voice & Lip-Sync Analyzer for ElevenLabs MP3 playback and Web Speech API fallback.
 * Computes smooth jaw opening, vowel width, and inter-sentence pause envelopes.
 */
export class VoiceSyncEngine {
  constructor() {
    this.audioCtx = null;
    this.analyser = null;
    this.dataArray = null;
    this.sourceMap = new WeakMap();
    this.activeElement = null;
    this.isSpeaking = false;
    this.syntheticMode = false;
    this.syntheticText = '';
    this.syntheticStart = 0;
    this.smoothedOpen = 0;
    this.smoothedWidth = 1;
    this.listeners = new Set();
  }

  onLevel(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  _ensureContext() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      this.audioCtx = new Ctx();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.65;
      this.analyser.connect(this.audioCtx.destination);
      this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  /**
   * Attaches an HTMLAudioElement (e.g. ElevenLabs MP3 stream) for real-time amplitude & band lip-sync.
   */
  attachAudioElement(audioEl) {
    this.activeElement = audioEl;
    this.syntheticMode = false;
    this.isSpeaking = Boolean(audioEl);
    const ctx = this._ensureContext();
    if (!ctx || !audioEl) return;

    try {
      if (!this.sourceMap.has(audioEl)) {
        const src = ctx.createMediaElementSource(audioEl);
        src.connect(this.analyser);
        this.sourceMap.set(audioEl, src);
      }
    } catch {
      // Fallback gracefully to synthetic envelope if CORS/media source fails
      this.syntheticMode = true;
      this.syntheticStart = performance.now();
    }
  }

  /**
   * Starts phoneme-paced synthetic amplitude envelope when using browser SpeechSynthesis.
   */
  startSyntheticSpeech(text = '') {
    this.activeElement = null;
    this.syntheticMode = true;
    this.syntheticText = String(text || '');
    this.syntheticStart = performance.now();
    this.isSpeaking = true;
  }

  stop() {
    this.isSpeaking = false;
    this.syntheticMode = false;
    this.activeElement = null;
    this.smoothedOpen = 0;
    this.smoothedWidth = 1;
  }

  /**
   * Samples current mouth open [0..1], vowel width [0.75..1.25], and RMS energy [0..1].
   */
  sample(now = performance.now()) {
    let targetOpen = 0;
    let targetWidth = 1;

    if (this.isSpeaking && this.analyser && this.activeElement && !this.syntheticMode && !this.activeElement.paused) {
      this.analyser.getByteFrequencyData(this.dataArray);
      let lowSum = 0;
      let midSum = 0;
      let highSum = 0;
      const len = this.dataArray.length;
      for (let i = 1; i < len; i++) {
        const v = this.dataArray[i] / 255;
        if (i < 10) lowSum += v;
        else if (i < 28) midSum += v;
        else highSum += v;
      }
      const lowAvg = lowSum / 9;
      const midAvg = midSum / 18;
      const highAvg = highSum / Math.max(1, len - 28);
      const energy = Math.min(1, lowAvg * 0.45 + midAvg * 0.85 + highAvg * 0.3);
      // Gate silence cleanly for natural pauses between sentences
      targetOpen = energy > 0.045 ? Math.min(1, Math.pow(energy * 1.45, 0.9)) : 0;
      targetWidth = 0.86 + Math.min(0.32, highAvg * 0.55) - Math.min(0.14, lowAvg * 0.25);
    } else if (this.isSpeaking && this.syntheticMode) {
      const t = (now - this.syntheticStart) * 0.001;
      // Natural syllable cadence + periodic inter-clause breath pauses
      const clauseGate = Math.sin(t * 1.45) > -0.62 ? 1 : 0.06;
      const syllable = Math.abs(Math.sin(t * 11.2) * Math.cos(t * 4.7));
      targetOpen = clauseGate * (0.14 + syllable * 0.62);
      targetWidth = 0.92 + Math.sin(t * 6.3) * 0.14;
    }

    const alpha = targetOpen > this.smoothedOpen ? 0.42 : 0.24;
    this.smoothedOpen += (targetOpen - this.smoothedOpen) * alpha;
    this.smoothedWidth += (targetWidth - this.smoothedWidth) * 0.25;

    const frame = {
      isSpeaking: this.isSpeaking,
      mouthOpen: this.smoothedOpen,
      mouthWidth: this.smoothedWidth,
    };
    this.listeners.forEach((cb) => cb(frame));
    return frame;
  }

  dispose() {
    this.stop();
    this.listeners.clear();
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
      this.analyser = null;
      this.dataArray = null;
    }
  }
}
