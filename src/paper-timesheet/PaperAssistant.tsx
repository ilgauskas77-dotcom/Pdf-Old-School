import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  AlertTriangle,
  CalendarRange,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  GraduationCap,
  Keyboard,
  Loader2,
  MessageCircle,
  Mic,
  RefreshCw,
  RotateCcw,
  Send,
  Share2,
  Square,
  X,
  Zap,
} from 'lucide-react';
import {
  DENZEL_BRAIN_UPDATED_EVENT,
  PAPER_SHORT_DAYS,
  appendDenzelChatTurns,
  blankPaperRow,
  buildLearnedPatternsFromHistory,
  calculatePaperDayHours,
  clonePaperSheet,
  formatHoursDisplay,
  formatLodgeOnBlur,
  formatLongDate,
  formatTimeOnBlur,
  getMondayIso,
  loadDenzelChatHistory,
  loadDenzelCorrections,
  loadDenzelMemoryList,
  loadDenzelWeeklyTemplates,
  loadPaperSitePresets,
  loadPaperWorkCategories,
  normalizeSiteLocation,
  recordDenzelCorrection,
  saveDenzelMemoryList,
} from './storage';
import type { DenzelWeeklyTemplate, PaperDayRow, PaperSavedWeek, PaperSheetData } from './types';

const ORB_POS_STORAGE_KEY = 'spv-paper-app-assistant-orb-v3';
const ORB_SIZE = 58;
const TOP_SAFE = 58;
const FALLBACK_BOTTOM_SAFE = 122;
const EDGE_MARGIN = 18;

type OrbPhase = 'idle' | 'recording' | 'grafting' | 'sorted';

interface OrbPosition {
  x: number;
  y: number;
}

function getBottomSafeClearance(): number {
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    const nav = document.querySelector('nav[aria-label="Paper Timesheet controls"]');
    if (nav) {
      const rect = nav.getBoundingClientRect();
      if (rect.height > 0 && rect.top < window.innerHeight) {
        const occupiedFromBottom = window.innerHeight - rect.top;
        return Math.max(88, Math.ceil(occupiedFromBottom) + 28);
      }
    }
  }
  return FALLBACK_BOTTOM_SAFE;
}

function clampOrbPosition(pos: OrbPosition): OrbPosition {
  if (typeof window === 'undefined') return pos;
  const bottomSafe = getBottomSafeClearance();
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - ORB_SIZE - EDGE_MARGIN);
  const maxY = Math.max(TOP_SAFE, window.innerHeight - bottomSafe - ORB_SIZE);
  return {
    x: Math.min(maxX, Math.max(EDGE_MARGIN, Math.round(pos.x))),
    y: Math.min(maxY, Math.max(TOP_SAFE, Math.round(pos.y))),
  };
}

function computeDefaultOrbPosition(): OrbPosition {
  if (typeof window === 'undefined') return { x: 280, y: 420 };
  const bottomSafe = getBottomSafeClearance();

  if (typeof document !== 'undefined') {
    const sheetEl = document.querySelector('[data-paper-sheet="true"]');
    if (sheetEl) {
      const rect = sheetEl.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 120) {
        const targetX = Math.min(
          window.innerWidth - ORB_SIZE - 24,
          rect.right - ORB_SIZE - 18
        );
        const targetY =
          rect.bottom - ORB_SIZE - Math.max(14, Math.round(rect.height * 0.045));
        return clampOrbPosition({ x: targetX, y: targetY });
      }
    }
  }

  return clampOrbPosition({
    x: window.innerWidth - ORB_SIZE - 24,
    y: window.innerHeight - bottomSafe - ORB_SIZE - 22,
  });
}

function hasSavedOrbPosition(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(localStorage.getItem(ORB_POS_STORAGE_KEY));
  } catch {
    return false;
  }
}

function loadInitialOrbPosition(): OrbPosition {
  if (typeof window === 'undefined') return { x: 280, y: 420 };
  try {
    const raw = localStorage.getItem(ORB_POS_STORAGE_KEY);
    if (!raw) return computeDefaultOrbPosition();
    const parsed = JSON.parse(raw) as Partial<OrbPosition>;
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return clampOrbPosition({ x: parsed.x, y: parsed.y });
    }
    return computeDefaultOrbPosition();
  } catch {
    return computeDefaultOrbPosition();
  }
}

function mergeDenzelMemory(
  current: string[],
  toSave?: string[],
  toForget?: string[]
): { next: string[]; changed: boolean } {
  let next = [...current];
  let changed = false;

  if (Array.isArray(toForget) && toForget.length > 0) {
    const needles = toForget.map((s) => s.trim().toLowerCase()).filter(Boolean);
    const filtered = next.filter((item) => {
      const lower = item.toLowerCase();
      return !needles.some((n) => lower.includes(n) || n.includes(lower));
    });
    if (filtered.length !== next.length) {
      next = filtered;
      changed = true;
    }
  }

  if (Array.isArray(toSave) && toSave.length > 0) {
    for (const raw of toSave) {
      const clean = raw.trim().slice(0, 180);
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (!next.some((item) => item.toLowerCase() === lower)) {
        next.unshift(clean);
        changed = true;
      }
    }
  }

  return { next: next.slice(0, 50), changed };
}

type AssistantActionType = 'none' | 'check' | 'share' | 'preview' | 'signature';

interface AssistantDayUpdate {
  dayIndex: number;
  start?: string;
  finish?: string;
  lodge?: string;
  hours?: string;
  location?: string;
  amWork?: string;
  pmWork?: string;
  clearDay?: boolean;
  clearJobs?: boolean;
  overwriteConfirmed?: boolean;
}

interface AssistantApiResponse {
  understood?: boolean;
  intentType?: 'timesheet' | 'chat' | 'unclear';
  transcript?: string;
  reply?: string;
  sanityWarning?: string;
  action?: AssistantActionType;
  isCorrectionToLastTurn?: boolean;
  correctionLearn?: {
    wrongValue?: string;
    rightValue?: string;
    fieldLabel?: string;
  };
  memorySave?: string[];
  memoryForget?: string[];
  headerUpdates?: {
    employee?: string;
    foreman?: string;
    weekOffset?: number;
    weekCommencing?: string;
  };
  dayUpdates?: AssistantDayUpdate[];
  error?: string;
}

interface ConflictFieldPatch {
  dayIndex: number;
  dayLabel: string;
  field: keyof PaperDayRow;
  fieldLabel: string;
  oldValue: string;
  newValue: string;
}

export interface AiAppliedPatch {
  dayIndex?: number;
  field: string;
  value: string;
  fieldLabel: string;
}

interface SheetStatusSnapshot {
  isSorted: boolean;
  missingCount: number;
  missingLabels: string[];
  hoursDisplay: string;
  lodgeDisplay: string;
  hasSignature: boolean;
}

interface ResultToastState {
  id: number;
  title: string;
  reply: string;
  transcript?: string;
  sanityWarning?: string;
  changes: string[];
  conflicts: ConflictFieldPatch[];
  conflictStatus: 'pending' | 'overwritten' | 'kept';
  action: AssistantActionType;
  canUndo: boolean;
  canRetry?: boolean;
  isError?: boolean;
  isRepeat?: boolean;
  isLockout?: boolean;
  isChat?: boolean;
  isSortedSuccess?: boolean;
  defaultWrongHint?: string;
  defaultFieldHint?: string;
}

export interface PaperDenzelAssistantProps {
  visible: boolean;
  sheet: PaperSheetData;
  lastSavedWeek?: PaperSheetData | null;
  weeksHistory?: PaperSavedWeek[];
  undoCount: number;
  sheetStatus: SheetStatusSnapshot;
  onUpdateSheet: (next: PaperSheetData) => void;
  onAiPatchedFields?: (patches: AiAppliedPatch[]) => void;
  onUndo: () => void;
  onOpenCheck: () => void;
  onSharePdf: () => void;
  onPreviewPdf: () => void;
  onOpenSignature: () => void;
  onOpenBrain?: () => void;
}

const DAY_FIELD_SHORT_LABELS: Record<keyof PaperDayRow, string> = {
  start: 'Start',
  finish: 'Finish',
  lodge: 'Lodge',
  hours: 'Hours',
  location: 'Site',
  amWork: 'AM work',
  pmWork: 'PM work',
};

function hapticTap(ms = 12): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch {
      // ignore unsupported vibration
    }
  }
}

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/aac',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported check
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx < 0) {
        reject(new Error('Failed to encode audio recording.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Failed to read audio recording.'));
    reader.readAsDataURL(blob);
  });
}

function snapToMondayLongDate(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  let parsed: Date | null = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    parsed = new Date(`${cleaned}T12:00:00`);
  } else {
    const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(cleaned);
    if (slash) {
      const yr = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
      parsed = new Date(`${yr}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}T12:00:00`);
    } else {
      const hasYear = /\b\d{4}\b/.test(cleaned);
      const currentYear = new Date().getFullYear();
      const candidateText = hasYear
        ? cleaned.replace(/(\d+)(?:st|nd|rd|th)\b/gi, '$1')
        : `${cleaned.replace(/(\d+)(?:st|nd|rd|th)\b/gi, '$1')} ${currentYear}`;
      const d = new Date(candidateText);
      if (!Number.isNaN(d.getTime())) {
        parsed = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
        if (!hasYear) {
          const diffDays = (parsed.getTime() - Date.now()) / 86400000;
          if (diffDays > 180) parsed.setFullYear(currentYear - 1);
          else if (diffDays < -180) parsed.setFullYear(currentYear + 1);
        }
      }
    }
  }
  if (!parsed || Number.isNaN(parsed.getTime())) return null;
  parsed.setDate(parsed.getDate() - ((parsed.getDay() + 6) % 7));
  const iso = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(
    parsed.getDate()
  ).padStart(2, '0')}`;
  return formatLongDate(iso);
}

function planAssistantUpdates(
  current: PaperSheetData,
  data: AssistantApiResponse
): {
  nextSheet: PaperSheetData;
  changes: string[];
  changed: boolean;
  conflicts: ConflictFieldPatch[];
  aiPatches: AiAppliedPatch[];
} {
  const next = clonePaperSheet(current);
  const changes: string[] = [];
  const conflicts: ConflictFieldPatch[] = [];
  const aiPatches: AiAppliedPatch[] = [];

  const header = data.headerUpdates;
  if (header && typeof header === 'object') {
    if (typeof header.employee === 'string' && header.employee.trim()) {
      const val = header.employee.trim().slice(0, 80);
      if (val !== next.employee) {
        next.employee = val;
        changes.push(`Employee: ${val}`);
        aiPatches.push({ field: 'employee', value: val, fieldLabel: 'Employee' });
      }
    }
    if (typeof header.foreman === 'string' && header.foreman.trim()) {
      const val = header.foreman.trim().slice(0, 80);
      if (val !== next.foreman) {
        next.foreman = val;
        changes.push(`Foreman: ${val}`);
        aiPatches.push({ field: 'foreman', value: val, fieldLabel: 'Foreman' });
      }
    }
    if (
      typeof header.weekOffset === 'number' &&
      Number.isInteger(header.weekOffset) &&
      header.weekOffset >= -12 &&
      header.weekOffset <= 2
    ) {
      const formatted = formatLongDate(getMondayIso(header.weekOffset));
      if (formatted !== next.weekCommencing) {
        next.weekCommencing = formatted;
        changes.push(`Week: ${formatted}`);
      }
    } else if (typeof header.weekCommencing === 'string' && header.weekCommencing.trim()) {
      const snappedMonday = snapToMondayLongDate(header.weekCommencing);
      if (snappedMonday && snappedMonday !== next.weekCommencing) {
        next.weekCommencing = snappedMonday;
        changes.push(`Week: ${snappedMonday}`);
      }
    }
  }

  let touchedHoursOrLodge = false;
  const updates = Array.isArray(data.dayUpdates) ? data.dayUpdates : [];

  for (const upd of updates) {
    if (!upd || typeof upd.dayIndex !== 'number') continue;
    const idx = Math.trunc(upd.dayIndex);
    if (idx < 0 || idx > 6) continue;

    const dayLabel = PAPER_SHORT_DAYS[idx] ?? `Day ${idx + 1}`;
    const existingRow = next.days[idx];
    if (!existingRow) continue;

    if (upd.clearDay) {
      next.days[idx] = blankPaperRow();
      touchedHoursOrLodge = true;
      changes.push(`${dayLabel}: Cleared day`);
      continue;
    }

    if (upd.clearJobs) {
      next.days[idx] = {
        ...existingRow,
        amWork: '',
        pmWork: '',
      };
      changes.push(`${dayLabel}: Cleared AM & PM work`);
      continue;
    }

    const row = { ...existingRow };
    const allowOverwrite = Boolean(upd.overwriteConfirmed);
    let timesModified = false;

    const tryApplyField = (
      field: keyof PaperDayRow,
      incomingVal: string,
      displayLabel?: string
    ): boolean => {
      const existingVal = row[field].trim();
      if (!incomingVal) return false;
      if (existingVal.toLowerCase() === incomingVal.toLowerCase()) return false;

      if (existingVal && !allowOverwrite) {
        conflicts.push({
          dayIndex: idx,
          dayLabel,
          field,
          fieldLabel: DAY_FIELD_SHORT_LABELS[field],
          oldValue: existingVal,
          newValue: incomingVal,
        });
        return false;
      }

      row[field] = incomingVal;
      aiPatches.push({
        dayIndex: idx,
        field,
        value: incomingVal,
        fieldLabel: DAY_FIELD_SHORT_LABELS[field],
      });
      if (displayLabel) {
        changes.push(displayLabel);
      }
      return true;
    };

    const nextStart =
      typeof upd.start === 'string' && upd.start.trim()
        ? formatTimeOnBlur(upd.start.trim())
        : '';
    if (nextStart && tryApplyField('start', nextStart)) {
      timesModified = true;
    }

    const nextFinish =
      typeof upd.finish === 'string' && upd.finish.trim()
        ? formatTimeOnBlur(upd.finish.trim())
        : '';
    if (nextFinish && tryApplyField('finish', nextFinish)) {
      timesModified = true;
    }

    if (timesModified) {
      const calcHours = calculatePaperDayHours(row.start, row.finish);
      if (calcHours) {
        row.hours = calcHours;
      }
      touchedHoursOrLodge = true;
      changes.push(
        `${dayLabel} Time: ${row.start || '—'}–${row.finish || '—'}${row.hours ? ` (${row.hours})` : ''}`
      );
    } else if (typeof upd.hours === 'string' && upd.hours.trim()) {
      const formatted = formatHoursDisplay(upd.hours.trim());
      if (formatted && tryApplyField('hours', formatted, `${dayLabel} Hours: ${formatted}`)) {
        touchedHoursOrLodge = true;
      }
    }

    if (typeof upd.lodge === 'string' && upd.lodge.trim()) {
      const formatted = formatLodgeOnBlur(upd.lodge.trim()) || upd.lodge.trim().slice(0, 16);
      if (formatted && tryApplyField('lodge', formatted, `${dayLabel} Lodge: ${formatted}`)) {
        touchedHoursOrLodge = true;
      }
    }

    if (typeof upd.location === 'string' && upd.location.trim()) {
      const val = normalizeSiteLocation(upd.location).slice(0, 180);
      tryApplyField('location', val, `${dayLabel} Site: ${val.replace(/\r?\n+/g, ' · ')}`);
    }

    let amWasDeferredToConflict = false;
    if (typeof upd.amWork === 'string' && upd.amWork.trim()) {
      const val = upd.amWork.trim().slice(0, 350);
      const existingAm = row.amWork.trim();
      if (existingAm && existingAm.toLowerCase() !== val.toLowerCase() && !allowOverwrite) {
        amWasDeferredToConflict = true;
      }
      tryApplyField('amWork', val, `${dayLabel} AM: ${val}`);
    }

    if (typeof upd.pmWork === 'string' && upd.pmWork.trim()) {
      const val = upd.pmWork.trim().slice(0, 350);
      const isContinuedMorning = /continued with the morning/i.test(val);
      if (!isContinuedMorning || !amWasDeferredToConflict) {
        tryApplyField('pmWork', val, `${dayLabel} PM: ${val}`);
      }
    }

    next.days[idx] = row;
  }

  if (touchedHoursOrLodge) {
    next.totalHours = '';
    next.totalLodge = '';
  }

  return { nextSheet: next, changes, changed: changes.length > 0, conflicts, aiPatches };
}

function applyConflictPatchesToSheet(
  current: PaperSheetData,
  conflicts: ConflictFieldPatch[]
): { nextSheet: PaperSheetData; changes: string[]; changed: boolean; aiPatches: AiAppliedPatch[] } {
  const next = clonePaperSheet(current);
  const changes: string[] = [];
  const aiPatches: AiAppliedPatch[] = [];
  let touchedHoursOrLodge = false;
  const touchedTimeDays = new Set<number>();

  for (const c of conflicts) {
    const row = next.days[c.dayIndex];
    if (!row) continue;
    row[c.field] = c.newValue;
    aiPatches.push({
      dayIndex: c.dayIndex,
      field: c.field,
      value: c.newValue,
      fieldLabel: c.fieldLabel,
    });
    if (c.field === 'start' || c.field === 'finish') {
      touchedTimeDays.add(c.dayIndex);
      touchedHoursOrLodge = true;
    } else if (c.field === 'hours' || c.field === 'lodge') {
      touchedHoursOrLodge = true;
    }
    changes.push(`${c.dayLabel} ${c.fieldLabel}: ${c.newValue}`);
  }

  for (const idx of touchedTimeDays) {
    const row = next.days[idx];
    if (!row) continue;
    const calcHours = calculatePaperDayHours(row.start, row.finish);
    if (calcHours) row.hours = calcHours;
  }

  if (touchedHoursOrLodge) {
    next.totalHours = '';
    next.totalLodge = '';
  }

  return { nextSheet: next, changes, changed: changes.length > 0, aiPatches };
}

const DEFAULT_AUDIO_LEVELS = [0.22, 0.35, 0.45, 0.35, 0.22];

const REPEAT_BANTER_POOL = [
  'Sorry, bab — sounds like a concrete mixer chewing bolts! Say it again?',
  'Sorry, bab, me ears are full of plaster dust — repeat please?',
  "Eh? Sorry, bab — couldn't hear ya over the imaginary Makita! Give us another go.",
  "Sorry, bab, you're mumbling worse than the gaffer before his first brew! Repeat please.",
  "Sorry, bab — missed that completely, me Brummie brain's still buffering!",
] as const;

const LOCKOUT_BANTER_POOL = [
  "You're doing my head in, bab! Kettle's going on — I need a strong brew first, repeat again later!",
  "Bloody hell, mate, three swings and three misses! I'm off for a builders' tea break — try again later!",
  "Give over, bab! You're winding me up tighter than a rusty scaffold clamp — gonna grab a drink first!",
  "Pack it in, mate, me ears are ringing like a Hilti drill on a Monday! Let me take a drink and repeat later!",
] as const;

function selectRelevantWeeklyTemplates(
  templates: DenzelWeeklyTemplate[],
  promptText: string,
  sheet: PaperSheetData
): Array<{
  name: string;
  dayCount: number;
  confirmedCount: number;
  recurringWorks: string[];
  days: Array<{ dayName: string; amWork: string; pmWork: string }>;
}> {
  if (!templates.length) return [];
  const contextTokens = [
    promptText,
    ...sheet.days.flatMap((d) => [d.amWork, d.pmWork]),
  ]
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9ąčęėįšųūž]+/i)
    .filter((t) => t.length >= 3);
  const tokenSet = new Set(contextTokens);

  const scored = templates.map((tpl, idx) => {
    let score = Math.min(5, tpl.confirmedCount ?? 1);
    const haystack = [
      ...tpl.recurringWorks,
      ...tpl.days.flatMap((d) => [d.amWork, d.pmWork]),
    ]
      .join(' ')
      .toLowerCase();
    for (const tok of tokenSet) {
      if (haystack.includes(tok)) score += 3;
    }
    return { tpl, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || b.idx - a.idx);

  return scored.slice(0, 25).map(({ tpl }) => ({
    name: tpl.name,
    dayCount: tpl.dayCount,
    confirmedCount: tpl.confirmedCount,
    recurringWorks: tpl.recurringWorks.slice(0, 4),
    days: tpl.days.map((d) => ({
      dayName: d.dayName,
      amWork: d.amWork,
      pmWork: d.pmWork,
    })),
  }));
}

function pickVariedLine(pool: readonly string[], lastIdxRef: React.MutableRefObject<number>): string {
  if (pool.length <= 1) return pool[0] ?? '';
  let idx = Math.floor(Math.random() * pool.length);
  if (idx === lastIdxRef.current) {
    idx = (idx + 1) % pool.length;
  }
  lastIdxRef.current = idx;
  return pool[idx];
}

export const PaperDenzelAssistant: React.FC<PaperDenzelAssistantProps> = ({
  visible,
  sheet,
  lastSavedWeek = null,
  weeksHistory = [],
  undoCount,
  sheetStatus,
  onUpdateSheet,
  onAiPatchedFields,
  onUndo,
  onOpenCheck,
  onSharePdf,
  onPreviewPdf,
  onOpenSignature,
  onOpenBrain,
}) => {
  const [pos, setPos] = useState<OrbPosition>(() => loadInitialOrbPosition());
  const [dragging, setDragging] = useState(false);
  const [orbPhase, setOrbPhase] = useState<OrbPhase>('idle');
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [resultToast, setResultToast] = useState<ResultToastState | null>(null);
  const [memory, setMemory] = useState<string[]>(() => loadDenzelMemoryList());
  const [audioLevels, setAudioLevels] = useState<number[]>(DEFAULT_AUDIO_LEVELS);
  const [typePromptOpen, setTypePromptOpen] = useState(false);
  const [quickFillOpen, setQuickFillOpen] = useState(false);
  const [typeDraft, setTypeDraft] = useState('');
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [fixOpen, setFixOpen] = useState(false);
  const [fixWrong, setFixWrong] = useState('');
  const [fixRight, setFixRight] = useState('');
  const [fixField, setFixField] = useState('Work / Site');
  const [fixSavedMsg, setFixSavedMsg] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioRafRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const sortedResetTimerRef = useRef<number | null>(null);
  const toastDismissTimerRef = useRef<number | null>(null);
  const cooldownTimerRef = useRef<number | null>(null);
  const voiceHoldTimerRef = useRef<number | null>(null);
  const isHoldActiveRef = useRef(false);
  const startingRecordingRef = useRef(false);
  const consecutiveFailCountRef = useRef(0);
  const lastRepeatBanterIdxRef = useRef(-1);
  const lastLockoutBanterIdxRef = useRef(-1);
  const lastLockoutMessageRef = useRef<string>(LOCKOUT_BANTER_POOL[0]);
  const cooldownSecondsRef = useRef(0);
  cooldownSecondsRef.current = cooldownSeconds;
  const abortControllerRef = useRef<AbortController | null>(null);
  const abortReasonRef = useRef<'user' | 'timeout' | null>(null);
  const pendingRetryPayloadRef = useRef<{
    audioBase64?: string;
    audioMimeType?: string;
    text?: string;
  } | null>(null);

  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const lastSavedWeekRef = useRef(lastSavedWeek);
  lastSavedWeekRef.current = lastSavedWeek;
  const weeksHistoryRef = useRef(weeksHistory);
  weeksHistoryRef.current = weeksHistory;
  const sheetStatusRef = useRef(sheetStatus);
  sheetStatusRef.current = sheetStatus;
  const memoryRef = useRef(memory);
  memoryRef.current = memory;
  const posRef = useRef(pos);
  posRef.current = pos;
  const phaseRef = useRef(orbPhase);
  phaseRef.current = orbPhase;

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
    holdRecordingStarted: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const stopAudioVisualizer = () => {
    if (audioRafRef.current !== null) {
      window.cancelAnimationFrame(audioRafRef.current);
      audioRafRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
    setAudioLevels(DEFAULT_AUDIO_LEVELS);
  };

  const releaseWakeLock = () => {
    if (wakeLockRef.current) {
      try {
        void wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }
  };

  const stopMediaTracks = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    stopAudioVisualizer();
    releaseWakeLock();
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  const clearTimers = () => {
    if (sortedResetTimerRef.current !== null) {
      window.clearTimeout(sortedResetTimerRef.current);
      sortedResetTimerRef.current = null;
    }
    if (toastDismissTimerRef.current !== null) {
      window.clearTimeout(toastDismissTimerRef.current);
      toastDismissTimerRef.current = null;
    }
  };

  const cancelVoiceHoldTimer = () => {
    if (voiceHoldTimerRef.current !== null) {
      window.clearTimeout(voiceHoldTimerRef.current);
      voiceHoldTimerRef.current = null;
    }
  };

  const cancelActiveRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = null;
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    stopMediaTracks();
    audioChunksRef.current = [];
    setRecordSeconds(0);
    setOrbPhase('idle');
    hapticTap(10);
  };

  const stopThinkingRequest = () => {
    if (abortControllerRef.current) {
      abortReasonRef.current = 'user';
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setOrbPhase('idle');
    hapticTap(10);
  };

  useEffect(() => {
    const onBrainUpdate = () => {
      setMemory(loadDenzelMemoryList());
    };
    window.addEventListener(DENZEL_BRAIN_UPDATED_EVENT, onBrainUpdate);
    return () => window.removeEventListener(DENZEL_BRAIN_UPDATED_EVENT, onBrainUpdate);
  }, []);

  useEffect(() => {
    if (orbPhase !== 'sorted') return;
    const timer = window.setTimeout(() => {
      setOrbPhase((cur) => (cur === 'sorted' ? 'idle' : cur));
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [orbPhase]);

  useEffect(() => {
    if (!typePromptOpen) {
      setKeyboardOffset(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const updateOffset = () => {
      const kh = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
      setKeyboardOffset(kh);
    };
    updateOffset();
    vv.addEventListener('resize', updateOffset);
    vv.addEventListener('scroll', updateOffset);
    return () => {
      vv.removeEventListener('resize', updateOffset);
      vv.removeEventListener('scroll', updateOffset);
    };
  }, [typePromptOpen]);

  const hasCustomPosRef = useRef(hasSavedOrbPosition());

  useEffect(() => {
    const alignDefault = () => {
      if (!hasCustomPosRef.current) {
        setPos(computeDefaultOrbPosition());
      } else {
        setPos((prev) => {
          const clamped = clampOrbPosition(prev);
          return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
        });
      }
    };

    const rafId = window.requestAnimationFrame(alignDefault);
    const lateTimer = window.setTimeout(alignDefault, 180);
    const onResize = () => {
      if (!hasCustomPosRef.current) {
        setPos(computeDefaultOrbPosition());
      } else {
        setPos((prev) => {
          const clamped = clampOrbPosition(prev);
          return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
        });
      }
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(lateTimer);
      window.removeEventListener('resize', onResize);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) {
      cancelVoiceHoldTimer();
      isHoldActiveRef.current = false;
      setTypePromptOpen(false);
      setQuickFillOpen(false);
      if (phaseRef.current === 'recording') {
        cancelActiveRecording();
      }
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      cancelVoiceHoldTimer();
      isHoldActiveRef.current = false;
      stopMediaTracks();
      clearTimers();
      if (cooldownTimerRef.current !== null) {
        window.clearInterval(cooldownTimerRef.current);
        cooldownTimerRef.current = null;
      }
      if (abortControllerRef.current) {
        abortReasonRef.current = 'user';
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  const startDrinkCooldown = (seconds = 10) => {
    if (cooldownTimerRef.current !== null) {
      window.clearInterval(cooldownTimerRef.current);
      cooldownTimerRef.current = null;
    }
    setCooldownSeconds(seconds);
    cooldownTimerRef.current = window.setInterval(() => {
      setCooldownSeconds((prev) => {
        if (prev <= 1) {
          if (cooldownTimerRef.current !== null) {
            window.clearInterval(cooldownTimerRef.current);
            cooldownTimerRef.current = null;
          }
          consecutiveFailCountRef.current = 0;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  useEffect(() => {
    if (!resultToast && !typePromptOpen && !quickFillOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setResultToast(null);
        setTypePromptOpen(false);
        setQuickFillOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resultToast, typePromptOpen, quickFillOpen]);

  const showToast = (nextToast: ResultToastState, autoDismissMs?: number) => {
    clearTimers();
    setQuickFillOpen(false);
    setFixOpen(false);
    setFixSavedMsg('');
    setFixWrong(nextToast.defaultWrongHint || nextToast.transcript || '');
    setFixRight('');
    setFixField(nextToast.defaultFieldHint || 'Work / Site');
    setResultToast(nextToast);
    if (
      autoDismissMs &&
      nextToast.conflicts.length === 0 &&
      nextToast.action === 'none' &&
      !nextToast.isError &&
      !nextToast.sanityWarning
    ) {
      toastDismissTimerRef.current = window.setTimeout(() => {
        setResultToast((cur) => (cur?.id === nextToast.id ? null : cur));
      }, autoDismissMs);
    }
  };

  const openQuietTypePrompt = () => {
    clearTimers();
    setResultToast(null);
    setQuickFillOpen(false);
    setTypePromptOpen(true);
  };

  const sendToDenzel = async (payload: {
    audioBase64?: string;
    audioMimeType?: string;
    text?: string;
  }) => {
    pendingRetryPayloadRef.current = payload;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setOrbPhase('idle');
      showToast({
        id: Date.now(),
        title: 'No signal, bab',
        reply: 'Clip saved — tap Retry once you are back online.',
        changes: [],
        conflicts: [],
        conflictStatus: 'kept',
        action: 'none',
        canUndo: false,
        canRetry: true,
        isError: true,
      });
      return;
    }

    setOrbPhase('grafting');
    clearTimers();
    setResultToast(null);
    setTypePromptOpen(false);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    abortReasonRef.current = null;
    const timeoutId = window.setTimeout(() => {
      if (abortControllerRef.current === controller) {
        abortReasonRef.current = 'timeout';
        controller.abort();
      }
    }, 24000);

    try {
      const workCategories = loadPaperWorkCategories();
      const workPresets = workCategories.flatMap((c) => c.items).slice(0, 45);
      const sitePresets = loadPaperSitePresets().slice(0, 35);
      const corrections = loadDenzelCorrections();
      const weeklyTemplates = selectRelevantWeeklyTemplates(
        loadDenzelWeeklyTemplates(),
        payload.text || '',
        sheetRef.current
      );
      const recentTurns = loadDenzelChatHistory().slice(-6);
      const learnedPatterns = buildLearnedPatternsFromHistory(
        weeksHistoryRef.current ?? [],
        sheetRef.current
      );

      const mondayDates = {
        thisWeek_0: formatLongDate(getMondayIso(0)),
        lastWeek_minus1: formatLongDate(getMondayIso(-1)),
        twoWeeksAgo_minus2: formatLongDate(getMondayIso(-2)),
        threeWeeksAgo_minus3: formatLongDate(getMondayIso(-3)),
        nextWeek_plus1: formatLongDate(getMondayIso(1)),
      };

      const res = await fetch('/api/assistant/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          audioBase64: payload.audioBase64,
          audioMimeType: payload.audioMimeType,
          text: payload.text,
          sheet: sheetRef.current,
          lastSavedWeek: lastSavedWeekRef.current ?? undefined,
          sheetStatus: sheetStatusRef.current,
          mondayDates,
          sitePresets,
          workPresets,
          memory: memoryRef.current,
          corrections,
          weeklyTemplates,
          recentTurns,
          learnedPatterns,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as AssistantApiResponse;
      if (!res.ok) {
        if (res.status === 405) {
          throw new Error(
            'Error 405: /api/assistant/parse server route is not enabled on this link yet.'
          );
        }
        throw new Error(data.error || `Error (${res.status})`);
      }

      pendingRetryPayloadRef.current = null;

      const memDiff = mergeDenzelMemory(memoryRef.current, data.memorySave, data.memoryForget);
      if (memDiff.changed) {
        setMemory(memDiff.next);
        saveDenzelMemoryList(memDiff.next);
      }

      const { nextSheet, changes, changed, conflicts, aiPatches } = planAssistantUpdates(
        sheetRef.current,
        data
      );

      const action: AssistantActionType =
        data.action === 'check' ||
        data.action === 'share' ||
        data.action === 'preview' ||
        data.action === 'signature'
          ? data.action
          : 'none';

      const replyText = data.reply?.trim() || 'Sorted, bab!';
      const transcriptText = typeof data.transcript === 'string' ? data.transcript.trim() : '';
      const sanityWarningText =
        typeof data.sanityWarning === 'string' ? data.sanityWarning.trim() : '';
      clearTimers();
      hapticTap(16);

      const hasDayUpdates = Array.isArray(data.dayUpdates) && data.dayUpdates.length > 0;
      const hasHeaderUpdates = Boolean(
        data.headerUpdates &&
          ((typeof data.headerUpdates.employee === 'string' &&
            data.headerUpdates.employee.trim().length > 0) ||
            (typeof data.headerUpdates.foreman === 'string' &&
              data.headerUpdates.foreman.trim().length > 0) ||
            (typeof data.headerUpdates.weekCommencing === 'string' &&
              data.headerUpdates.weekCommencing.trim().length > 0) ||
            typeof data.headerUpdates.weekOffset === 'number')
      );
      const hasAnyIntent =
        action !== 'none' ||
        changed ||
        memDiff.changed ||
        conflicts.length > 0 ||
        hasDayUpdates ||
        hasHeaderUpdates;

      const isPureChat =
        data.understood !== false && data.intentType === 'chat' && !hasAnyIntent;
      const wasUnderstood = data.understood !== false && (hasAnyIntent || isPureChat);
      const userLogText = transcriptText || payload.text?.trim() || '';

      if (wasUnderstood) {
        appendDenzelChatTurns([
          { role: 'user', text: (userLogText || '(voice message)').slice(0, 180), timestamp: Date.now() },
          {
            role: 'denzel',
            text: replyText.slice(0, 220),
            summary: changes.slice(0, 5).join('; ').slice(0, 200) || undefined,
            timestamp: Date.now() + 1,
          },
        ]);

        const learnWrong = data.correctionLearn?.wrongValue?.trim() || '';
        const learnRight = data.correctionLearn?.rightValue?.trim() || '';
        const learnField = data.correctionLearn?.fieldLabel?.trim() || 'Work fix';
        const isForbiddenCorrectionField = /\b(start|finish|hour|hrs|time|break|lodge|site|location|link|url|job\s*no)\b/i.test(
          learnField
        );
        if (learnWrong && learnRight && !isForbiddenCorrectionField) {
          recordDenzelCorrection(learnWrong, learnRight, learnField);
        }
      }

      if (changed) {
        onUpdateSheet(nextSheet);
        if (aiPatches.length > 0) {
          onAiPatchedFields?.(aiPatches);
        }
      }

      const firstPatch = aiPatches[0];

      if (conflicts.length > 0) {
        consecutiveFailCountRef.current = 0;
        setOrbPhase('idle');
        showToast({
          id: Date.now(),
          title: 'Denzel asks',
          reply: replyText,
          transcript: transcriptText || undefined,
          sanityWarning: sanityWarningText || undefined,
          changes,
          conflicts,
          conflictStatus: 'pending',
          action,
          canUndo: changed,
          defaultWrongHint: firstPatch?.value || transcriptText,
          defaultFieldHint: firstPatch?.fieldLabel || 'Work / Site',
        });
      } else if (!wasUnderstood) {
        consecutiveFailCountRef.current += 1;
        setOrbPhase('idle');
        if (consecutiveFailCountRef.current >= 3) {
          const angryLine = pickVariedLine(LOCKOUT_BANTER_POOL, lastLockoutBanterIdxRef);
          lastLockoutMessageRef.current = angryLine;
          startDrinkCooldown(10);
          hapticTap(35);
          showToast({
            id: Date.now(),
            title: 'Denzel · Tea break warning',
            reply: angryLine,
            transcript: transcriptText || undefined,
            changes: [],
            conflicts: [],
            conflictStatus: 'kept',
            action: 'none',
            canUndo: false,
            isError: true,
            isLockout: true,
          });
        } else {
          const apiRepeat =
            typeof data.reply === 'string' &&
            data.reply.trim().length > 18 &&
            !/^repeat please/i.test(data.reply.trim()) &&
            !/^sorted/i.test(data.reply.trim())
              ? data.reply.trim()
              : pickVariedLine(REPEAT_BANTER_POOL, lastRepeatBanterIdxRef);

          showToast({
            id: Date.now(),
            title: 'Sorry, bab · Repeat please',
            reply: apiRepeat,
            transcript: transcriptText || undefined,
            changes: [],
            conflicts: [],
            conflictStatus: 'kept',
            action: 'none',
            canUndo: false,
            isRepeat: true,
          });
        }
      } else if (isPureChat) {
        consecutiveFailCountRef.current = 0;
        setOrbPhase('idle');
        showToast({
          id: Date.now(),
          title: 'Denzel',
          reply:
            typeof data.reply === 'string' && data.reply.trim()
              ? data.reply.trim()
              : "Bostin', bab! Kettle's on and I'm ready to graft!",
          transcript: transcriptText || undefined,
          sanityWarning: sanityWarningText || undefined,
          changes: [],
          conflicts: [],
          conflictStatus: 'kept',
          action: 'none',
          canUndo: false,
          isChat: true,
        });
      } else {
        consecutiveFailCountRef.current = 0;
        setOrbPhase('sorted');

        if (action === 'signature') {
          setResultToast(null);
          onOpenSignature();
        } else if (action === 'preview') {
          setResultToast(null);
          onPreviewPdf();
        } else if (action === 'share') {
          setResultToast(null);
          onSharePdf();
        } else if (action === 'check') {
          setResultToast(null);
          onOpenCheck();
        } else if (sanityWarningText) {
          showToast({
            id: Date.now(),
            title: 'Denzel check',
            reply: replyText,
            transcript: transcriptText || undefined,
            sanityWarning: sanityWarningText,
            changes,
            conflicts: [],
            conflictStatus: 'kept',
            action,
            canUndo: changed,
            isSortedSuccess: true,
            defaultWrongHint: firstPatch?.value || transcriptText,
            defaultFieldHint: firstPatch?.fieldLabel || 'Work / Site',
          });
        } else {
          setResultToast(null);
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        if (abortReasonRef.current === 'user') {
          setOrbPhase('idle');
          return;
        }
        setOrbPhase('idle');
        showToast({
          id: Date.now(),
          title: 'Took too long, bab',
          reply: 'Server connection timed out — tap Retry.',
          changes: [],
          conflicts: [],
          conflictStatus: 'kept',
          action: 'none',
          canUndo: false,
          canRetry: Boolean(pendingRetryPayloadRef.current),
          isError: true,
        });
        return;
      }

      setOrbPhase('idle');
      showToast({
        id: Date.now(),
        title: 'Denzel error',
        reply: err instanceof Error ? err.message : 'Could not process that voice command.',
        changes: [],
        conflicts: [],
        conflictStatus: 'kept',
        action: 'none',
        canUndo: false,
        canRetry: Boolean(pendingRetryPayloadRef.current),
        isError: true,
      });
    } finally {
      window.clearTimeout(timeoutId);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const startLiveAudioVisualizer = (stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);
      audioCtxRef.current = ctx;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!audioCtxRef.current || phaseRef.current !== 'recording') return;
        analyser.getByteFrequencyData(dataArray);
        const bands = [2, 5, 9, 13, 18].map((bin) => {
          const val = dataArray[bin] ?? 0;
          return Math.min(1, Math.max(0.18, val / 185));
        });
        setAudioLevels(bands);
        audioRafRef.current = window.requestAnimationFrame(tick);
      };
      audioRafRef.current = window.requestAnimationFrame(tick);
    } catch {
      // Fallback to default wave bars if AudioContext is unavailable
    }
  };

  const startRecording = async () => {
    if (
      phaseRef.current === 'recording' ||
      phaseRef.current === 'grafting' ||
      startingRecordingRef.current
    ) {
      return;
    }
    setTypePromptOpen(false);
    setQuickFillOpen(false);
    if (cooldownSecondsRef.current > 0) {
      isHoldActiveRef.current = false;
      hapticTap(25);
      showToast({
        id: Date.now(),
        title: 'Denzel · Tea break warning',
        reply: lastLockoutMessageRef.current,
        changes: [],
        conflicts: [],
        conflictStatus: 'kept',
        action: 'none',
        canUndo: false,
        isError: true,
        isLockout: true,
      });
      return;
    }
    clearTimers();
    setResultToast(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      isHoldActiveRef.current = false;
      setOrbPhase('idle');
      showToast({
        id: Date.now(),
        title: 'Mic not supported',
        reply: 'This browser does not support voice recording. Use Reply below to type instead.',
        changes: [],
        conflicts: [],
        conflictStatus: 'kept',
        action: 'none',
        canUndo: false,
        isError: true,
        isChat: true,
      });
      return;
    }

    startingRecordingRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      startingRecordingRef.current = false;

      if (!isHoldActiveRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        setOrbPhase('idle');
        return;
      }

      const mimeType = pickSupportedAudioMimeType();
      const options: MediaRecorderOptions = { audioBitsPerSecond: 16000 };
      if (mimeType) options.mimeType = mimeType;

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, options);
      } catch {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
      }

      audioChunksRef.current = [];
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      if (navigator.wakeLock?.request) {
        navigator.wakeLock
          .request('screen')
          .then((sentinel) => {
            wakeLockRef.current = sentinel;
          })
          .catch(() => {
            // ignore unsupported wake lock
          });
      }

      recorder.start(250);
      setOrbPhase('recording');
      setRecordSeconds(0);
      hapticTap(14);
      startLiveAudioVisualizer(stream);

      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          if (s >= 59) {
            void handleStopRecordingAndRun();
            return 60;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      startingRecordingRef.current = false;
      isHoldActiveRef.current = false;
      stopMediaTracks();
      setOrbPhase('idle');
      showToast({
        id: Date.now(),
        title: 'Need mic permission',
        reply: 'Tap Allow to turn on your microphone, or tap Denzel briefly to type instead.',
        changes: [],
        conflicts: [],
        conflictStatus: 'kept',
        action: 'none',
        canUndo: false,
        isError: true,
      });
    }
  };

  const handleStopRecordingAndRun = async () => {
    const rec = mediaRecorderRef.current;
    if (!rec) {
      stopMediaTracks();
      setOrbPhase('idle');
      return;
    }

    const finalMime = rec.mimeType || 'audio/webm';
    setOrbPhase('grafting');
    hapticTap(10);

    const blob = await new Promise<Blob>((resolve) => {
      if (rec.state === 'inactive') {
        resolve(new Blob(audioChunksRef.current, { type: finalMime }));
        return;
      }
      rec.onstop = () => {
        resolve(new Blob(audioChunksRef.current, { type: finalMime }));
      };
      try {
        rec.stop();
      } catch {
        resolve(new Blob(audioChunksRef.current, { type: finalMime }));
      }
    });

    stopMediaTracks();
    audioChunksRef.current = [];
    setRecordSeconds(0);

    if (blob.size < 256) {
      setOrbPhase('idle');
      showToast({
        id: Date.now(),
        title: 'Clip too short',
        reply: 'Did not catch a peep, bab — hold Denzel while speaking, then release.',
        changes: [],
        conflicts: [],
        conflictStatus: 'kept',
        action: 'none',
        canUndo: false,
        isError: true,
      });
      return;
    }

    try {
      const base64 = await blobToBase64(blob);
      await sendToDenzel({ audioBase64: base64, audioMimeType: finalMime });
    } catch (err) {
      setOrbPhase('idle');
      showToast({
        id: Date.now(),
        title: 'Denzel error',
        reply: err instanceof Error ? err.message : 'Could not prepare that audio clip.',
        changes: [],
        conflicts: [],
        conflictStatus: 'kept',
        action: 'none',
        canUndo: false,
        isError: true,
      });
    }
  };

  const handleSendTypedCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = typeDraft.trim();
    if (!clean) return;
    setTypeDraft('');
    void sendToDenzel({ text: clean });
  };

  const handleSaveFixAndLearn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fixWrong.trim() || !fixRight.trim()) return;
    recordDenzelCorrection(fixWrong.trim(), fixRight.trim(), fixField || 'Work / Site');
    setFixSavedMsg('Saved! Denzel will use this next time.');
    setFixOpen(false);
    hapticTap(14);
  };

  const handleQuickFillWeek = (longWeek: boolean) => {
    const days = sheetRef.current.days.map((row, idx) => {
      if (longWeek) {
        const start = '07:00';
        const finish = '19:00';
        return {
          ...row,
          start,
          finish,
          lodge: '£50',
          hours: calculatePaperDayHours(start, finish),
        };
      }
      if (idx >= 5) {
        return blankPaperRow();
      }
      const start = '07:00';
      const finish = idx < 4 ? '19:00' : '16:30';
      const lodge = idx < 4 ? '£50' : '';
      return {
        ...row,
        start,
        finish,
        lodge,
        hours: calculatePaperDayHours(start, finish),
      };
    });
    onUpdateSheet({ ...sheetRef.current, totalLodge: '', totalHours: '', days });
    setQuickFillOpen(false);
    setOrbPhase('sorted');
    hapticTap(14);
  };

  const handleQuickCopyLastWeek = () => {
    const saved = lastSavedWeekRef.current;
    if (!saved) return;
    const cur = sheetRef.current;
    onUpdateSheet({
      ...cur,
      employee: cur.employee.trim() || saved.employee,
      foreman: cur.foreman.trim() || saved.foreman,
      totalLodge: '',
      totalHours: '',
      days: saved.days.map((d) => ({ ...d })),
    });
    setQuickFillOpen(false);
    setOrbPhase('sorted');
    hapticTap(14);
  };

  const handleQuickFillContinuedPm = () => {
    const cur = sheetRef.current;
    let updatedAny = false;
    const days = cur.days.map((row) => {
      if (row.amWork.trim() && !row.pmWork.trim()) {
        updatedAny = true;
        return { ...row, pmWork: 'Continued with the morning’s work.' };
      }
      return row;
    });
    if (!updatedAny) {
      setQuickFillOpen(false);
      return;
    }
    onUpdateSheet({ ...cur, days });
    setQuickFillOpen(false);
    setOrbPhase('sorted');
    hapticTap(14);
  };

  const handleOrbTap = () => {
    if (orbPhase === 'idle' || orbPhase === 'sorted') {
      hapticTap(10);
      setResultToast(null);
      setTypePromptOpen(false);
      setQuickFillOpen((prev) => !prev);
      return;
    }
    if (orbPhase === 'recording') {
      void handleStopRecordingAndRun();
      return;
    }
    if (orbPhase === 'grafting') {
      stopThinkingRequest();
    }
  };

  const handleRetryPending = () => {
    const saved = pendingRetryPayloadRef.current;
    if (!saved) return;
    void sendToDenzel(saved);
  };

  const handleResolveConflict = (overwrite: boolean) => {
    if (!resultToast || resultToast.conflictStatus !== 'pending') return;
    if (overwrite) {
      const { nextSheet, changed, aiPatches } = applyConflictPatchesToSheet(
        sheetRef.current,
        resultToast.conflicts
      );
      if (changed) {
        onUpdateSheet(nextSheet);
        if (aiPatches.length > 0) {
          onAiPatchedFields?.(aiPatches);
        }
      }
    }
    clearTimers();
    setResultToast(null);
    setOrbPhase('sorted');
    hapticTap(14);
  };

  const formatTimer = (secs: number) =>
    `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  if (!visible) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 360;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 760;
  const openOnLeft = pos.x + ORB_SIZE / 2 > vw / 2;
  const emptyPmCount = sheet.days.filter((r) => r.amWork.trim() && !r.pmWork.trim()).length;
  const toastPositionStyle: React.CSSProperties =
    pos.y > 190
      ? { bottom: `${Math.max(128, vh - pos.y + 12)}px` }
      : { top: `${pos.y + ORB_SIZE + 12}px` };

  return (
    <>
      {/* Release hint / fallback Stop button while holding enlarged mic to dictate */}
      {orbPhase === 'recording' && (
        <div
          style={{
            top: `${Math.max(TOP_SAFE, pos.y + 9)}px`,
            ...(openOnLeft
              ? { right: `${Math.max(10, vw - pos.x + 22)}px` }
              : { left: `${Math.max(10, pos.x + ORB_SIZE + 22)}px` }),
          }}
          className="fixed z-40"
        >
          <button
            type="button"
            onClick={() => {
              isHoldActiveRef.current = false;
              void handleStopRecordingAndRun();
            }}
            aria-label="Release to send voice command"
            className="min-h-[40px] px-3 rounded-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-extrabold shadow-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
          >
            <Square className="w-3 h-3 fill-rose-600 text-rose-600 dark:fill-rose-400 dark:text-rose-400 shrink-0" />
            <span>Release to send</span>
          </button>
        </div>
      )}

      {/* Thinking Pill + Interactive Stop Button ("Denzel grafting" + Stop) */}
      {orbPhase === 'grafting' && (
        <div
          style={{
            top: `${Math.max(TOP_SAFE, pos.y + 9)}px`,
            ...(openOnLeft
              ? { right: `${Math.max(10, vw - pos.x + 8)}px` }
              : { left: `${Math.max(10, pos.x + ORB_SIZE + 8)}px` }),
          }}
          className="fixed z-40 h-[40px] px-1 pl-3 rounded-full bg-[#162d4b] dark:bg-slate-900 text-white border border-white/20 dark:border-slate-700 shadow-2xl inline-flex items-center gap-2 whitespace-nowrap"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
          <span className="text-xs font-extrabold">Denzel grafting</span>
          <button
            type="button"
            onClick={stopThinkingRequest}
            aria-label="Stop Denzel"
            className="h-[32px] px-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>Stop</span>
          </button>
        </div>
      )}

      {/* Floating Repeat / Chat / Warning / Conflict / Error Card */}
      {resultToast && orbPhase !== 'recording' && orbPhase !== 'grafting' && (
        <div
          style={toastPositionStyle}
          className={`fixed inset-x-3 sm:left-auto sm:right-4 sm:w-[340px] z-40 rounded-2xl shadow-2xl p-3 space-y-2 border ${
            resultToast.isLockout
              ? 'bg-rose-50 dark:bg-rose-950/95 border-rose-500 dark:border-rose-600'
              : resultToast.isChat
                ? 'bg-[#162d4b] dark:bg-slate-900 border-amber-400/70 dark:border-amber-500/70'
                : resultToast.isRepeat
                  ? 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700/80'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {resultToast.isError ? (
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              ) : resultToast.isChat ? (
                <MessageCircle className="w-4 h-4 text-amber-400 shrink-0" />
              ) : resultToast.isRepeat ? (
                <RotateCcw className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : resultToast.conflicts.length > 0 && resultToast.conflictStatus === 'pending' ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span
                className={`text-xs font-extrabold truncate ${
                  resultToast.isError
                    ? 'text-rose-700 dark:text-rose-300'
                    : resultToast.isChat
                      ? 'text-amber-300'
                      : resultToast.isRepeat ||
                          (resultToast.conflicts.length > 0 &&
                            resultToast.conflictStatus === 'pending')
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {resultToast.title}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setResultToast(null)}
              aria-label="Close"
              className={`min-h-[30px] min-w-[30px] -mt-1 -mr-1 rounded-lg flex items-center justify-center cursor-pointer shrink-0 ${
                resultToast.isChat
                  ? 'text-white/70 hover:text-white hover:bg-white/10'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {resultToast.transcript && (
            <p className={`text-[11px] italic leading-snug ${
              resultToast.isChat ? 'text-white/75' : 'text-slate-500 dark:text-slate-400'
            }`}>
              Heard: &ldquo;{resultToast.transcript}&rdquo;
            </p>
          )}

          <p
            className={`${
              resultToast.isLockout
                ? 'text-[13px] font-extrabold text-rose-900 dark:text-rose-100'
                : resultToast.isChat
                  ? 'text-[13px] font-semibold text-white'
                  : resultToast.isRepeat
                    ? 'text-sm font-bold text-slate-800 dark:text-slate-100'
                    : 'text-xs font-semibold text-slate-800 dark:text-slate-100'
            } leading-snug`}
          >
            {resultToast.reply}
          </p>

          {resultToast.sanityWarning && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 flex items-start gap-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{resultToast.sanityWarning}</span>
            </div>
          )}

          {resultToast.isLockout && cooldownSeconds > 0 && (
            <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
              Try again in {cooldownSeconds}s.
            </p>
          )}

          {resultToast.changes.length > 0 && (
            <div className="pt-1 border-t border-slate-200/80 dark:border-slate-800 space-y-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 max-h-28 overflow-y-auto">
              {resultToast.changes.map((line, i) => (
                <div key={`rc-${i}`} className="flex items-start gap-1">
                  <Check className="w-3 h-3 mt-0.5 shrink-0" />
                  <span>{line}</span>
                </div>
              ))}
            </div>
          )}

          {/* Conflict resolution prompt if existing cells differ */}
          {resultToast.conflicts.length > 0 && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/35 p-2 space-y-1.5">
              <div className="space-y-0.5 text-[11px] text-amber-950 dark:text-amber-100">
                {resultToast.conflicts.map((c, idx) => (
                  <div key={`cf-${idx}`}>
                    <strong>
                      {c.dayLabel} {c.fieldLabel}:
                    </strong>{' '}
                    <span className="line-through opacity-70">{c.oldValue}</span> →{' '}
                    <span className="font-bold">{c.newValue}</span>
                  </div>
                ))}
              </div>
              {resultToast.conflictStatus === 'pending' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleResolveConflict(false)}
                    className="min-h-[34px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Keep old
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolveConflict(true)}
                    className="min-h-[34px] rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-extrabold cursor-pointer"
                  >
                    Overwrite
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Inline Fix & Learn teaching form */}
          {fixOpen && (
            <form
              onSubmit={handleSaveFixAndLearn}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 p-2.5 space-y-1.5"
            >
              <div className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                <GraduationCap className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
                <span>Teach Denzel the right spelling / word</span>
              </div>
              <input
                type="text"
                maxLength={160}
                value={fixWrong}
                onChange={(e) => setFixWrong(e.target.value)}
                placeholder="What Denzel wrote / heard"
                aria-label="Wrong value"
                className="w-full min-h-[34px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
              />
              <input
                type="text"
                maxLength={160}
                value={fixRight}
                onChange={(e) => setFixRight(e.target.value)}
                placeholder="What it should be (e.g. Tesco Express)"
                aria-label="Correct value"
                autoFocus
                className="w-full min-h-[34px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setFixOpen(false)}
                  className="min-h-[30px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!fixWrong.trim() || !fixRight.trim()}
                  className="min-h-[30px] px-3 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] disabled:opacity-40 text-white text-[11px] font-extrabold cursor-pointer"
                >
                  Save Fix
                </button>
              </div>
            </form>
          )}

          {fixSavedMsg && (
            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              {fixSavedMsg}
            </p>
          )}

          {/* Quick Retry, Undo, Reply, Fix & Learn, Brain & Action Row */}
          {(resultToast.canRetry ||
            resultToast.canUndo ||
            resultToast.action !== 'none' ||
            resultToast.isSortedSuccess ||
            resultToast.isChat ||
            resultToast.isRepeat) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {resultToast.canRetry && (
                <button
                  type="button"
                  onClick={handleRetryPending}
                  className="min-h-[34px] px-3 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
              {resultToast.canUndo && undoCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onUndo();
                    setResultToast(null);
                  }}
                  className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Undo</span>
                </button>
              )}
              {(resultToast.isSortedSuccess || resultToast.isChat || resultToast.isRepeat) && (
                <button
                  type="button"
                  onClick={openQuietTypePrompt}
                  className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    resultToast.isChat
                      ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Keyboard className="w-3 h-3" />
                  <span>Reply</span>
                </button>
              )}
              {(resultToast.isSortedSuccess || resultToast.transcript) && !fixOpen && (
                <button
                  type="button"
                  onClick={() => {
                    if (toastDismissTimerRef.current !== null) {
                      window.clearTimeout(toastDismissTimerRef.current);
                      toastDismissTimerRef.current = null;
                    }
                    setFixOpen(true);
                  }}
                  className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    resultToast.isChat
                      ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                      : 'border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  <GraduationCap className="w-3 h-3" />
                  <span>Fix &amp; Learn</span>
                </button>
              )}
              {onOpenBrain && (resultToast.isSortedSuccess || resultToast.isChat) && (
                <button
                  type="button"
                  onClick={() => {
                    setResultToast(null);
                    onOpenBrain();
                  }}
                  className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    resultToast.isChat
                      ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Brain className="w-3 h-3" />
                  <span>Brain</span>
                </button>
              )}
              {(resultToast.action === 'share' ||
                (resultToast.action === 'check' && sheetStatus.isSorted)) && (
                <button
                  type="button"
                  onClick={() => {
                    setResultToast(null);
                    onSharePdf();
                  }}
                  className="min-h-[32px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Share2 className="w-3 h-3" />
                  <span>Share PDF</span>
                </button>
              )}
              {resultToast.action === 'preview' && (
                <button
                  type="button"
                  onClick={() => {
                    setResultToast(null);
                    onPreviewPdf();
                  }}
                  className="min-h-[32px] px-3 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] text-white text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Eye className="w-3 h-3" />
                  <span>Preview PDF</span>
                </button>
              )}
              {resultToast.action === 'check' && !sheetStatus.isSorted && (
                <button
                  type="button"
                  onClick={() => {
                    setResultToast(null);
                    onOpenCheck();
                  }}
                  className="min-h-[32px] px-3 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] text-white text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Check ({sheetStatus.missingCount} missing)</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Quiet Type-to-Denzel Floating Input Bar */}
      {typePromptOpen && (
        <form
          onSubmit={handleSendTypedCommand}
          style={{
            bottom:
              keyboardOffset > 40
                ? `${keyboardOffset + 8}px`
                : 'calc(66px + env(safe-area-inset-bottom, 0px))',
          }}
          className="fixed left-2.5 right-2.5 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-md z-[63] rounded-2xl bg-white dark:bg-slate-900 border border-[#162d4b]/25 dark:border-amber-500/40 shadow-2xl p-2 flex items-center gap-1.5"
        >
          <Keyboard className="w-4 h-4 text-[#162d4b] dark:text-amber-400 shrink-0 ml-1" />
          <input
            type="text"
            value={typeDraft}
            onChange={(e) => setTypeDraft(e.target.value)}
            placeholder="Tell Denzel (e.g. Mon-Thu 7-7 Tesco, or Remember...)"
            aria-label="Type command for Denzel"
            autoFocus
            className="flex-1 min-w-0 min-h-[38px] px-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#162d4b] dark:focus:ring-amber-400"
          />
          <button
            type="submit"
            disabled={!typeDraft.trim()}
            aria-label="Send to Denzel"
            className="min-h-[38px] px-3 rounded-xl bg-[#162d4b] hover:bg-[#1e3d66] disabled:opacity-40 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTypePromptOpen(false)}
            aria-label="Close type bar"
            className="min-h-[38px] min-w-[34px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* Quick Fill Thumb Popover (Short Tap on Denzel Orb) */}
      {quickFillOpen && orbPhase !== 'recording' && orbPhase !== 'grafting' && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setQuickFillOpen(false)}
            className="fixed inset-0 z-[38]"
          />
          <div
            role="dialog"
            aria-label="Quick fill menu"
            style={toastPositionStyle}
            className="fixed inset-x-3 sm:left-auto sm:right-4 sm:w-[330px] z-40 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Zap className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
                <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                  Quick Fill
                </span>
              </div>
              <button
                type="button"
                onClick={() => setQuickFillOpen(false)}
                aria-label="Close quick fill"
                className="min-h-[28px] min-w-[28px] -mr-1 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickFillWeek(false)}
                className="min-h-[52px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-left flex flex-col justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-transform"
              >
                <span className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1">
                  <Clock className="w-3 h-3 text-[#162d4b] dark:text-amber-400 shrink-0" />
                  <span>Standard Week</span>
                </span>
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Mon–Fri · 51.5h + £200
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleQuickFillWeek(true)}
                className="min-h-[52px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-left flex flex-col justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-transform"
              >
                <span className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1">
                  <CalendarRange className="w-3 h-3 text-[#162d4b] dark:text-amber-400 shrink-0" />
                  <span>Long Week</span>
                </span>
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Mon–Sun · 77h + £350
                </span>
              </button>

              <button
                type="button"
                disabled={!lastSavedWeek}
                onClick={handleQuickCopyLastWeek}
                className="min-h-[52px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-left flex flex-col justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-transform"
              >
                <span className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1">
                  <Copy className="w-3 h-3 text-[#162d4b] dark:text-amber-400 shrink-0" />
                  <span>Copy Last Week</span>
                </span>
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                  {lastSavedWeek ? 'Reuse saved days' : 'No saved week yet'}
                </span>
              </button>

              <button
                type="button"
                disabled={emptyPmCount === 0}
                onClick={handleQuickFillContinuedPm}
                className="min-h-[52px] px-2.5 py-2 rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/40 disabled:opacity-45 disabled:cursor-not-allowed text-left flex flex-col justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-transform"
              >
                <span className="text-xs font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Fill Empty PM</span>
                </span>
                <span className="text-[10px] font-semibold text-emerald-700/80 dark:text-emerald-300/80 truncate">
                  {emptyPmCount > 0
                    ? `Continued... (${emptyPmCount}d)`
                    : 'No empty PM after AM'}
                </span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Draggable Multifunctional Denzel Orb (Tap: Quick Fill · Hold & release: Enlarged Push-to-talk · Drag: Move) */}
      <button
        type="button"
        title="Tap for Quick Fill · Hold to speak (release to send) · Drag to move"
        aria-label={
          orbPhase === 'recording'
            ? 'Release to stop recording and analyze'
            : orbPhase === 'grafting'
              ? 'Stop Denzel'
              : orbPhase === 'sorted'
                ? 'Denzel sorted — hold to speak or tap for Quick Fill'
                : 'Hold to speak or tap for Quick Fill'
        }
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          suppressNextClickRef.current = false;
          cancelVoiceHoldTimer();
          isHoldActiveRef.current = false;
          dragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            originX: posRef.current.x,
            originY: posRef.current.y,
            moved: false,
            holdRecordingStarted: false,
          };
          setDragging(true);
          if (phaseRef.current === 'idle' || phaseRef.current === 'sorted') {
            voiceHoldTimerRef.current = window.setTimeout(() => {
              voiceHoldTimerRef.current = null;
              if (dragRef.current && !dragRef.current.moved) {
                dragRef.current.holdRecordingStarted = true;
                isHoldActiveRef.current = true;
                suppressNextClickRef.current = true;
                void startRecording();
              }
            }, 200);
          }
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore if unsupported
          }
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d || d.pointerId !== e.pointerId) return;
          if (d.holdRecordingStarted) return;
          const dx = e.clientX - d.startX;
          const dy = e.clientY - d.startY;
          if (!d.moved && Math.hypot(dx, dy) > 8) {
            d.moved = true;
            cancelVoiceHoldTimer();
          }
          if (d.moved) {
            setPos(clampOrbPosition({ x: d.originX + dx, y: d.originY + dy }));
          }
        }}
        onPointerUp={(e) => {
          cancelVoiceHoldTimer();
          isHoldActiveRef.current = false;
          const d = dragRef.current;
          dragRef.current = null;
          setDragging(false);
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            // ignore
          }
          if (!d) return;
          if (d.holdRecordingStarted) {
            suppressNextClickRef.current = true;
            if (phaseRef.current === 'recording' || mediaRecorderRef.current) {
              void handleStopRecordingAndRun();
            }
            return;
          }
          if (d.moved) {
            suppressNextClickRef.current = true;
            hasCustomPosRef.current = true;
            try {
              localStorage.setItem(ORB_POS_STORAGE_KEY, JSON.stringify(posRef.current));
            } catch {
              // ignore storage errors
            }
          }
        }}
        onPointerCancel={() => {
          cancelVoiceHoldTimer();
          isHoldActiveRef.current = false;
          const wasHolding = Boolean(dragRef.current?.holdRecordingStarted);
          dragRef.current = null;
          setDragging(false);
          if (wasHolding && (phaseRef.current === 'recording' || mediaRecorderRef.current)) {
            void handleStopRecordingAndRun();
          }
        }}
        onClick={() => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          handleOrbTap();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
        }}
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0) scale(${
            orbPhase === 'recording' ? 1.52 : 1
          })`,
          width: `${ORB_SIZE}px`,
          height: `${ORB_SIZE}px`,
        }}
        className={`fixed top-0 left-0 origin-center rounded-full border-2 flex flex-col items-center justify-center touch-none select-none cursor-grab active:cursor-grabbing ${
          orbPhase === 'recording'
            ? 'z-50 bg-rose-600 text-white border-rose-100 ring-8 ring-rose-500/35'
            : cooldownSeconds > 0
              ? 'z-40 bg-rose-700 text-white border-rose-200 ring-4 ring-rose-500/45'
              : orbPhase === 'sorted'
                ? 'z-40 bg-emerald-600 text-white border-white/95 ring-4 ring-emerald-400/35'
                : orbPhase === 'grafting'
                  ? 'z-40 bg-[#162d4b] text-white border-rose-300/90 ring-4 ring-rose-500/35'
                  : 'z-40 bg-[#162d4b] hover:bg-[#1e3d66] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 border-white/90 dark:border-slate-900'
        } ${
          dragging && orbPhase !== 'recording'
            ? 'shadow-2xl'
            : 'shadow-2xl transition-[transform,background-color,border-color,box-shadow] duration-150 ease-out'
        }`}
      >
        {orbPhase === 'recording' && (
          <span
            aria-hidden="true"
            className="absolute -inset-2 rounded-full bg-rose-500/30 animate-ping pointer-events-none"
          />
        )}
        <div
          aria-hidden="true"
          className="relative h-[22px] w-full flex items-center justify-center pointer-events-none shrink-0"
        >
          {orbPhase === 'recording' ? (
            <div className="flex items-center justify-center gap-[3px] h-[18px]">
              {audioLevels.map((lvl, idx) => (
                <span
                  key={`wb-${idx}`}
                  style={{ height: `${Math.round(5 + lvl * 13)}px` }}
                  className="w-[3px] rounded-full bg-white transition-[height] duration-75"
                />
              ))}
            </div>
          ) : cooldownSeconds > 0 ? (
            <AlertTriangle className="w-[18px] h-[18px]" />
          ) : orbPhase === 'grafting' ? (
            <Square className="w-[16px] h-[16px] fill-rose-400 text-rose-400" />
          ) : orbPhase === 'sorted' ? (
            <Check className="w-[21px] h-[21px] stroke-[2.75]" />
          ) : (
            <Mic className="w-[18px] h-[18px]" />
          )}
        </div>
        <span className="relative h-[12px] w-full flex items-center justify-center text-[9px] font-extrabold tabular-nums leading-none tracking-tight mt-0.5 pointer-events-none shrink-0">
          {orbPhase === 'recording'
            ? formatTimer(recordSeconds)
            : cooldownSeconds > 0
              ? `${cooldownSeconds}s`
              : orbPhase === 'grafting'
                ? 'Stop'
                : orbPhase === 'sorted'
                  ? 'Sorted'
                  : 'Denzel'}
        </span>
      </button>
    </>
  );
};
