let playbackCtx: AudioContext | null = null;
let activeSource: AudioBufferSourceNode | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;
let activeTtsAbort: AbortController | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let browserDelayTimer: number | null = null;

const MAX_CACHE_ENTRIES = 12;
const ttsWavCache = new Map<string, string>();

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

  if ('speechSynthesis' in window) {
    try {
      const synth = window.speechSynthesis;
      synth.resume();
      synth.getVoices();
    } catch {
      // ignore speechSynthesis pre-warm error
    }
  }
}

export function stopDenzelSpeech(): void {
  if (activeTtsAbort) {
    activeTtsAbort.abort();
    activeTtsAbort = null;
  }
  if (browserDelayTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(browserDelayTimer);
    browserDelayTimer = null;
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

const FEMALE_VOICE_RE =
  /\b(female|woman|girl|karen|samantha|martha|kate|serena|susan|moira|libby|sonia|hazel|fiona|tessa|victoria|zira|ava|allison|catherine|stephanie|amelie|alice|emma|amy|joanna|salli|kimberly|kendra|ivy|nicole|raveena|aditi)\b|gba|gbc|sfg|tpf/i;

const EXPLICIT_MALE_UK_RE =
  /gbb|gbd|rjs|\b(male|daniel|arthur|oliver|george|ryan|jamie|alfie|brian|russell|harry|charlie)\b/i;

function pickBestMaleVoice(voices: SpeechSynthesisVoice[]): {
  voice: SpeechSynthesisVoice | null;
  isKnownMale: boolean;
} {
  if (!voices.length) return { voice: null, isKnownMale: false };

  const nonFemale = voices.filter(
    (v) => !FEMALE_VOICE_RE.test(`${v.name} ${v.voiceURI}`)
  );

  const maleUkLocal = nonFemale.find(
    (v) => v.localService && /^en[-_]GB/i.test(v.lang) && EXPLICIT_MALE_UK_RE.test(`${v.name} ${v.voiceURI}`)
  );
  if (maleUkLocal) return { voice: maleUkLocal, isKnownMale: true };

  const maleUkAny = nonFemale.find(
    (v) => /^en[-_]GB/i.test(v.lang) && EXPLICIT_MALE_UK_RE.test(`${v.name} ${v.voiceURI}`)
  );
  if (maleUkAny) return { voice: maleUkAny, isKnownMale: true };

  const maleEnAny = nonFemale.find(
    (v) => /^en/i.test(v.lang) && EXPLICIT_MALE_UK_RE.test(`${v.name} ${v.voiceURI}`)
  );
  if (maleEnAny) return { voice: maleEnAny, isKnownMale: true };

  const ukNonFemale =
    nonFemale.find((v) => v.localService && /^en[-_]GB/i.test(v.lang)) ||
    nonFemale.find((v) => /^en[-_]GB/i.test(v.lang));
  if (ukNonFemale) return { voice: ukNonFemale, isKnownMale: false };

  return { voice: null, isKnownMale: false };
}

function speakViaMaleBrowserTts(cleanText: string, directTap: boolean): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    setIosAudioSessionType('playback');
    const synth = window.speechSynthesis;
    const wasBusy = synth.speaking || synth.pending;
    if (wasBusy) synth.cancel();
    synth.resume();

    const utter = new SpeechSynthesisUtterance(cleanText);
    const { voice, isKnownMale } = pickBestMaleVoice(synth.getVoices());
    if (voice) {
      utter.voice = voice;
    }
    utter.lang = voice?.lang || 'en-GB';
    utter.volume = 1;
    utter.rate = 1.0;
    utter.pitch = isKnownMale ? 0.92 : 0.78;

    activeUtterance = utter;
    utter.onend = () => {
      if (activeUtterance === utter) activeUtterance = null;
    };
    utter.onerror = () => {
      if (activeUtterance === utter) activeUtterance = null;
    };

    if (directTap && !wasBusy) {
      synth.speak(utter);
    } else {
      browserDelayTimer = window.setTimeout(() => {
        browserDelayTimer = null;
        try {
          synth.resume();
          synth.speak(utter);
        } catch {
          // ignore
        }
      }, 90);
    }
  } catch {
    // ignore unsupported browser TTS
  }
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
  options: { directTap?: boolean; allowApi?: boolean } = {}
): Promise<void> {
  if (typeof window === 'undefined') return;
  const clean = rawText
    .replace(/[*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
  if (!clean) return;

  const directTap = Boolean(options.directTap);
  const allowApi = options.allowApi !== false;

  stopDenzelSpeech();
  setIosAudioSessionType('playback');

  const cacheKey = clean.toLowerCase();
  const cachedBase64 = ttsWavCache.get(cacheKey);
  if (cachedBase64) {
    const played = await playWavBase64(cachedBase64);
    if (played) return;
  }

  if (allowApi && (typeof navigator === 'undefined' || navigator.onLine)) {
    const controller = new AbortController();
    activeTtsAbort = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch('/api/assistant/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ text: clean }),
      });
      if (controller.signal.aborted) return;

      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          audioBase64?: string | null;
          fallback?: boolean;
        };
        if (controller.signal.aborted) return;
        if (typeof data.audioBase64 === 'string' && data.audioBase64.length > 64) {
          if (ttsWavCache.size >= MAX_CACHE_ENTRIES) {
            const oldestKey = ttsWavCache.keys().next().value;
            if (typeof oldestKey === 'string') ttsWavCache.delete(oldestKey);
          }
          ttsWavCache.set(cacheKey, data.audioBase64);
          const played = await playWavBase64(data.audioBase64);
          if (played) return;
        }
      }
    } catch {
      if (controller.signal.aborted) return;
    } finally {
      window.clearTimeout(timeoutId);
      if (activeTtsAbort === controller) {
        activeTtsAbort = null;
      }
    }
  }

  speakViaMaleBrowserTts(clean, directTap);
}
