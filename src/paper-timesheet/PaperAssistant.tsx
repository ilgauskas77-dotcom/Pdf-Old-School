import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  Loader2,
  MessageCircle,
  Mic,
  RefreshCw,
  RotateCcw,
  Share2,
  Square,
  X,
} from 'lucide-react';
import {
  PAPER_SHORT_DAYS,
  blankPaperRow,
  calculatePaperDayHours,
  clonePaperSheet,
  formatHoursDisplay,
  formatLodgeOnBlur,
  formatLongDate,
  formatTimeOnBlur,
  getMondayIso,
  loadPaperSitePresets,
  loadPaperWorkCategories,
  normalizeSiteLocation,
} from './storage';
import type { PaperDayRow, PaperSheetData } from './types';

const ORB_POS_STORAGE_KEY = 'spv-paper-app-assistant-orb-v3';
const DENZEL_MEMORY_STORAGE_KEY = 'spv-paper-app-denzel-memory-v1';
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

function loadDenzelMemory(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DENZEL_MEMORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string')
      .map((x) => x.trim().slice(0, 180))
      .filter(Boolean)
      .slice(0, 20);
  } catch {
    return [];
  }
}

function saveDenzelMemory(items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(DENZEL_MEMORY_STORAGE_KEY, JSON.stringify(items.slice(0, 20)));
  } catch {
    // ignore storage errors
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

  return { next: next.slice(0, 20), changed };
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
  reply?: string;
  action?: AssistantActionType;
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
}

export interface PaperDenzelAssistantProps {
  visible: boolean;
  sheet: PaperSheetData;
  lastSavedWeek?: PaperSheetData | null;
  undoCount: number;
  sheetStatus: SheetStatusSnapshot;
  onUpdateSheet: (next: PaperSheetData) => void;
  onUndo: () => void;
  onOpenCheck: () => void;
  onSharePdf: () => void;
  onPreviewPdf: () => void;
  onOpenSignature: () => void;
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
} {
  const next = clonePaperSheet(current);
  const changes: string[] = [];
  const conflicts: ConflictFieldPatch[] = [];

  const header = data.headerUpdates;
  if (header && typeof header === 'object') {
    if (typeof header.employee === 'string' && header.employee.trim()) {
      const val = header.employee.trim().slice(0, 80);
      if (val !== next.employee) {
        next.employee = val;
        changes.push(`Employee: ${val}`);
      }
    }
    if (typeof header.foreman === 'string' && header.foreman.trim()) {
      const val = header.foreman.trim().slice(0, 80);
      if (val !== next.foreman) {
        next.foreman = val;
        changes.push(`Foreman: ${val}`);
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

  return { nextSheet: next, changes, changed: changes.length > 0, conflicts };
}

function applyConflictPatchesToSheet(
  current: PaperSheetData,
  conflicts: ConflictFieldPatch[]
): { nextSheet: PaperSheetData; changes: string[]; changed: boolean } {
  const next = clonePaperSheet(current);
  const changes: string[] = [];
  let touchedHoursOrLodge = false;
  const touchedTimeDays = new Set<number>();

  for (const c of conflicts) {
    const row = next.days[c.dayIndex];
    if (!row) continue;
    row[c.field] = c.newValue;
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

  return { nextSheet: next, changes, changed: changes.length > 0 };
}

const WAVE_BAR_CLASSES = [
  'animate-[pulse_0.65s_ease-in-out_infinite] h-[9px]',
  'animate-[pulse_0.55s_ease-in-out_0.1s_infinite] h-[15px]',
  'animate-[pulse_0.60s_ease-in-out_0.2s_infinite] h-[18px]',
  'animate-[pulse_0.55s_ease-in-out_0.3s_infinite] h-[14px]',
  'animate-[pulse_0.65s_ease-in-out_0.15s_infinite] h-[9px]',
] as const;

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
  undoCount,
  sheetStatus,
  onUpdateSheet,
  onUndo,
  onOpenCheck,
  onSharePdf,
  onPreviewPdf,
  onOpenSignature,
}) => {
  const [pos, setPos] = useState<OrbPosition>(() => loadInitialOrbPosition());
  const [dragging, setDragging] = useState(false);
  const [orbPhase, setOrbPhase] = useState<OrbPhase>('idle');
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [resultToast, setResultToast] = useState<ResultToastState | null>(null);
  const [memory, setMemory] = useState<string[]>(() => loadDenzelMemory());

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const sortedResetTimerRef = useRef<number | null>(null);
  const toastDismissTimerRef = useRef<number | null>(null);
  const cooldownTimerRef = useRef<number | null>(null);
  const consecutiveFailCountRef = useRef(0);
  const lastRepeatBanterIdxRef = useRef(-1);
  const lastLockoutBanterIdxRef = useRef(-1);
  const lastLockoutMessageRef = useRef<string>(LOCKOUT_BANTER_POOL[0]);
  const cooldownSecondsRef = useRef(0);
  cooldownSecondsRef.current = cooldownSeconds;
  const abortControllerRef = useRef<AbortController | null>(null);
  const abortReasonRef = useRef<'user' | 'timeout' | null>(null);
  const pendingRetryAudioRef = useRef<{ base64: string; mimeType: string } | null>(null);

  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const lastSavedWeekRef = useRef(lastSavedWeek);
  lastSavedWeekRef.current = lastSavedWeek;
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
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const stopMediaTracks = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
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
    if (!visible && phaseRef.current === 'recording') {
      cancelActiveRecording();
    }
  }, [visible]);

  useEffect(() => {
    return () => {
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
    if (!resultToast) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setResultToast(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resultToast]);

  const showToast = (nextToast: ResultToastState, autoDismissMs?: number) => {
    clearTimers();
    setResultToast(nextToast);
    if (
      autoDismissMs &&
      nextToast.conflicts.length === 0 &&
      nextToast.action === 'none' &&
      !nextToast.isError
    ) {
      toastDismissTimerRef.current = window.setTimeout(() => {
        setResultToast((cur) => (cur?.id === nextToast.id ? null : cur));
      }, autoDismissMs);
    }
  };

  const sendVoiceToDenzel = async (audioBase64: string, audioMimeType: string) => {
    pendingRetryAudioRef.current = { base64: audioBase64, mimeType: audioMimeType };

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

    const controller = new AbortController();
    abortControllerRef.current = controller;
    abortReasonRef.current = null;
    const timeoutId = window.setTimeout(() => {
      if (abortControllerRef.current === controller) {
        abortReasonRef.current = 'timeout';
        controller.abort();
      }
    }, 22000);

    try {
      const workCategories = loadPaperWorkCategories();
      const workPresets = workCategories.flatMap((c) => c.items).slice(0, 45);
      const sitePresets = loadPaperSitePresets().slice(0, 35);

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
          audioBase64,
          audioMimeType,
          sheet: sheetRef.current,
          lastSavedWeek: lastSavedWeekRef.current ?? undefined,
          sheetStatus: sheetStatusRef.current,
          mondayDates,
          sitePresets,
          workPresets,
          memory: memoryRef.current,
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

      pendingRetryAudioRef.current = null;

      const memDiff = mergeDenzelMemory(memoryRef.current, data.memorySave, data.memoryForget);
      if (memDiff.changed) {
        setMemory(memDiff.next);
        saveDenzelMemory(memDiff.next);
      }

      const { nextSheet, changes, changed, conflicts } = planAssistantUpdates(sheetRef.current, data);
      if (changed) {
        onUpdateSheet(nextSheet);
      }

      const action: AssistantActionType =
        data.action === 'check' ||
        data.action === 'share' ||
        data.action === 'preview' ||
        data.action === 'signature'
          ? data.action
          : 'none';

      const replyText = data.reply || 'Sorted, bab!';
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

      if (conflicts.length > 0) {
        consecutiveFailCountRef.current = 0;
        setOrbPhase('idle');
        showToast({
          id: Date.now(),
          title: 'Denzel asks',
          reply: replyText,
          changes,
          conflicts,
          conflictStatus: 'pending',
          action,
          canUndo: changed,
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
          changes: [],
          conflicts: [],
          conflictStatus: 'kept',
          action: 'none',
          canUndo: false,
          isChat: true,
        });
      } else {
        consecutiveFailCountRef.current = 0;
        setResultToast(null);
        setOrbPhase('sorted');
        sortedResetTimerRef.current = window.setTimeout(() => {
          setOrbPhase((cur) => (cur === 'sorted' ? 'idle' : cur));
        }, 2000);

        if (action === 'signature') {
          onOpenSignature();
        } else if (action === 'preview') {
          onPreviewPdf();
        } else if (action === 'share') {
          onSharePdf();
        } else if (action === 'check') {
          onOpenCheck();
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
          canRetry: Boolean(pendingRetryAudioRef.current),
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
        canRetry: Boolean(pendingRetryAudioRef.current),
        isError: true,
      });
    } finally {
      window.clearTimeout(timeoutId);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const startRecording = async () => {
    if (orbPhase === 'recording' || orbPhase === 'grafting') return;
    if (cooldownSecondsRef.current > 0) {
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
      setOrbPhase('idle');
      showToast({
        id: Date.now(),
        title: 'Mic not supported',
        reply: 'This browser does not support voice recording.',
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
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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

      recorder.start(250);
      setOrbPhase('recording');
      setRecordSeconds(0);
      hapticTap(12);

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
      stopMediaTracks();
      setOrbPhase('idle');
      showToast({
        id: Date.now(),
        title: 'Need mic permission',
        reply: 'Tap Allow to turn on your microphone, then hit Denzel again.',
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
        reply: 'Did not catch a peep, bab — tap Denzel and speak for at least 1 second.',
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
      await sendVoiceToDenzel(base64, finalMime);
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

  const handleOrbTap = () => {
    if (orbPhase === 'idle' || orbPhase === 'sorted') {
      void startRecording();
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
    const saved = pendingRetryAudioRef.current;
    if (!saved) return;
    void sendVoiceToDenzel(saved.base64, saved.mimeType);
  };

  const handleResolveConflict = (overwrite: boolean) => {
    if (!resultToast || resultToast.conflictStatus !== 'pending') return;
    if (overwrite) {
      const { nextSheet, changed } = applyConflictPatchesToSheet(
        sheetRef.current,
        resultToast.conflicts
      );
      if (changed) {
        onUpdateSheet(nextSheet);
      }
    }
    clearTimers();
    setResultToast(null);
    setOrbPhase('sorted');
    hapticTap(14);
    sortedResetTimerRef.current = window.setTimeout(() => {
      setOrbPhase((cur) => (cur === 'sorted' ? 'idle' : cur));
    }, 2000);
  };

  const formatTimer = (secs: number) =>
    `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  if (!visible) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 360;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 760;
  const openOnLeft = pos.x + ORB_SIZE / 2 > vw / 2;
  const toastPositionStyle: React.CSSProperties =
    pos.y > 190
      ? { bottom: `${Math.max(128, vh - pos.y + 12)}px` }
      : { top: `${pos.y + ORB_SIZE + 12}px` };

  return (
    <>
      {/* Quick Stop record button while recording (same action as tapping the mic orb) */}
      {orbPhase === 'recording' && (
        <div
          style={{
            top: `${Math.max(TOP_SAFE, pos.y + 9)}px`,
            ...(openOnLeft
              ? { right: `${Math.max(10, vw - pos.x + 8)}px` }
              : { left: `${Math.max(10, pos.x + ORB_SIZE + 8)}px` }),
          }}
          className="fixed z-40"
        >
          <button
            type="button"
            onClick={() => {
              void handleStopRecordingAndRun();
            }}
            aria-label="Stop recording and run"
            className="min-h-[40px] px-3 rounded-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-extrabold shadow-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
          >
            <Square className="w-3 h-3 fill-rose-600 text-rose-600 dark:fill-rose-400 dark:text-rose-400 shrink-0" />
            <span>Stop record</span>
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

          {/* Quick Retry, Undo & Check/Share Action Row */}
          {(resultToast.canRetry || resultToast.canUndo || resultToast.action !== 'none') && (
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

      {/* Draggable Multifunctional Denzel Orb */}
      <button
        type="button"
        aria-label={
          orbPhase === 'recording'
            ? 'Stop recording and run'
            : orbPhase === 'grafting'
              ? 'Stop Denzel'
              : orbPhase === 'sorted'
                ? 'Denzel sorted'
                : 'Denzel AI'
        }
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          suppressNextClickRef.current = false;
          dragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            originX: posRef.current.x,
            originY: posRef.current.y,
            moved: false,
          };
          setDragging(true);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore if unsupported
          }
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d || d.pointerId !== e.pointerId) return;
          const dx = e.clientX - d.startX;
          const dy = e.clientY - d.startY;
          if (!d.moved && Math.hypot(dx, dy) > 8) {
            d.moved = true;
          }
          if (d.moved) {
            setPos(clampOrbPosition({ x: d.originX + dx, y: d.originY + dy }));
          }
        }}
        onPointerUp={(e) => {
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
          dragRef.current = null;
          setDragging(false);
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
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
          width: `${ORB_SIZE}px`,
          height: `${ORB_SIZE}px`,
        }}
        className={`fixed top-0 left-0 z-40 rounded-full border-2 flex flex-col items-center justify-center touch-none select-none cursor-grab active:cursor-grabbing ${
          orbPhase === 'recording'
            ? 'bg-rose-600 text-white border-rose-200 ring-4 ring-rose-500/40'
            : cooldownSeconds > 0
              ? 'bg-rose-700 text-white border-rose-200 ring-4 ring-rose-500/45'
              : orbPhase === 'sorted'
                ? 'bg-emerald-600 text-white border-white/95 ring-4 ring-emerald-400/35'
                : orbPhase === 'grafting'
                  ? 'bg-[#162d4b] text-white border-rose-300/90 ring-4 ring-rose-500/35'
                  : 'bg-[#162d4b] hover:bg-[#1e3d66] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 border-white/90 dark:border-slate-900'
        } ${dragging ? 'shadow-2xl' : 'shadow-xl transition-colors duration-150'}`}
      >
        <div
          aria-hidden="true"
          className="h-[22px] w-full flex items-center justify-center pointer-events-none shrink-0"
        >
          {orbPhase === 'recording' ? (
            <div className="flex items-center justify-center gap-[3px] h-[18px]">
              {WAVE_BAR_CLASSES.map((cls, idx) => (
                <span key={`wb-${idx}`} className={`w-[3px] rounded-full bg-white ${cls}`} />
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
        <span className="h-[12px] w-full flex items-center justify-center text-[9px] font-extrabold tabular-nums leading-none tracking-tight mt-0.5 pointer-events-none shrink-0">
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
