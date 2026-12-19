let wakeCtx: AudioContext | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeSpeakDelayTimer: number | null = null;
let activeWatchdogTimer: number | null = null;
let activeResumeKeepAlive: number | null = null;
let activeSpeakSessionId = 0;
let lockedVoiceURI: string | null = null;
let voicesWarmedUp = false;
const failedVoiceURIs = new Set<string>();

export type DenzelSpeechPhase = 'idle' | 'loading' | 'speaking';

let currentSpeechPhase: DenzelSpeechPhase = 'idle';
const speechPhaseListeners = new Set<(phase: DenzelSpeechPhase) => void>();

export type DenzelVoiceStyle = 'cheerful' | 'normal' | 'calm';

export interface DenzelVoicePrefs {
  voiceURI: string; // '' = auto best UK male
  style: DenzelVoiceStyle;
}

export interface DenzelPhoneVoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
  score: number;
}

const VOICE_PREFS_STORAGE_KEY = 'spv-paper-app-denzel-voice-prefs-v1';

export function getDenzelVoicePrefs(): DenzelVoicePrefs {
  if (typeof window === 'undefined') return { voiceURI: '', style: 'cheerful' };
  try {
    const raw = localStorage.getItem(VOICE_PREFS_STORAGE_KEY);
    if (!raw) return { voiceURI: '', style: 'cheerful' };
    const parsed = JSON.parse(raw) as Partial<DenzelVoicePrefs>;
    const style: DenzelVoiceStyle =
      parsed.style === 'normal' || parsed.style === 'calm' ? parsed.style : 'cheerful';
    return {
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
      style,
    };
  } catch {
    return { voiceURI: '', style: 'cheerful' };
  }
}

export function saveDenzelVoicePrefs(prefs: DenzelVoicePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(VOICE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    if (prefs.voiceURI) {
      lockedVoiceURI = prefs.voiceURI;
    } else {
      lockedVoiceURI = null;
    }
  } catch {
    // ignore storage errors
  }
}

export function listEnglishPhoneVoices(): DenzelPhoneVoiceOption[] {
  const voices = warmUpVoices();
  const seen = new Set<string>();
  return voices
    .filter((v) => {
      if (!v || !v.voiceURI || seen.has(v.voiceURI)) return false;
      const lang = (v.lang || '').toLowerCase();
      if (!lang.startsWith('en')) return false;
      const meta = `${v.name} ${v.voiceURI}`.toLowerCase();
      if (v.localService === false || meta.includes('network')) return false;
      seen.add(v.voiceURI);
      return true;
    })
    .map((v) => ({
      voiceURI: v.voiceURI,
      name: v.name,
      lang: v.lang,
      score: scorePhoneVoice(v),
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

function setSpeechPhase(next: DenzelSpeechPhase): void {
  if (currentSpeechPhase === next) return;
  currentSpeechPhase = next;
  for (const listener of speechPhaseListeners) {
    try {
      listener(next);
    } catch {
      // ignore listener errors
    }
  }
}

export function getDenzelSpeechPhase(): DenzelSpeechPhase {
  return currentSpeechPhase;
}

export function subscribeDenzelSpeechPhase(
  listener: (phase: DenzelSpeechPhase) => void
): () => void {
  speechPhaseListeners.add(listener);
  return () => {
    speechPhaseListeners.delete(listener);
  };
}

type DenzelTtsFailureReason =
  | 'unsupported'
  | 'blocked_iframe'
  | 'tts_error'
  | 'aborted';

interface DenzelSpeechResult {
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

const WORD_REGEX_CACHE = new Map<string, RegExp>();

function containsPattern(haystack: string, patterns: readonly string[]): boolean {
  for (const p of patterns) {
    if (p.includes('-') || p.includes(' ')) {
      if (haystack.includes(p)) return true;
    } else {
      let re = WORD_REGEX_CACHE.get(p);
      if (!re) {
        const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        re = new RegExp(`\\b${escaped}\\b`, 'i');
        WORD_REGEX_CACHE.set(p, re);
      }
      if (re.test(haystack)) return true;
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
  if (failedVoiceURIs.has(voice.voiceURI)) return -20000;

  const lang = (voice.lang || '').toLowerCase();
  if (!lang.startsWith('en')) return -10000;

  const meta = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  const isNetworkOnly = voice.localService === false || meta.includes('network');
  // Never pick remote/network-only TTS voices that stall or fail offline
  if (isNetworkOnly) return -15000;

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
    if (
      meta.includes('oliver') ||
      meta.includes('arthur') ||
      meta.includes('jamie') ||
      meta.includes('ollie')
    ) {
      score += 80;
    } else if (
      meta.includes('en-gb-x-rjs') ||
      meta.includes('en-gb-x-gbb') ||
      meta.includes('ryan') ||
      meta.includes('alfie')
    ) {
      score += 70;
    } else if (meta.includes('daniel')) {
      score += 55;
    } else if (meta.includes('google uk english male') || meta.includes('gbd')) {
      score += 50;
    }
    if (meta.includes('enhanced') || meta.includes('premium')) {
      score += 15;
    }
  } else if (isMaleAny) {
    score = 650;
    if (lang.startsWith('en-au') || lang.startsWith('en-ie') || lang.startsWith('en-nz')) {
      score += 40;
    }
  } else if (isUk) {
    score = 380;
  } else {
    score = 120;
  }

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

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.setTimeout(() => {
    const loaded = warmUpVoices();
    if (loaded.length > 0 && !lockedVoiceURI) {
      pickLockedDenzelVoice(loaded);
    }
  }, 120);
}

function pickLockedDenzelVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  const prefs = getDenzelVoicePrefs();
  if (prefs.voiceURI && !failedVoiceURIs.has(prefs.voiceURI)) {
    const manual = voices.find((v) => v.voiceURI === prefs.voiceURI);
    if (manual) {
      lockedVoiceURI = manual.voiceURI;
      return manual;
    }
  }

  if (lockedVoiceURI && !failedVoiceURIs.has(lockedVoiceURI)) {
    const existing = voices.find((v) => v.voiceURI === lockedVoiceURI);
    if (existing && scorePhoneVoice(existing) > 0) {
      return existing;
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

  return null;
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

function wakeIosPlaybackRouting(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!wakeCtx || wakeCtx.state === 'closed') {
      wakeCtx = new AudioCtx();
    }
    if (wakeCtx.state === 'suspended') {
      void wakeCtx.resume().catch(() => {
        // ignore
      });
    }
  } catch {
    // ignore WebAudio errors
  }
}

export function unlockDenzelPlaybackAudio(): void {
  if (typeof window === 'undefined') return;
  setIosAudioSessionType('playback');
  wakeIosPlaybackRouting();
  warmUpVoices();

  if ('speechSynthesis' in window) {
    try {
      const synth = window.speechSynthesis;
      if (synth.paused) {
        synth.resume();
      }
    } catch {
      // ignore
    }
  }
}

function clearSpeakTimers(): void {
  if (activeSpeakDelayTimer !== null) {
    window.clearTimeout(activeSpeakDelayTimer);
    activeSpeakDelayTimer = null;
  }
  if (activeWatchdogTimer !== null) {
    window.clearTimeout(activeWatchdogTimer);
    activeWatchdogTimer = null;
  }
  if (activeResumeKeepAlive !== null) {
    window.clearInterval(activeResumeKeepAlive);
    activeResumeKeepAlive = null;
  }
}

export function stopDenzelSpeech(): void {
  activeSpeakSessionId += 1;
  clearSpeakTimers();
  activeUtterance = null;
  setSpeechPhase('idle');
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

function formatSpeechText(rawText: string): string {
  return rawText
    .replace(/[*_`~]/g, ' ')
    .replace(/[“”„]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

interface SpeakAttemptConfig {
  voice: SpeechSynthesisVoice | null;
  lang: string;
  pitch: number;
}

function isRunningInCrossOriginFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function runSpeakAttempt(
  cleanText: string,
  attempts: SpeakAttemptConfig[],
  attemptIdx: number,
  sessionId: number,
  resolve: (result: DenzelSpeechResult) => void
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    if (sessionId === activeSpeakSessionId) setSpeechPhase('idle');
    resolve({ ok: false, reason: 'unsupported' });
    return;
  }
  if (sessionId !== activeSpeakSessionId) {
    resolve({ ok: false, reason: 'aborted' });
    return;
  }

  const cfg = attempts[attemptIdx];
  if (!cfg) {
    if (sessionId === activeSpeakSessionId) setSpeechPhase('idle');
    resolve({
      ok: false,
      reason: isRunningInCrossOriginFrame() ? 'blocked_iframe' : 'tts_error',
    });
    return;
  }

  const synth = window.speechSynthesis;
  const utter = new SpeechSynthesisUtterance(cleanText);
  if (cfg.voice) {
    utter.voice = cfg.voice;
    utter.lang = cfg.voice.lang || cfg.lang;
  } else if (cfg.lang) {
    utter.lang = cfg.lang;
  }

  const prefs = getDenzelVoicePrefs();
  utter.rate = prefs.style === 'cheerful' ? 1.09 : prefs.style === 'calm' ? 0.96 : 1.02;
  utter.pitch = cfg.pitch;
  utter.volume = 1;

  let settled = false;
  let started = false;

  const stopKeepAlive = () => {
    if (activeResumeKeepAlive !== null) {
      window.clearInterval(activeResumeKeepAlive);
      activeResumeKeepAlive = null;
    }
  };

  const advanceOrFinish = (failed: boolean) => {
    if (settled) return;
    settled = true;
    if (activeWatchdogTimer !== null) {
      window.clearTimeout(activeWatchdogTimer);
      activeWatchdogTimer = null;
    }
    if (sessionId !== activeSpeakSessionId) {
      stopKeepAlive();
      resolve({ ok: false, reason: 'aborted' });
      return;
    }
    if (!failed) {
      setSpeechPhase('speaking');
      resolve({ ok: true });
      return;
    }

    stopKeepAlive();
    if (cfg.voice) {
      failedVoiceURIs.add(cfg.voice.voiceURI);
      if (lockedVoiceURI === cfg.voice.voiceURI) {
        lockedVoiceURI = null;
      }
    }

    if (attemptIdx + 1 < attempts.length) {
      try {
        if (synth.speaking || synth.pending) {
          synth.cancel();
        }
      } catch {
        // ignore
      }
      runSpeakAttempt(cleanText, attempts, attemptIdx + 1, sessionId, resolve);
    } else {
      setSpeechPhase('idle');
      resolve({
        ok: false,
        reason: isRunningInCrossOriginFrame() ? 'blocked_iframe' : 'tts_error',
      });
    }
  };

  utter.onstart = () => {
    started = true;
    advanceOrFinish(false);
  };

  utter.onend = () => {
    if (activeUtterance === utter) activeUtterance = null;
    stopKeepAlive();
    if (sessionId === activeSpeakSessionId) {
      setSpeechPhase('idle');
    }
    if (!settled) advanceOrFinish(false);
  };

  utter.onerror = (ev) => {
    if (activeUtterance === utter) activeUtterance = null;
    stopKeepAlive();
    const errCode = typeof ev?.error === 'string' ? ev.error : '';
    if (errCode === 'interrupted' || errCode === 'canceled') {
      if (sessionId === activeSpeakSessionId) {
        setSpeechPhase('idle');
      }
      if (!settled) {
        settled = true;
        resolve({ ok: false, reason: 'aborted' });
      }
      return;
    }
    advanceOrFinish(true);
  };

  activeUtterance = utter;

  // Keep iOS/Chrome speechSynthesis engine awake during playback & sync end if onend is skipped
  stopKeepAlive();
  let keepAliveTicks = 0;
  activeResumeKeepAlive = window.setInterval(() => {
    keepAliveTicks += 1;
    if (sessionId !== activeSpeakSessionId) {
      stopKeepAlive();
      return;
    }
    if (keepAliveTicks > 60 || (started && !synth.speaking && !synth.pending)) {
      stopKeepAlive();
      setSpeechPhase('idle');
      return;
    }
    if (!synth.speaking && !synth.pending && keepAliveTicks > 4) {
      stopKeepAlive();
      return;
    }
    if (synth.paused) {
      try {
        synth.resume();
      } catch {
        // ignore
      }
    }
  }, 250);

  activeWatchdogTimer = window.setTimeout(() => {
    activeWatchdogTimer = null;
    if (settled || sessionId !== activeSpeakSessionId) return;
    if (started || synth.speaking) {
      advanceOrFinish(false);
      return;
    }
    advanceOrFinish(true);
  }, 750);

  try {
    if (synth.paused) {
      synth.resume();
    }
    synth.speak(utter);
  } catch {
    advanceOrFinish(true);
  }
}

export function playDenzelSpeech(rawText: string): Promise<DenzelSpeechResult> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    setSpeechPhase('idle');
    return Promise.resolve({ ok: false, reason: 'unsupported' });
  }
  const clean = formatSpeechText(rawText);
  if (!clean) {
    setSpeechPhase('idle');
    return Promise.resolve({ ok: false, reason: 'tts_error' });
  }

  const synth = window.speechSynthesis;
  const wasActive = synth.speaking || synth.pending;

  if (wasActive) {
    stopDenzelSpeech();
  } else {
    activeSpeakSessionId += 1;
    clearSpeakTimers();
  }

  const sessionId = activeSpeakSessionId;
  setSpeechPhase('loading');
  setIosAudioSessionType('playback');
  wakeIosPlaybackRouting();

  const voices = warmUpVoices();
  const selectedVoice = pickLockedDenzelVoice(voices);
  const explicitMale = selectedVoice ? isExplicitMaleVoice(selectedVoice) : false;

  const prefs = getDenzelVoicePrefs();
  const baseMalePitch =
    prefs.style === 'cheerful' ? 1.07 : prefs.style === 'calm' ? 0.95 : 1.0;
  const baseNeutralPitch =
    prefs.style === 'cheerful' ? 1.02 : prefs.style === 'calm' ? 0.93 : 0.97;

  const attempts: SpeakAttemptConfig[] = [];
  if (selectedVoice) {
    attempts.push({
      voice: selectedVoice,
      lang: selectedVoice.lang || 'en-GB',
      pitch: explicitMale ? baseMalePitch : baseNeutralPitch,
    });
  }
  attempts.push({ voice: null, lang: 'en-GB', pitch: baseNeutralPitch });
  attempts.push({ voice: null, lang: '', pitch: baseMalePitch - 0.02 });

  return new Promise((resolve) => {
    if (wasActive) {
      activeSpeakDelayTimer = window.setTimeout(() => {
        activeSpeakDelayTimer = null;
        runSpeakAttempt(clean, attempts, 0, sessionId, resolve);
      }, 45);
      return;
    }

    // Call synchronously inside Listen button tap gesture
    runSpeakAttempt(clean, attempts, 0, sessionId, resolve);
  });
}
