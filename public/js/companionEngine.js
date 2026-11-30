import { inferExpressionFromText } from './companionConfig.js';
import { VoiceSyncEngine } from './voiceSync.js';
import { CompanionScene } from './companionScene.js';

/**
 * Coordinates application events, ElevenLabs/SpeechSynthesis lip-sync,
 * and facial emotion transitions for the 3D Anime AI Companion.
 */
export function createCompanionEngine({ container, onStateChange, onRendererStatus }) {
  const voiceSync = new VoiceSyncEngine();
  const lowPowerSaved = localStorage.getItem('ultron_perf_mode') === 'eco';
  let resetTimer = null;

  const scene = new CompanionScene({
    container,
    voiceSync,
    lowPower: lowPowerSaved,
    onModeChange: (mode, preset) => {
      onStateChange?.(mode, preset);
    },
    onRendererStatus,
  });

  function clearResetTimer() {
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  }

  function setEmotion(mode, autoResetMs = 0) {
    clearResetTimer();
    scene.setMode(mode);
    if (autoResetMs > 0) {
      resetTimer = setTimeout(() => {
        if (!voiceSync.isSpeaking) {
          scene.setMode('neutral');
        }
      }, autoResetMs);
    }
  }

  function reactToUserInput(text) {
    const clean = String(text || '').trim().toLowerCase();
    if (/^(hello|hi|hey|yo|namaste|good morning|good evening)\b/.test(clean)) {
      scene.triggerGreeting();
      return;
    }
    if (/\b(wow|omg|breaking|shocking|wtf)\b/.test(clean)) {
      setEmotion('surprised', 2500);
      return;
    }
    setEmotion('thinking');
  }

  function reactToReply(replyText, toolCalls = [], willSpeak = true) {
    const inferred = inferExpressionFromText(replyText, toolCalls?.length ? 'excited' : 'happy');
    if (inferred === 'excited') {
      scene.triggerCelebrate();
    } else if (inferred === 'happy' && /^(hello|hi|hey|namaste|welcome|yuki online|ultron online)/i.test(String(replyText || '').trim())) {
      scene.triggerGreeting();
    } else {
      setEmotion(inferred, willSpeak ? 0 : 4500);
    }
    return inferred;
  }

  function bindAudioElement(audioEl, postEmotion = 'happy') {
    clearResetTimer();
    voiceSync.attachAudioElement(audioEl);
    scene.setMode('speaking');
    return () => {
      voiceSync.stop();
      setEmotion(postEmotion, 2800);
    };
  }

  function startSyntheticSpeech(text, postEmotion = 'happy') {
    clearResetTimer();
    voiceSync.startSyntheticSpeech(text);
    scene.setMode('speaking');
    return () => {
      voiceSync.stop();
      setEmotion(postEmotion, 2800);
    };
  }

  function stopSpeech() {
    voiceSync.stop();
    setEmotion('neutral');
  }

  function setPerformanceMode(ecoMode) {
    localStorage.setItem('ultron_perf_mode', ecoMode ? 'eco' : 'high');
    scene.setPerformanceMode(ecoMode);
  }

  return {
    setEmotion,
    triggerGreeting: () => {
      clearResetTimer();
      scene.triggerGreeting();
      resetTimer = setTimeout(() => {
        if (!voiceSync.isSpeaking) scene.setMode('neutral');
      }, 3000);
    },
    triggerCelebrate: () => {
      clearResetTimer();
      scene.triggerCelebrate();
      resetTimer = setTimeout(() => {
        if (!voiceSync.isSpeaking) scene.setMode('neutral');
      }, 3200);
    },
    reactToUserInput,
    reactToReply,
    bindAudioElement,
    startSyntheticSpeech,
    stopSpeech,
    setPerformanceMode,
    isLowPower: () => scene.lowPower,
    loadCustomVrmFile: (file) => scene.loadVrmFile(file),
    resetBuiltInAvatar: () => scene.resetBuiltInAvatar(),
    dispose: () => {
      clearResetTimer();
      voiceSync.dispose();
      scene.dispose();
    },
  };
}
