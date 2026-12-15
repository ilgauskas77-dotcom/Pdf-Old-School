let playbackCtx: AudioContext | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeSpeakDelayTimer: number | null = null;
let activeSpeakSessionId = 0;
let lockedVoiceURI: string | null = null;
let voicesWarmedUp = false;

export type DenzelTtsFailureReason = 'unsupported' | 'tts_error' | 'aborted';

export interface DenzelSpeechResult {
  ok: boolean;
  reason?: DenzelTtsFailureReason;
}

const KNOWN_MALE_UK_PATTERNS = [
  'google uk english male',
  'en-gb-x-gbd',
  'en-gb-x-rjs',
  'en-gb-x-gbb',
  'daniel',
  'arthur',
  'oliver',
  'jamie',
  'ryan',
  'george',
  'thomas',
  'alfie',
  'elliot',
  'ethan',
  'noah',
  'malcolm',
  'ollie',
];

const KNOWN_MALE_ENGLISH_PATTERNS = [
  ...KNOWN_MALE_UK_PATTERNS,
  'en-us-x-iol',
  'en-us-x-iom',
  'en-au-x-aub',
  'en-au-x-aud',
  'aaron',
  'alex',
  'fred',
  'david',
  'mark',
  'guy',
  'christopher',
  'eric',
  'jacob',
  'steffan',
  'liam',
  'william',
  'james',
  'gordon',
  'connor',
  'lee',
  'rishi',
  'male',
];

const KNOWN_FEMALE_OR_NOVELTY_PATTERNS = [
  'female',
  'en-gb-x-gba',
  'en-gb-x-gbc',
  'en-gb-x-fis',
  'en-us-x-sfg',
  'en-us-x-tpd',
  'en-us-x-iob',
  'en-us-x-ioc',
  'en-us-x-iog',
  'en-au-x-aua',
  'en-au-x-auc',
  'kate',
  'serena',
  'martha',
  'stephanie',
  'libby',
  'sonia',
  'hazel',
  'susan',
  'maisie',
  'mia',
  'bella',
  'hollie',
  'fiona',
  'moira',
  'tessa',
  'karen',
  'samantha',
  'victoria',
  'zoe',
  'ava',
  'allison',
  'alice',
  'anna',
  'amelie',
  'nicky',
  'ellen',
  'sara',
  'laura',
  'emma',
  'claire',
  'kathy',
  'joanna',
  'kimberly',
  'kendra',
  'salli',
  'ivy',
  'grandma',
  'grandpa',
  'flo',
  'reed',
  'rocko',
  'sandy',
  'shelley',
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'good news',
  'jester',
  'organ',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
];

function containsPattern(haystack: string, patterns: readonly string[]): boolean {
  for (const p of patterns) {
    if (p.includes('-') || p.includes(' ')) {
      if (haystack.includes(p)) return true;
    } else {
      const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(haystack)) return true;
    }
  }
  return false;
}

function isExplicitMaleVoice(voice: SpeechSynthesisVoice): boolean {
  const meta = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  if (containsPattern(meta, KNOWN_FEMALE_OR_NOVELTY_PATTERNS)) return false;
  return containsPattern(meta, KNOWN_MALE_ENGLISH_PATTERNS);
}

function scorePhoneVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase();
  if (!lang.startsWith('en')) return -10000;

  const meta = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  const isUk = lang === 'en-gb' || lang === 'en_gb' || lang.startsWith('en-gb');
  const isFemaleOrNovelty = containsPattern(meta, KNOWN_FEMALE_OR_NOVELTY_PATTERNS);
  const isMaleUk = containsPattern(meta, KNOWN_MALE_UK_PATTERNS);
  const isMaleAny = containsPattern(meta, KNOWN_MALE_ENGLISH_PATTERNS);

  if (isFemaleOrNovelty) {
    return isUk ? -500 : -900;
  }

  let score = 0;
  if (isUk && isMaleUk) {
    score = 1000;
    if (meta.includes('daniel')) score += 60;
    else if (meta.includes('google uk english male') || meta.includes('gbd')) score += 55;
    else if (meta.includes('arthur') || meta.includes('oliver') || meta.includes('ryan')) score += 50;
  } else if (isMaleAny) {
    score = 650;
    if (lang.startsWith('en-au') || lang.startsWith('en-ie') || lang.startsWith('en-nz')) {
      score += 40;
    }
  } else if (isUk) {
    score = 350;
  } else {
    score = 120;
  }

  if (voice.localService) score += 25;
  if (meta.includes('enhanced') || meta.includes('premium') || meta.includes('natural')) score += 15;
  return score;
}

function warmUpVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const synth = window.speechSynthesis;
  if (!voicesWarmedUp && typeof synth.addEventListener === 'function') {
    voicesWarmedUp = true;
    synth.addEventListener('voiceschanged', () => {
      const loaded = synth.getVoices();
      if (loaded.length > 0 && !lockedVoiceURI) {
        pickLockedDenzelVoice(loaded);
      }
    });
  }
  return synth.getVoices();
}

function pickLockedDenzelVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  if (lockedVoiceURI) {
    const existing = voices.find((v) => v.voiceURI === lockedVoiceURI);
    if (existing) {
      // Only upgrade if the previously locked voice wasn't explicit UK male and voices finished loading a real UK male
      if (scorePhoneVoice(existing) >= 1000) return existing;
    }
  }

  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -Infinity;
  for (const voice of voices) {
    const sc = scorePhoneVoice(voice);
    if (sc > bestScore) {
      bestScore = sc;
      best = voice;
    }
  }

  if (best && bestScore > 0) {
    lockedVoiceURI = best.voiceURI;
    return best;
  }

  return best;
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

export function unlockDenzelPlaybackAudio(options: { primeSpeech?: boolean } = {}): void {
  if (typeof window === 'undefined') return;
  setIosAudioSessionType('playback');
  warmUpVoices();

  const ctx = getPlaybackAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          // ignore before user gesture
        });
      }
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore WebAudio unlock error
    }
  }

  if (options.primeSpeech !== false && 'speechSynthesis' in window) {
    try {
      const synth = window.speechSynthesis;
      if (synth.paused) {
        synth.resume();
      }
      if (!synth.speaking && !synth.pending) {
        const silentUtter = new SpeechSynthesisUtterance(' ');
        silentUtter.volume = 0;
        silentUtter.rate = 10;
        silentUtter.lang = 'en-GB';
        synth.speak(silentUtter);
      }
    } catch {
      // ignore speechSynthesis unlock errors
    }
  }
}

export function stopDenzelSpeech(): void {
  activeSpeakSessionId += 1;
  if (activeSpeakDelayTimer !== null) {
    window.clearTimeout(activeSpeakDelayTimer);
    activeSpeakDelayTimer = null;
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

function waitForPhoneVoices(timeoutMs = 250): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve([]);
  }
  const synth = window.speechSynthesis;
  const initial = synth.getVoices();
  if (initial.length > 0) return Promise.resolve(initial);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', onVoicesChanged);
      }
      resolve(synth.getVoices());
    };
    const onVoicesChanged = () => {
      if (synth.getVoices().length > 0) {
        finish();
      }
    };
    const timer = window.setTimeout(finish, timeoutMs);
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', onVoicesChanged);
    }
  });
}

function formatSpeechText(rawText: string): string {
  return rawText
    .replace(/[*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

function speakWithPhoneSynth(cleanText: string, voices: SpeechSynthesisVoice[], sessionId: number): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  if (sessionId !== activeSpeakSessionId) return false;

  const synth = window.speechSynthesis;
  const selectedVoice = pickLockedDenzelVoice(voices);
  const utter = new SpeechSynthesisUtterance(cleanText);
  if (selectedVoice) {
    utter.voice = selectedVoice;
    utter.lang = selectedVoice.lang || 'en-GB';
  } else {
    utter.lang = 'en-GB';
  }

  // Slightly brisk builder pace + masculine pitch (slightly deeper if device lacks an explicit male voice)
  const explicitMale = selectedVoice ? isExplicitMaleVoice(selectedVoice) : false;
  utter.rate = 1.05;
  utter.pitch = explicitMale ? 0.94 : 0.84;
  utter.volume = 1;

  activeUtterance = utter;
  utter.onend = () => {
    if (activeUtterance === utter) activeUtterance = null;
  };
  utter.onerror = () => {
    if (activeUtterance === utter) activeUtterance = null;
  };

  try {
    if (synth.paused) {
      synth.resume();
    }
    synth.speak(utter);
    return true;
  } catch {
    if (activeUtterance === utter) activeUtterance = null;
    return false;
  }
}

export async function playDenzelSpeech(rawText: string): Promise<DenzelSpeechResult> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { ok: false, reason: 'unsupported' };
  }
  const clean = formatSpeechText(rawText);
  if (!clean) return { ok: false, reason: 'tts_error' };

  const synth = window.speechSynthesis;
  const wasActive = synth.speaking || synth.pending;

  stopDenzelSpeech();
  const sessionId = activeSpeakSessionId;
  setIosAudioSessionType('playback');

  const voices = warmUpVoices();
  if (voices.length > 0 && !wasActive) {
    const spoke = speakWithPhoneSynth(clean, voices, sessionId);
    return spoke ? { ok: true } : { ok: false, reason: 'tts_error' };
  }

  // Either wait briefly for cold-start voice list, or give Android Chrome 30ms to settle after synth.cancel()
  const loadedVoices = voices.length > 0 ? voices : await waitForPhoneVoices(260);
  if (sessionId !== activeSpeakSessionId) return { ok: false, reason: 'aborted' };

  if (wasActive) {
    return new Promise((resolve) => {
      activeSpeakDelayTimer = window.setTimeout(() => {
        activeSpeakDelayTimer = null;
        if (sessionId !== activeSpeakSessionId) {
          resolve({ ok: false, reason: 'aborted' });
          return;
        }
        const spoke = speakWithPhoneSynth(clean, loadedVoices, sessionId);
        resolve(spoke ? { ok: true } : { ok: false, reason: 'tts_error' });
      }, 30);
    });
  }

  const spoke = speakWithPhoneSynth(clean, loadedVoices, sessionId);
  return spoke ? { ok: true } : { ok: false, reason: 'tts_error' };
}
