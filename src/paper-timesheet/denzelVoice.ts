let playbackCtx: AudioContext | null = null;
let activeSource: AudioBufferSourceNode | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;
let activeAudioObjectUrl: string | null = null;
let activeTtsAbort: AbortController | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeSessionId = 0;

const MAX_CACHE_ENTRIES = 32;
const ttsWavCache = new Map<string, string>();
const PERSISTENT_CACHE_NAME = 'denzel-brummie-tts-v3';

export type DenzelTtsFailureReason =
  | 'quota_exceeded'
  | 'groq_terms_required'
  | 'missing_key'
  | 'offline'
  | 'tts_error'
  | 'aborted';

export interface DenzelSpeechResult {
  ok: boolean;
  reason?: DenzelTtsFailureReason;
}

export function setIosAudioSessionType(type: 'playback' | 'play-and-record' | 'auto'): void {
  if (typeof navigator === 'undefined') return;
  try {
    const nav = navigator as unknown as { audioSession?: { type: string } };
    if (nav.audioSession && nav.audioSession.type !== type) {
      nav.audioSession.type = type;
    }
  } catch {
    // ignore unsupported AudioSession API
  }
}

function getPlaybackAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!playbackCtx || playbackCtx.state === 'closed') {
      playbackCtx = new AudioCtx();
    }
    return playbackCtx;
  } catch {
    return null;
  }
}

export function unlockDenzelPlaybackAudio(): void {
  if (typeof window === 'undefined') return;
  setIosAudioSessionType('playback');

  const ctx = getPlaybackAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          // ignore before user gesture
        });
      }
      // Play a 1-sample silent buffer synchronously inside user tap so iOS Safari unlocks playback
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore WebAudio unlock error
    }
  }

  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.getVoices();
    } catch {
      // ignore
    }
  }
}

export function stopDenzelSpeech(): void {
  activeSessionId += 1;
  if (activeTtsAbort) {
    activeTtsAbort.abort();
    activeTtsAbort = null;
  }
  if (activeSource) {
    try {
      activeSource.onended = null;
      activeSource.stop();
      activeSource.disconnect();
    } catch {
      // ignore
    }
    activeSource = null;
  }
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.onended = null;
      activeHtmlAudio.pause();
      activeHtmlAudio.src = '';
    } catch {
      // ignore
    }
    activeHtmlAudio = null;
  }
  if (activeAudioObjectUrl) {
    try {
      URL.revokeObjectURL(activeAudioObjectUrl);
    } catch {
      // ignore
    }
    activeAudioObjectUrl = null;
  }
  activeUtterance = null;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending) {
        synth.cancel();
      }
    } catch {
      // ignore
    }
  }
}

function hashTextKey(text: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h1 ^= text.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(36);
}

async function readPersistentWavCache(cacheKey: string): Promise<string | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(PERSISTENT_CACHE_NAME);
    const reqUrl = `${window.location.origin}/__denzel_tts__/${hashTextKey(cacheKey)}`;
    const matched = await cache.match(reqUrl);
    if (!matched) return null;
    const base64 = await matched.text();
    return base64.length > 64 ? base64 : null;
  } catch {
    return null;
  }
}

async function writePersistentWavCache(cacheKey: string, base64: string): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await window.caches.open(PERSISTENT_CACHE_NAME);
    const reqUrl = `${window.location.origin}/__denzel_tts__/${hashTextKey(cacheKey)}`;
    await cache.put(
      reqUrl,
      new Response(base64, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function rememberMemoryWav(cacheKey: string, base64: string): void {
  if (ttsWavCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = ttsWavCache.keys().next().value;
    if (typeof oldestKey === 'string') ttsWavCache.delete(oldestKey);
  }
  ttsWavCache.set(cacheKey, base64);
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const clean = base64.replace(/^data:[^;]+;base64,/i, '').trim();
  const binary = atob(clean);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function playWavBase64(base64: string, sessionId: number): Promise<boolean> {
  if (typeof window === 'undefined' || sessionId !== activeSessionId) return false;
  setIosAudioSessionType('playback');

  const bytes = base64ToUint8Array(base64);

  const ctx = getPlaybackAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const bufferCopy = bytes.buffer.slice(0);
      const audioBuffer = await ctx.decodeAudioData(bufferCopy);
      if (sessionId !== activeSessionId) return false;
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      activeSource = source;
      source.onended = () => {
        if (activeSource === source) activeSource = null;
      };
      source.start(0);
      return true;
    } catch {
      // fall through to HTMLAudioElement playback
    }
  }

  try {
    if (sessionId !== activeSessionId) return false;
    const blob = new Blob([bytes], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    activeAudioObjectUrl = url;
    const audio = new Audio(url);
    audio.volume = 1;
    activeHtmlAudio = audio;
    const cleanupUrl = () => {
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
      if (activeAudioObjectUrl === url) {
        URL.revokeObjectURL(url);
        activeAudioObjectUrl = null;
      }
    };
    audio.onended = cleanupUrl;
    audio.onerror = cleanupUrl;
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

function tryBrowserSpeechFallback(cleanText: string, sessionId: number): Promise<boolean> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve(false);
  }
  if (sessionId !== activeSessionId) return Promise.resolve(false);

  return new Promise((resolve) => {
    try {
      const synth = window.speechSynthesis;
      if (synth.paused) synth.resume();
      if (synth.speaking || synth.pending) synth.cancel();

      const utter = new SpeechSynthesisUtterance(cleanText);
      utter.lang = 'en-GB';
      utter.rate = 1.03;
      utter.pitch = 0.9;
      utter.volume = 1;

      const voices = synth.getVoices();
      const maleUk = voices.find(
        (v) =>
          v.localService !== false &&
          /^en[-_]gb/i.test(v.lang || '') &&
          /(daniel|arthur|oliver|ryan|george|thomas|male|gbd)/i.test(`${v.name} ${v.voiceURI}`)
      );
      if (maleUk) utter.voice = maleUk;

      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(ok);
      };

      const timer = window.setTimeout(() => {
        finish(synth.speaking);
      }, 650);

      utter.onstart = () => finish(true);
      utter.onerror = () => finish(false);
      utter.onend = () => {
        if (activeUtterance === utter) activeUtterance = null;
        finish(true);
      };

      activeUtterance = utter;
      synth.speak(utter);
    } catch {
      resolve(false);
    }
  });
}

export async function playDenzelSpeech(rawText: string): Promise<DenzelSpeechResult> {
  if (typeof window === 'undefined') return { ok: false, reason: 'tts_error' };
  const clean = rawText
    .replace(/[*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
  if (!clean) return { ok: false, reason: 'tts_error' };

  stopDenzelSpeech();
  const sessionId = activeSessionId;
  setIosAudioSessionType('playback');

  const cacheKey = `denzel-tts-v3:${clean.toLowerCase()}`;
  const cachedBase64 = ttsWavCache.get(cacheKey);
  if (cachedBase64) {
    const played = await playWavBase64(cachedBase64, sessionId);
    if (played) return { ok: true };
  }

  const persistentBase64 = await readPersistentWavCache(cacheKey);
  if (persistentBase64) {
    rememberMemoryWav(cacheKey, persistentBase64);
    const played = await playWavBase64(persistentBase64, sessionId);
    if (played) return { ok: true };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const spokeLocal = await tryBrowserSpeechFallback(clean, sessionId);
    return spokeLocal ? { ok: true } : { ok: false, reason: 'offline' };
  }

  const controller = new AbortController();
  activeTtsAbort = controller;
  const timeoutId = window.setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch('/api/assistant/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ text: clean }),
    });
    if (controller.signal.aborted || sessionId !== activeSessionId) {
      return { ok: false, reason: 'aborted' };
    }

    const data = (await res.json().catch(() => ({}))) as {
      audioBase64?: string | null;
      reason?: DenzelTtsFailureReason | null;
    };
    if (controller.signal.aborted || sessionId !== activeSessionId) {
      return { ok: false, reason: 'aborted' };
    }

    if (res.ok && typeof data.audioBase64 === 'string' && data.audioBase64.length > 64) {
      rememberMemoryWav(cacheKey, data.audioBase64);
      void writePersistentWavCache(cacheKey, data.audioBase64);
      const played = await playWavBase64(data.audioBase64, sessionId);
      if (played) return { ok: true };
    }

    const spokeLocal = await tryBrowserSpeechFallback(clean, sessionId);
    if (spokeLocal) return { ok: true };

    return {
      ok: false,
      reason: data.reason || 'tts_error',
    };
  } catch {
    if (controller.signal.aborted || sessionId !== activeSessionId) {
      return { ok: false, reason: 'aborted' };
    }
    const spokeLocal = await tryBrowserSpeechFallback(clean, sessionId);
    return spokeLocal ? { ok: true } : { ok: false, reason: 'tts_error' };
  } finally {
    window.clearTimeout(timeoutId);
    if (activeTtsAbort === controller) {
      activeTtsAbort = null;
    }
  }
}
