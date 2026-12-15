let playbackCtx: AudioContext | null = null;
let activeSource: AudioBufferSourceNode | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;
let activeTtsAbort: AbortController | null = null;

const MAX_CACHE_ENTRIES = 24;
const ttsWavCache = new Map<string, string>();
const PERSISTENT_CACHE_NAME = 'denzel-brummie-tts-v1';

export type DenzelTtsFailureReason =
  | 'quota_exceeded'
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
      // Play a 1-sample silent buffer inside the synchronous user tap to unlock WebAudio on iOS Safari
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore WebAudio unlock error
    }
  }
}

export function stopDenzelSpeech(): void {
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
      activeHtmlAudio.pause();
      activeHtmlAudio.src = '';
    } catch {
      // ignore
    }
    activeHtmlAudio = null;
  }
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

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const clean = base64.replace(/^data:[^;]+;base64,/i, '').trim();
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function playWavBase64(base64: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  setIosAudioSessionType('playback');

  const ctx = getPlaybackAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const arr = base64ToArrayBuffer(base64);
      const audioBuffer = await ctx.decodeAudioData(arr);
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
    const audio = new Audio(`data:audio/wav;base64,${base64}`);
    audio.volume = 1;
    activeHtmlAudio = audio;
    audio.onended = () => {
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
    };
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

export async function playDenzelSpeech(
  rawText: string,
  options: { allowApi?: boolean } = {}
): Promise<DenzelSpeechResult> {
  if (typeof window === 'undefined') return { ok: false, reason: 'tts_error' };
  const clean = rawText
    .replace(/[*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
  if (!clean) return { ok: false, reason: 'tts_error' };

  const allowApi = options.allowApi !== false;

  stopDenzelSpeech();
  setIosAudioSessionType('playback');

  const cacheKey = `brummie-fenrir-v2:${clean.toLowerCase()}`;
  const cachedBase64 = ttsWavCache.get(cacheKey);
  if (cachedBase64) {
    const played = await playWavBase64(cachedBase64);
    if (played) return { ok: true };
  }

  const persistentBase64 = await readPersistentWavCache(cacheKey);
  if (persistentBase64) {
    rememberMemoryWav(cacheKey, persistentBase64);
    const played = await playWavBase64(persistentBase64);
    if (played) return { ok: true };
  }

  if (!allowApi) {
    return { ok: false, reason: 'tts_error' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, reason: 'offline' };
  }

  const controller = new AbortController();
  activeTtsAbort = controller;
  const timeoutId = window.setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch('/api/assistant/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ text: clean }),
    });
    if (controller.signal.aborted) return { ok: false, reason: 'aborted' };

    const data = (await res.json().catch(() => ({}))) as {
      audioBase64?: string | null;
      reason?: DenzelTtsFailureReason | null;
    };
    if (controller.signal.aborted) return { ok: false, reason: 'aborted' };

    if (res.ok && typeof data.audioBase64 === 'string' && data.audioBase64.length > 64) {
      rememberMemoryWav(cacheKey, data.audioBase64);
      void writePersistentWavCache(cacheKey, data.audioBase64);
      const played = await playWavBase64(data.audioBase64);
      return played ? { ok: true } : { ok: false, reason: 'tts_error' };
    }

    return {
      ok: false,
      reason: data.reason || 'tts_error',
    };
  } catch {
    if (controller.signal.aborted) return { ok: false, reason: 'aborted' };
    return { ok: false, reason: 'tts_error' };
  } finally {
    window.clearTimeout(timeoutId);
    if (activeTtsAbort === controller) {
      activeTtsAbort = null;
    }
  }
}
