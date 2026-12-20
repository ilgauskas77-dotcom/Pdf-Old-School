import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  AlertTriangle,
  Check,
  CheckCircle2,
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
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  DENZEL_BRAIN_UPDATED_EVENT,
  DENZEL_RUN_TEXT_COMMAND_EVENT,
  PAPER_SHORT_DAYS,
  appendDenzelChatTurns,
  appendDenzelCommandLog,
  blankPaperRow,
  buildLearnedPatternsFromHistory,
  calculatePaperDayHours,
  clonePaperSheet,
  computePaperAppTotals,
  formatHoursDisplay,
  formatLodgeOnBlur,
  formatLongDate,
  formatTimeOnBlur,
  getMondayIso,
  loadDenzelChatHistory,
  loadDenzelCorrections,
  loadDenzelMemoryList,
  loadDenzelWeeklyTemplates,
  loadPaperCisRate,
  loadPaperHourlyRate,
  loadPaperSitePresets,
  loadPaperWorkCategories,
  normalizeSiteLocation,
  recordDenzelCorrection,
  saveDenzelMemoryList,
  savePaperSitePresets,
  savePaperWorkCategories,
} from './storage';
import {
  clearOfflineQueueDb,
  enqueueOfflineCommandDb,
  loadOfflineQueueDb,
  removeOfflineCommandDb,
} from './denzelOfflineDb';
import { matchLocalDenzelCommand } from './denzelLocalCommands';
import {
  type DenzelSpeechPhase,
  getDenzelSpeechPhase,
  playDenzelSpeech,
  setIosAudioSessionType,
  stopDenzelSpeech,
  subscribeDenzelSpeechPhase,
  unlockDenzelPlaybackAudio,
} from './denzelVoice';
import type {
  DenzelWeeklyTemplate,
  PaperDayRow,
  PaperExpenseCategory,
  PaperExpenseItem,
  PaperSavedWeek,
  PaperSheetData,
  QueuedDenzelCommand,
} from './types';

const ORB_POS_STORAGE_KEY = 'spv-paper-app-assistant-orb-v3';
const ORB_SIZE = 58;
const TOP_SAFE = 58;
const FALLBACK_BOTTOM_SAFE = 122;
const EDGE_MARGIN = 18;

type OrbPhase = 'idle' | 'starting' | 'recording' | 'grafting' | 'sorted';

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

function clampOrbPosition(pos: OrbPosition, cachedBottomSafe?: number): OrbPosition {
  if (typeof window === 'undefined') return pos;
  const bottomSafe = cachedBottomSafe ?? getBottomSafeClearance();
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

type AssistantActionType =
  | 'none'
  | 'check'
  | 'share'
  | 'preview'
  | 'signature'
  | 'undo'
  | 'save_week'
  | 'clear_days'
  | 'clear_jobs'
  | 'clear_signature'
  | 'clear_all'
  | 'open_tools'
  | 'open_brain';

type ClearableDayField = 'lodge' | 'location' | 'amWork' | 'pmWork' | 'times' | 'offLabel';

interface AssistantDayUpdate {
  dayIndex: number;
  start?: string;
  finish?: string;
  lodge?: string;
  hours?: string;
  location?: string;
  amWork?: string;
  pmWork?: string;
  appendAmWork?: string;
  appendPmWork?: string;
  clearFields?: ClearableDayField[];
  copyFrom?: {
    source?: 'current' | 'lastWeek';
    dayIndex: number;
  };
  clearDay?: boolean;
  clearJobs?: boolean;
  offType?: 'none' | 'day' | 'weekend';
  overwriteConfirmed?: boolean;
}

interface AssistantApiResponse {
  understood?: boolean;
  intentType?: 'timesheet' | 'chat' | 'unclear';
  isBanter?: boolean;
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
  addSites?: string[];
  addWorkPresets?: string[];
  loadSavedWeekIndex?: number;
  headerUpdates?: {
    employee?: string;
    foreman?: string;
    weekOffset?: number;
    weekCommencing?: string;
  };
  clearHeaderFields?: Array<'employee' | 'foreman'>;
  dayUpdates?: AssistantDayUpdate[];
  expenseUpdates?: Array<{
    category?: PaperExpenseCategory;
    dayIndex?: number;
    description?: string;
    amount?: number;
    hours?: number;
  }>;
  removeExpenseIndices?: number[];
  clearExpenseCategory?: PaperExpenseCategory;
  clearExpenses?: boolean;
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

interface PaperDenzelAssistantProps {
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
  onOpenTools?: () => void;
  onSaveWeek?: () => void;
  onClearDaysOnly?: () => void;
  onClearJobsOnly?: () => void;
  onClearSignature?: () => void;
  onClearAll?: () => void;
  onLoadSavedWeekIndex?: (index: number) => void;
}

const DAY_FIELD_SHORT_LABELS: Record<keyof PaperDayRow, string> = {
  start: 'Start',
  finish: 'Finish',
  lodge: 'Lodge',
  hours: 'Hours',
  location: 'Site',
  amWork: 'AM work',
  pmWork: 'PM work',
  offLabel: 'Status',
};

function hapticTap(pattern: number | number[] = 12): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore unsupported vibration
    }
  }
}

function playCueOnContext(ctx: AudioContext | null): void {
  if (!ctx || ctx.state === 'closed') return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.055);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  } catch {
    // ignore unsupported Web Audio
  }
}

function detectSupportedAudioMimeType(): string {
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

const CACHED_AUDIO_MIME_TYPE =
  typeof window !== 'undefined' ? detectSupportedAudioMimeType() : '';

function pickSupportedAudioMimeType(): string {
  return CACHED_AUDIO_MIME_TYPE;
}

async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === 'function' && typeof btoa === 'function') {
    try {
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const chunkSize = 0x8000;
      const parts: string[] = [];
      for (let i = 0; i < bytes.length; i += chunkSize) {
        parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
      }
      return btoa(parts.join(''));
    } catch {
      // fall through to FileReader
    }
  }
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

function appendWorkNote(existing: string, addition: string): string {
  const cleanAdd = addition.trim().slice(0, 220);
  if (!cleanAdd) return existing;
  const cleanOld = existing.trim();
  if (!cleanOld) return cleanAdd;
  if (cleanOld.toLowerCase().includes(cleanAdd.toLowerCase().replace(/\.$/, ''))) {
    return cleanOld;
  }
  const base = cleanOld.replace(/\.+$/, '');
  const addBody = cleanAdd.charAt(0).toLowerCase() + cleanAdd.slice(1);
  return `${base}; ${addBody}`.slice(0, 350);
}

function mergeSavedPresetsFromAssistant(
  addSites?: string[],
  addWorkPresets?: string[]
): string[] {
  const added: string[] = [];
  if (Array.isArray(addSites) && addSites.length > 0) {
    const current = loadPaperSitePresets();
    let changed = false;
    const next = [...current];
    for (const raw of addSites) {
      const clean = normalizeSiteLocation(raw).slice(0, 140);
      if (!clean) continue;
      if (!next.some((item) => item.toLowerCase() === clean.toLowerCase())) {
        next.unshift(clean);
        added.push(`Saved site: ${clean.replace(/\r?\n+/g, ' · ')}`);
        changed = true;
      }
    }
    if (changed) savePaperSitePresets(next.slice(0, 40));
  }
  if (Array.isArray(addWorkPresets) && addWorkPresets.length > 0) {
    const cats = loadPaperWorkCategories();
    if (cats.length > 0) {
      let changed = false;
      const allExisting = cats.flatMap((c) => c.items).map((s) => s.toLowerCase());
      const customIdx = cats.findIndex((c) => /custom|other|general|saved/i.test(c.title));
      const targetIdx = customIdx >= 0 ? customIdx : 0;
      const nextCats = cats.map((c, idx) => (idx === targetIdx ? { ...c, items: [...c.items] } : c));
      for (const raw of addWorkPresets) {
        const clean = raw.trim().slice(0, 140);
        if (!clean) continue;
        if (!allExisting.includes(clean.toLowerCase())) {
          nextCats[targetIdx].items.unshift(clean);
          allExisting.push(clean.toLowerCase());
          added.push(`Saved task: ${clean}`);
          changed = true;
        }
      }
      if (changed) savePaperWorkCategories(nextCats);
    }
  }
  return added;
}

function planAssistantUpdates(
  current: PaperSheetData,
  data: AssistantApiResponse,
  lastSavedWeek: PaperSheetData | null = null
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

  if (Array.isArray(data.clearHeaderFields) && data.clearHeaderFields.length > 0) {
    for (const f of data.clearHeaderFields) {
      if (f === 'employee' && next.employee) {
        next.employee = '';
        changes.push('Cleared employee name');
      } else if (f === 'foreman' && next.foreman) {
        next.foreman = '';
        changes.push('Cleared foreman name');
      }
    }
  }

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
  // Snapshot original days so copyFrom/swap between two days in the same batch reads pre-edit values
  const originalDaysSnapshot = current.days.map((d) => ({ ...d }));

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

    // Apply declarative copyFrom before individual overrides so e.g. "same as Mon except no lodge" works seamlessly
    if (upd.copyFrom && typeof upd.copyFrom === 'object') {
      const srcIdx = Math.trunc(Number(upd.copyFrom.dayIndex));
      const srcSheetDays =
        upd.copyFrom.source === 'lastWeek' ? lastSavedWeek?.days : originalDaysSnapshot;
      const srcRow =
        srcSheetDays && Number.isInteger(srcIdx) && srcIdx >= 0 && srcIdx <= 6
          ? srcSheetDays[srcIdx]
          : undefined;
      if (srcRow) {
        const allowOverwriteCopy = Boolean(upd.overwriteConfirmed);
        const hasExistingTarget = Boolean(
          existingRow.start.trim() ||
            existingRow.finish.trim() ||
            existingRow.hours.trim() ||
            existingRow.location.trim() ||
            existingRow.amWork.trim() ||
            existingRow.pmWork.trim()
        );
        const srcTag = `${upd.copyFrom.source === 'lastWeek' ? 'last week ' : ''}${PAPER_SHORT_DAYS[srcIdx] ?? ''}`;
        if (!hasExistingTarget || allowOverwriteCopy) {
          next.days[idx] = { ...srcRow };
          touchedHoursOrLodge = true;
          changes.push(`${dayLabel}: Copied from ${srcTag.trim()}`);
        } else {
          // Fill only empty fields on target when overwrite isn't confirmed
          const merged = { ...existingRow };
          let filledAny = false;
          for (const key of ['start', 'finish', 'lodge', 'hours', 'location', 'amWork', 'pmWork'] as const) {
            if (!merged[key].trim() && srcRow[key].trim()) {
              merged[key] = srcRow[key];
              filledAny = true;
            }
          }
          if (filledAny) {
            delete merged.offLabel;
            next.days[idx] = merged;
            touchedHoursOrLodge = true;
            changes.push(`${dayLabel}: Filled blank fields from ${srcTag.trim()}`);
          }
        }
      }
    }

    const rowAfterCopy = next.days[idx];

    if (upd.offType === 'day' || upd.offType === 'weekend') {
      const targetOffLabel: PaperDayRow['offLabel'] =
        upd.offType === 'weekend' ? 'WEEKEND OFF' : 'DAY OFF';
      const allowOverwrite = Boolean(upd.overwriteConfirmed);
      const existingSummary = [
        rowAfterCopy.start.trim() && rowAfterCopy.finish.trim()
          ? `${rowAfterCopy.start.trim()}–${rowAfterCopy.finish.trim()}`
          : rowAfterCopy.hours.trim(),
        rowAfterCopy.location.trim().replace(/\r?\n+/g, ' '),
        rowAfterCopy.amWork.trim(),
      ]
        .filter(Boolean)
        .join(' · ');

      if (rowAfterCopy.offLabel === targetOffLabel && !existingSummary) {
        continue;
      }

      if (existingSummary && !allowOverwrite) {
        conflicts.push({
          dayIndex: idx,
          dayLabel,
          field: 'offLabel',
          fieldLabel: 'Status',
          oldValue: existingSummary,
          newValue: targetOffLabel,
        });
        continue;
      }

      next.days[idx] = { ...blankPaperRow(), offLabel: targetOffLabel };
      touchedHoursOrLodge = true;
      aiPatches.push({
        dayIndex: idx,
        field: 'offLabel',
        value: targetOffLabel,
        fieldLabel: 'Status',
      });
      changes.push(`${dayLabel}: ${targetOffLabel} watermark`);
      continue;
    }

    const row = { ...rowAfterCopy };
    if (Array.isArray(upd.clearFields) && upd.clearFields.length > 0) {
      const clearedLabels: string[] = [];
      for (const f of upd.clearFields) {
        if (f === 'lodge' && row.lodge) {
          row.lodge = '';
          touchedHoursOrLodge = true;
          clearedLabels.push('lodge');
        } else if (f === 'location' && row.location) {
          row.location = '';
          clearedLabels.push('site');
        } else if (f === 'amWork' && row.amWork) {
          row.amWork = '';
          clearedLabels.push('AM');
        } else if (f === 'pmWork' && row.pmWork) {
          row.pmWork = '';
          clearedLabels.push('PM');
        } else if (f === 'times' && (row.start || row.finish || row.hours)) {
          row.start = '';
          row.finish = '';
          row.hours = '';
          touchedHoursOrLodge = true;
          clearedLabels.push('times');
        } else if (f === 'offLabel' && row.offLabel) {
          delete row.offLabel;
          clearedLabels.push('off stamp');
        }
      }
      if (clearedLabels.length > 0) {
        changes.push(`${dayLabel}: Cleared ${clearedLabels.join(', ')}`);
      }
    }

    if (upd.clearJobs) {
      row.amWork = '';
      row.pmWork = '';
      changes.push(`${dayLabel}: Cleared AM & PM work`);
    }

    const allowOverwrite = Boolean(upd.overwriteConfirmed);
    let timesModified = false;

    const tryApplyField = (
      field: keyof PaperDayRow,
      incomingVal: string,
      displayLabel?: string
    ): boolean => {
      const existingVal = String(row[field] ?? '').trim();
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

      (row as unknown as Record<string, unknown>)[field] = incomingVal;
      delete row.offLabel;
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

    if (typeof upd.appendAmWork === 'string' && upd.appendAmWork.trim()) {
      const mergedAm = appendWorkNote(row.amWork, upd.appendAmWork);
      if (mergedAm !== row.amWork) {
        row.amWork = mergedAm;
        delete row.offLabel;
        aiPatches.push({ dayIndex: idx, field: 'amWork', value: mergedAm, fieldLabel: 'AM work' });
        changes.push(`${dayLabel} AM +: ${upd.appendAmWork.trim()}`);
      }
    }

    if (typeof upd.appendPmWork === 'string' && upd.appendPmWork.trim()) {
      const mergedPm = appendWorkNote(row.pmWork, upd.appendPmWork);
      if (mergedPm !== row.pmWork) {
        row.pmWork = mergedPm;
        delete row.offLabel;
        aiPatches.push({ dayIndex: idx, field: 'pmWork', value: mergedPm, fieldLabel: 'PM work' });
        changes.push(`${dayLabel} PM +: ${upd.appendPmWork.trim()}`);
      }
    }

    next.days[idx] = row;
  }

  if (touchedHoursOrLodge) {
    next.totalHours = '';
    next.totalLodge = '';
  }

  if (data.clearExpenses) {
    if (Array.isArray(next.extras) && next.extras.length > 0) {
      next.extras = [];
      changes.push('Cleared site expenses & travel');
    }
  } else {
    let workingExtras = Array.isArray(next.extras) ? [...next.extras] : [];
    if (data.clearExpenseCategory) {
      const before = workingExtras.length;
      workingExtras = workingExtras.filter((item) => item.category !== data.clearExpenseCategory);
      if (workingExtras.length !== before) {
        changes.push(`Cleared ${data.clearExpenseCategory} expenses`);
      }
    }
    if (Array.isArray(data.removeExpenseIndices) && data.removeExpenseIndices.length > 0) {
      const removeSet = new Set(
        data.removeExpenseIndices.filter((i) => Number.isInteger(i) && i >= 0)
      );
      const removedNames: string[] = [];
      workingExtras = workingExtras.filter((item, idx) => {
        if (removeSet.has(idx)) {
          removedNames.push(item.description || item.category);
          return false;
        }
        return true;
      });
      if (removedNames.length > 0) {
        changes.push(`Removed expense: ${removedNames.join(', ')}`);
      }
    }
    next.extras = workingExtras;
  }

  if (Array.isArray(data.expenseUpdates) && data.expenseUpdates.length > 0) {
    const existingExtras = Array.isArray(next.extras) ? [...next.extras] : [];
    for (const rawExp of data.expenseUpdates) {
      if (!rawExp || typeof rawExp !== 'object') continue;
      const cat: PaperExpenseCategory =
        rawExp.category === 'travel' ||
        rawExp.category === 'parking' ||
        rawExp.category === 'materials'
          ? rawExp.category
          : 'other';
      const amount =
        typeof rawExp.amount === 'number' && Number.isFinite(rawExp.amount) && rawExp.amount > 0
          ? Math.round(rawExp.amount * 100) / 100
          : 0;
      const hours =
        typeof rawExp.hours === 'number' && Number.isFinite(rawExp.hours) && rawExp.hours > 0
          ? Math.round(rawExp.hours * 100) / 100
          : 0;
      if (amount <= 0 && hours <= 0) continue;

      const dayIndex =
        typeof rawExp.dayIndex === 'number' &&
        Number.isInteger(rawExp.dayIndex) &&
        rawExp.dayIndex >= 0 &&
        rawExp.dayIndex <= 6
          ? rawExp.dayIndex
          : undefined;

      const defaultDesc =
        cat === 'travel'
          ? 'Travel time'
          : cat === 'parking'
            ? 'Site parking'
            : cat === 'materials'
              ? 'Materials'
              : 'Site expense';
      const description =
        typeof rawExp.description === 'string' && rawExp.description.trim()
          ? rawExp.description.trim().slice(0, 120)
          : defaultDesc;

      const item: PaperExpenseItem = {
        id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category: cat,
        ...(dayIndex !== undefined ? { dayIndex } : {}),
        description,
        amount,
        ...(hours > 0 ? { hours } : {}),
        createdAt: new Date().toISOString(),
      };
      existingExtras.push(item);

      const catTitle =
        cat === 'travel'
          ? 'Travel'
          : cat === 'parking'
            ? 'Parking'
            : cat === 'materials'
              ? 'Materials'
              : 'Expense';
      const dayTag =
        dayIndex !== undefined && PAPER_SHORT_DAYS[dayIndex] ? `${PAPER_SHORT_DAYS[dayIndex]} ` : '';
      const valTag = [
        hours > 0 ? `${hours}h` : '',
        amount > 0 ? `£${amount.toFixed(2)}` : '',
      ]
        .filter(Boolean)
        .join(' + ');
      changes.push(`+ ${dayTag}${catTitle}: ${valTag} (${description})`);
    }
    next.extras = existingExtras;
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
    if (c.field === 'offLabel') {
      const lbl = c.newValue === 'WEEKEND OFF' ? 'WEEKEND OFF' : 'DAY OFF';
      next.days[c.dayIndex] = { ...blankPaperRow(), offLabel: lbl };
      touchedHoursOrLodge = true;
      aiPatches.push({
        dayIndex: c.dayIndex,
        field: 'offLabel',
        value: lbl,
        fieldLabel: c.fieldLabel,
      });
      changes.push(`${c.dayLabel} ${c.fieldLabel}: ${lbl}`);
      continue;
    }
    (row as unknown as Record<string, unknown>)[c.field] = c.newValue;
    delete row.offLabel;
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

const WAVEFORM_BAR_INDICES = [0, 1, 2, 3, 4, 5] as const;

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

  return scored.slice(0, 3).map(({ tpl }) => ({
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

const PaperDenzelAssistantInner: React.FC<PaperDenzelAssistantProps> = ({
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
  onOpenTools,
  onSaveWeek,
  onClearDaysOnly,
  onClearJobsOnly,
  onClearSignature,
  onClearAll,
  onLoadSavedWeekIndex,
}) => {
  const [pos, setPos] = useState<OrbPosition>(() => loadInitialOrbPosition());
  const [viewportSize, setViewportSize] = useState<{ vw: number; vh: number }>(() => ({
    vw: typeof window !== 'undefined' ? window.innerWidth : 360,
    vh: typeof window !== 'undefined' ? window.innerHeight : 760,
  }));
  const [dragging, setDragging] = useState(false);
  const [orbPhase, setOrbPhase] = useState<OrbPhase>('idle');
  const [thinkingStage, setThinkingStage] = useState<'hearing' | 'grafting' | 'backup'>('grafting');
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [resultToast, setResultToast] = useState<ResultToastState | null>(null);
  const [memory, setMemory] = useState<string[]>(() => loadDenzelMemoryList());
  const [offlineQueue, setOfflineQueue] = useState<QueuedDenzelCommand[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [isSpeechSilent, setIsSpeechSilent] = useState(true);
  const isSpeechSilentRef = useRef(true);
  const waveformBarRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null, null, null]);
  const [typePromptOpen, setTypePromptOpen] = useState(false);
  const [typeDraft, setTypeDraft] = useState('');
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [fixOpen, setFixOpen] = useState(false);
  const [fixWrong, setFixWrong] = useState('');
  const [fixRight, setFixRight] = useState('');
  const [fixField, setFixField] = useState('Work / Site');
  const [fixSavedMsg, setFixSavedMsg] = useState('');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [speechPhase, setSpeechPhase] = useState<DenzelSpeechPhase>(() => getDenzelSpeechPhase());

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const vizStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const audioHighpassRef = useRef<BiquadFilterNode | null>(null);
  const audioLowpassRef = useRef<BiquadFilterNode | null>(null);
  const audioAnalyserRef = useRef<AnalyserNode | null>(null);
  const audioSilentGainRef = useRef<GainNode | null>(null);
  const audioRafRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const visualizerActiveRef = useRef(false);
  const selectedMimeRef = useRef('');
  const lastVizUiUpdateRef = useRef(0);
  const lastSilentStateRef = useRef(true);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const toastDismissTimerRef = useRef<number | null>(null);
  const cooldownTimerRef = useRef<number | null>(null);
  const voiceHoldTimerRef = useRef<number | null>(null);
  const isHoldActiveRef = useRef(false);
  const recordingModeRef = useRef<'handsfree' | 'hold'>('handsfree');
  const hasSpokenRef = useRef(false);
  const lastSpeechAtRef = useRef(0);
  const recordingStartedAtRef = useRef(0);
  const autoStopTriggeredRef = useRef(false);
  const startingRecordingRef = useRef(false);
  const stoppingRecordingRef = useRef(false);
  const consecutiveFailCountRef = useRef(0);
  const lastRepeatBanterIdxRef = useRef(-1);
  const lastLockoutBanterIdxRef = useRef(-1);
  const lastLockoutMessageRef = useRef<string>(LOCKOUT_BANTER_POOL[0]);
  const cooldownSecondsRef = useRef(0);
  cooldownSecondsRef.current = cooldownSeconds;
  const abortControllerRef = useRef<AbortController | null>(null);
  const abortReasonRef = useRef<'user' | 'timeout' | null>(null);
  const stageTimersRef = useRef<number[]>([]);
  const pendingRetryPayloadRef = useRef<{
    audioBlob?: Blob;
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
  const isSyncingQueueRef = useRef(false);
  const conflictPendingRef = useRef(false);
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
    bottomSafe: number;
    moved: boolean;
    holdRecordingStarted: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const setPhaseSync = (next: OrbPhase) => {
    phaseRef.current = next;
    setOrbPhase(next);
  };

  const ensureUnlockedAudioContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {
          // ignore resume errors before user gesture
        });
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const stopAudioVisualizer = () => {
    visualizerActiveRef.current = false;
    if (audioRafRef.current !== null) {
      window.cancelAnimationFrame(audioRafRef.current);
      audioRafRef.current = null;
    }
    if (silenceTimerRef.current !== null) {
      window.clearInterval(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (audioSourceRef.current) {
      try {
        audioSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      audioSourceRef.current = null;
    }
    if (audioHighpassRef.current) {
      try {
        audioHighpassRef.current.disconnect();
      } catch {
        // ignore
      }
      audioHighpassRef.current = null;
    }
    if (audioLowpassRef.current) {
      try {
        audioLowpassRef.current.disconnect();
      } catch {
        // ignore
      }
      audioLowpassRef.current = null;
    }
    if (audioAnalyserRef.current) {
      try {
        audioAnalyserRef.current.disconnect();
      } catch {
        // ignore
      }
      audioAnalyserRef.current = null;
    }
    if (audioSilentGainRef.current) {
      try {
        audioSilentGainRef.current.disconnect();
      } catch {
        // ignore
      }
      audioSilentGainRef.current = null;
    }
    if (vizStreamRef.current) {
      if (vizStreamRef.current !== mediaStreamRef.current) {
        vizStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      vizStreamRef.current = null;
    }
    lastSilentStateRef.current = true;
    isSpeechSilentRef.current = true;
    for (const bar of waveformBarRefs.current) {
      if (bar) bar.style.height = '3px';
    }
    setIsSpeechSilent(true);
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
    // Fully close mic AudioContext so iOS/Android immediately release play-and-record routing back to speaker
    if (audioCtxRef.current) {
      const ctxToClose = audioCtxRef.current;
      audioCtxRef.current = null;
      if (ctxToClose.state !== 'closed') {
        try {
          void ctxToClose.close().catch(() => {
            // ignore
          });
        } catch {
          // ignore
        }
      }
    }
    setIosAudioSessionType('playback');
  };

  const clearStageTimers = () => {
    for (const id of stageTimersRef.current) {
      window.clearTimeout(id);
    }
    stageTimersRef.current = [];
  };

  const clearTimers = () => {
    if (toastDismissTimerRef.current !== null) {
      window.clearTimeout(toastDismissTimerRef.current);
      toastDismissTimerRef.current = null;
    }
    clearStageTimers();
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
    setPhaseSync('idle');
    hapticTap(10);
  };

  const stopThinkingRequest = () => {
    if (abortControllerRef.current) {
      abortReasonRef.current = 'user';
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setPhaseSync('idle');
    hapticTap(10);
  };

  const cancelDenzelSpeech = () => {
    stopDenzelSpeech();
  };

  const speakDenzelReply = (rawText: string) => {
    setVoiceNotice('');
    void playDenzelSpeech(rawText).then((res) => {
      if (!res.ok) {
        if (res.reason === 'unsupported') {
          setVoiceNotice('Phone voice is not supported in this browser.');
        } else if (res.reason === 'blocked_iframe') {
          setVoiceNotice(
            'Phone voice is blocked inside preview frame — open timesheet.ilgo.fun directly and check phone silent switch.'
          );
        } else if (res.reason === 'tts_error') {
          setVoiceNotice(
            'Phone voice stayed silent — turn off phone Silent switch, check media volume, and try again.'
          );
        }
      }
    });
  };

  useEffect(() => {
    setSpeechPhase(getDenzelSpeechPhase());
    return subscribeDenzelSpeechPhase(setSpeechPhase);
  }, []);

  useEffect(() => {
    let active = true;
    void loadOfflineQueueDb().then((items) => {
      if (active) setOfflineQueue(items);
    });
    const onBrainUpdate = () => {
      setMemory(loadDenzelMemoryList());
      void loadOfflineQueueDb().then((items) => {
        if (active) setOfflineQueue(items);
      });
    };
    window.addEventListener(DENZEL_BRAIN_UPDATED_EVENT, onBrainUpdate);
    return () => {
      active = false;
      window.removeEventListener(DENZEL_BRAIN_UPDATED_EVENT, onBrainUpdate);
    };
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
      setViewportSize({ vw: window.innerWidth, vh: window.innerHeight });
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
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(lateTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) {
      cancelVoiceHoldTimer();
      isHoldActiveRef.current = false;
      setTypePromptOpen(false);
      if (phaseRef.current === 'recording') {
        cancelActiveRecording();
      }
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      cancelVoiceHoldTimer();
      cancelDenzelSpeech();
      isHoldActiveRef.current = false;
      stopMediaTracks();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        try {
          void audioCtxRef.current.close();
        } catch {
          // ignore
        }
        audioCtxRef.current = null;
      }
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
    if (!resultToast && !typePromptOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setResultToast(null);
        setTypePromptOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resultToast, typePromptOpen]);

  const showToast = (nextToast: ResultToastState, autoDismissMs?: number) => {
    clearTimers();
    setVoiceNotice('');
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
    setTypePromptOpen(true);
  };

  const queueOfflinePayload = async (payload: {
    audioBlob?: Blob;
    audioBase64?: string;
    audioMimeType?: string;
    text?: string;
  }) => {
    let audioBase64 = payload.audioBase64;
    if (!audioBase64 && payload.audioBlob) {
      try {
        audioBase64 = await blobToBase64(payload.audioBlob);
      } catch {
        audioBase64 = undefined;
      }
    }
    const nextQueue = await enqueueOfflineCommandDb({
      text: payload.text,
      audioBase64,
      audioMimeType: payload.audioMimeType,
    });
    setOfflineQueue(nextQueue);
    const msg = `No signal, bab — saved offline (#${nextQueue.length}). I'll send it straight through once signal comes back!`;
    showToast({
      id: Date.now(),
      title: 'Saved offline',
      reply: msg,
      changes: [],
      conflicts: [],
      conflictStatus: 'kept',
      action: 'none',
      canUndo: false,
    });
  };

  const sendToDenzel = async (payload: {
    audioBlob?: Blob;
    audioBase64?: string;
    audioMimeType?: string;
    text?: string;
    queueItemId?: string;
  }): Promise<boolean> => {
    // Instant local zero-latency execution (works offline too!)
    if (payload.text && !payload.audioBlob && !payload.audioBase64) {
      const localMatch = matchLocalDenzelCommand(payload.text, sheetRef.current);
      if (localMatch) {
        clearTimers();
        setTypePromptOpen(false);
        pendingRetryPayloadRef.current = null;
        if (payload.queueItemId) {
          setOfflineQueue(await removeOfflineCommandDb(payload.queueItemId));
        }
        hapticTap(16);
        setPhaseSync('sorted');
        if (localMatch.kind === 'action') {
          setResultToast(null);
          appendDenzelCommandLog({
            command: payload.text,
            reply: localMatch.reply,
            summary: localMatch.action,
            source: 'local',
          });
          if (localMatch.action === 'check') onOpenCheck();
          else if (localMatch.action === 'preview') onPreviewPdf();
          else if (localMatch.action === 'share') onSharePdf();
          else if (localMatch.action === 'signature') onOpenSignature();
          else if (localMatch.action === 'undo' && undoCount > 0) onUndo();
          else if (localMatch.action === 'save_week') onSaveWeek?.();
          else if (localMatch.action === 'open_tools') onOpenTools?.();
          else if (localMatch.action === 'open_brain') onOpenBrain?.();
          return true;
        }
        onUpdateSheet(localMatch.nextSheet);
        appendDenzelChatTurns([
          { role: 'user', text: payload.text.slice(0, 180), timestamp: Date.now() },
          {
            role: 'denzel',
            text: localMatch.reply,
            summary: localMatch.changes.join('; '),
            timestamp: Date.now() + 1,
          },
        ]);
        appendDenzelCommandLog({
          command: payload.text,
          reply: localMatch.reply,
          summary: localMatch.changes.join('; '),
          source: 'local',
        });
        showToast(
          {
            id: Date.now(),
            title: 'Denzel sorted',
            reply: localMatch.reply,
            transcript: payload.text,
            changes: localMatch.changes,
            conflicts: [],
            conflictStatus: 'kept',
            action: 'none',
            canUndo: true,
            isSortedSuccess: true,
          },
          4500
        );
        return true;
      }
    }

    pendingRetryPayloadRef.current = payload;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPhaseSync('idle');
      if (!payload.queueItemId) {
        void queueOfflinePayload(payload);
      }
      return false;
    }

    setPhaseSync('grafting');
    clearTimers();
    const hasAudio = Boolean(payload.audioBlob || payload.audioBase64);
    setThinkingStage(hasAudio ? 'hearing' : 'grafting');
    if (hasAudio) {
      stageTimersRef.current.push(
        window.setTimeout(() => {
          if (phaseRef.current === 'grafting') setThinkingStage('grafting');
        }, 1800)
      );
    }
    stageTimersRef.current.push(
      window.setTimeout(() => {
        if (phaseRef.current === 'grafting') setThinkingStage('backup');
      }, 7000)
    );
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
    }, 22000);

    try {
      const workCategories = loadPaperWorkCategories();
      const workPresets = workCategories.flatMap((c) => c.items).slice(0, 20);
      const sitePresets = loadPaperSitePresets().slice(0, 15);
      const corrections = loadDenzelCorrections();
      const weeklyTemplates = selectRelevantWeeklyTemplates(
        loadDenzelWeeklyTemplates(),
        payload.text || '',
        sheetRef.current
      );
      const recentTurns = loadDenzelChatHistory().slice(-4);
      const learnedPatterns = buildLearnedPatternsFromHistory(
        weeksHistoryRef.current ?? [],
        sheetRef.current
      );
      const lastSaved = lastSavedWeekRef.current;
      const hasLastSavedContent = Boolean(
        lastSaved &&
          (lastSaved.employee.trim() ||
            lastSaved.foreman.trim() ||
            lastSaved.days.some(
              (d) =>
                d.start.trim() ||
                d.finish.trim() ||
                d.hours.trim() ||
                d.lodge.trim() ||
                d.location.trim() ||
                d.amWork.trim() ||
                d.pmWork.trim() ||
                Boolean(d.offLabel)
            ))
      );

      const now = new Date();
      const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const jsDay = now.getDay();
      const todayDayIndex = jsDay === 0 ? 6 : jsDay - 1;
      const todayWeekday = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][todayDayIndex];

      const totals = computePaperAppTotals(sheetRef.current);
      const hourlyRate = loadPaperHourlyRate();
      const cisRate = loadPaperCisRate();
      const grossLabour = totals.hoursTotal * hourlyRate;
      const cisDeduction = grossLabour * (cisRate / 100);
      const netPay = grossLabour - cisDeduction + totals.lodgeTotal + totals.expensesTotal;
      const payContext = {
        hourlyRate,
        cisRate,
        hoursTotal: Math.round(totals.hoursTotal * 100) / 100,
        weekdayHours: Math.round(totals.weekdayHours * 100) / 100,
        saturdayHours: Math.round(totals.saturdayHours * 100) / 100,
        sundayHours: Math.round(totals.sundayHours * 100) / 100,
        lodgeTotal: Math.round(totals.lodgeTotal * 100) / 100,
        expensesTotal: Math.round(totals.expensesTotal * 100) / 100,
        travelHoursTotal: Math.round(totals.travelHoursTotal * 100) / 100,
        grossLabour: Math.round(grossLabour * 100) / 100,
        cisDeduction: Math.round(cisDeduction * 100) / 100,
        estimatedNetPay: Math.round(netPay * 100) / 100,
      };

      const existingExpenses = (Array.isArray(sheetRef.current.extras) ? sheetRef.current.extras : [])
        .slice(0, 16)
        .map((exp, idx) => ({
          index: idx,
          category: exp.category,
          dayIndex: exp.dayIndex,
          description: exp.description.slice(0, 80),
          amount: exp.amount,
          hours: exp.hours,
        }));

      const recentWeeksSummary = (weeksHistoryRef.current ?? []).slice(0, 5).map((w, idx) => {
        const wt = computePaperAppTotals(w.sheet);
        const firstSite =
          w.sheet.days
            .map((d) => d.location.trim().replace(/\r?\n+/g, ' '))
            .find(Boolean) || '';
        return {
          index: idx,
          weekCommencing: w.sheet.weekCommencing || w.weekCommencing || '',
          employee: w.sheet.employee || '',
          foreman: w.sheet.foreman || '',
          site: firstSite.slice(0, 60),
          hoursTotal: Math.round(wt.hoursTotal * 100) / 100,
          lodgeTotal: Math.round(wt.lodgeTotal * 100) / 100,
        };
      });

      const mondayDates = {
        thisWeek_0: formatLongDate(getMondayIso(0)),
        lastWeek_minus1: formatLongDate(getMondayIso(-1)),
        twoWeeksAgo_minus2: formatLongDate(getMondayIso(-2)),
        threeWeeksAgo_minus3: formatLongDate(getMondayIso(-3)),
        nextWeek_plus1: formatLongDate(getMondayIso(1)),
      };

      const requestPayload = {
        audioBase64: payload.audioBlob ? undefined : payload.audioBase64,
        audioMimeType: payload.audioMimeType,
        text: payload.text,
        sheet: sheetRef.current,
        lastSavedWeek: hasLastSavedContent ? lastSaved ?? undefined : undefined,
        sheetStatus: sheetStatusRef.current,
        todayIso,
        todayDayIndex,
        todayWeekday,
        payContext,
        existingExpenses,
        recentWeeksSummary,
        mondayDates,
        sitePresets,
        workPresets,
        memory: memoryRef.current,
        corrections,
        weeklyTemplates,
        recentTurns,
        learnedPatterns,
      };

      let res: Response;
      if (payload.audioBlob) {
        const form = new FormData();
        form.append('payload', JSON.stringify(requestPayload));
        const ext = (payload.audioMimeType || 'audio/webm').includes('mp4') ? 'm4a' : 'webm';
        form.append('audio', payload.audioBlob, `voice.${ext}`);
        res = await fetch('/api/assistant/parse', {
          method: 'POST',
          signal: controller.signal,
          body: form,
        });
      } else {
        res = await fetch('/api/assistant/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(requestPayload),
        });
      }

      const data = (await res.json().catch(() => ({}))) as AssistantApiResponse;
      if (!res.ok) {
        if (res.status === 405) {
          throw new Error(
            'Error 405: /api/assistant/parse server route is not enabled on this link yet.'
          );
        }
        throw new Error(data.error || `Error (${res.status})`);
      }

      if (payload.queueItemId) {
        setOfflineQueue(await removeOfflineCommandDb(payload.queueItemId));
      }
      pendingRetryPayloadRef.current = null;

      const memDiff = mergeDenzelMemory(memoryRef.current, data.memorySave, data.memoryForget);
      if (memDiff.changed) {
        setMemory(memDiff.next);
        saveDenzelMemoryList(memDiff.next);
      }

      const presetChanges = mergeSavedPresetsFromAssistant(data.addSites, data.addWorkPresets);
      const { nextSheet, changes: sheetChanges, changed, conflicts, aiPatches } = planAssistantUpdates(
        sheetRef.current,
        data,
        hasLastSavedContent ? lastSaved ?? null : null
      );
      const changes = [...sheetChanges, ...presetChanges];

      const validActions: Set<AssistantActionType> = new Set([
        'check',
        'share',
        'preview',
        'signature',
        'undo',
        'save_week',
        'clear_days',
        'clear_jobs',
        'clear_signature',
        'clear_all',
        'open_tools',
        'open_brain',
      ]);
      const action: AssistantActionType =
        data.action && validActions.has(data.action) ? data.action : 'none';

      const loadWeekIdx =
        typeof data.loadSavedWeekIndex === 'number' &&
        Number.isInteger(data.loadSavedWeekIndex) &&
        data.loadSavedWeekIndex >= 0 &&
        data.loadSavedWeekIndex < (weeksHistoryRef.current?.length ?? 0)
          ? data.loadSavedWeekIndex
          : undefined;

      const replyText = data.reply?.trim() || 'Sorted, bab!';
      const transcriptText = typeof data.transcript === 'string' ? data.transcript.trim() : '';
      const sanityWarningText =
        typeof data.sanityWarning === 'string' ? data.sanityWarning.trim() : '';
      clearTimers();
      hapticTap(16);

      const hasDayUpdates = Array.isArray(data.dayUpdates) && data.dayUpdates.length > 0;
      const hasExpenseUpdates =
        Boolean(data.clearExpenses) ||
        Boolean(data.clearExpenseCategory) ||
        (Array.isArray(data.removeExpenseIndices) && data.removeExpenseIndices.length > 0) ||
        (Array.isArray(data.expenseUpdates) && data.expenseUpdates.length > 0);
      const hasHeaderUpdates = Boolean(
        (Array.isArray(data.clearHeaderFields) && data.clearHeaderFields.length > 0) ||
          (data.headerUpdates &&
            ((typeof data.headerUpdates.employee === 'string' &&
              data.headerUpdates.employee.trim().length > 0) ||
              (typeof data.headerUpdates.foreman === 'string' &&
                data.headerUpdates.foreman.trim().length > 0) ||
              (typeof data.headerUpdates.weekCommencing === 'string' &&
                data.headerUpdates.weekCommencing.trim().length > 0) ||
              typeof data.headerUpdates.weekOffset === 'number'))
      );
      const hasAnyIntent =
        action !== 'none' ||
        loadWeekIdx !== undefined ||
        presetChanges.length > 0 ||
        changed ||
        memDiff.changed ||
        conflicts.length > 0 ||
        hasDayUpdates ||
        hasExpenseUpdates ||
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
        appendDenzelCommandLog({
          command: userLogText || '(voice message)',
          reply: replyText,
          summary: changes.slice(0, 5).join('; ') || undefined,
          source: hasAudio ? 'voice' : 'text',
        });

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
        conflictPendingRef.current = true;
        setPhaseSync('idle');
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
        conflictPendingRef.current = false;
        consecutiveFailCountRef.current += 1;
        setPhaseSync('idle');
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
        conflictPendingRef.current = false;
        consecutiveFailCountRef.current = 0;
        setPhaseSync('idle');
        const chatReply =
          typeof data.reply === 'string' && data.reply.trim()
            ? data.reply.trim()
            : "Bostin', bab! Kettle's on and I'm ready to graft!";
        showToast({
          id: Date.now(),
          title: 'Denzel',
          reply: chatReply,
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
        conflictPendingRef.current = false;
        consecutiveFailCountRef.current = 0;
        setPhaseSync('sorted');

        if (loadWeekIdx !== undefined) {
          onLoadSavedWeekIndex?.(loadWeekIdx);
        }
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
        } else if (action === 'open_tools') {
          setResultToast(null);
          onOpenTools?.();
        } else if (action === 'open_brain') {
          setResultToast(null);
          onOpenBrain?.();
        } else if (action === 'undo') {
          if (undoCount > 0) onUndo();
          showToast(
            {
              id: Date.now(),
              title: 'Denzel sorted',
              reply: undoCount > 0 ? replyText : "Nothing left to undo, bab!",
              transcript: transcriptText || undefined,
              changes: undoCount > 0 ? ['Undid last change'] : [],
              conflicts: [],
              conflictStatus: 'kept',
              action: 'none',
              canUndo: false,
              isSortedSuccess: true,
            },
            3500
          );
        } else if (action === 'save_week') {
          onSaveWeek?.();
          showToast(
            {
              id: Date.now(),
              title: 'Denzel sorted',
              reply: replyText,
              transcript: transcriptText || undefined,
              changes: ['Saved week snapshot to history'],
              conflicts: [],
              conflictStatus: 'kept',
              action: 'none',
              canUndo: false,
              isSortedSuccess: true,
            },
            3500
          );
        } else if (action === 'clear_days') {
          onClearDaysOnly?.();
          showToast(
            {
              id: Date.now(),
              title: 'Denzel sorted',
              reply: replyText,
              transcript: transcriptText || undefined,
              changes: ['Cleared day rows'],
              conflicts: [],
              conflictStatus: 'kept',
              action: 'none',
              canUndo: true,
              isSortedSuccess: true,
            },
            5000
          );
        } else if (action === 'clear_jobs') {
          onClearJobsOnly?.();
          showToast(
            {
              id: Date.now(),
              title: 'Denzel sorted',
              reply: replyText,
              transcript: transcriptText || undefined,
              changes: ['Cleared AM & PM work'],
              conflicts: [],
              conflictStatus: 'kept',
              action: 'none',
              canUndo: true,
              isSortedSuccess: true,
            },
            5000
          );
        } else if (action === 'clear_signature') {
          onClearSignature?.();
          showToast(
            {
              id: Date.now(),
              title: 'Denzel sorted',
              reply: replyText,
              transcript: transcriptText || undefined,
              changes: ['Cleared signature'],
              conflicts: [],
              conflictStatus: 'kept',
              action: 'none',
              canUndo: true,
              isSortedSuccess: true,
            },
            4500
          );
        } else if (action === 'clear_all') {
          onClearAll?.();
          showToast(
            {
              id: Date.now(),
              title: 'Denzel sorted',
              reply: replyText,
              transcript: transcriptText || undefined,
              changes: ['Cleared entire sheet'],
              conflicts: [],
              conflictStatus: 'kept',
              action: 'none',
              canUndo: true,
              isSortedSuccess: true,
            },
            6000
          );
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
        } else if (data.isBanter && replyText) {
          showToast({
            id: Date.now(),
            title: 'Denzel',
            reply: replyText,
            transcript: transcriptText || undefined,
            changes,
            conflicts: [],
            conflictStatus: 'kept',
            action,
            canUndo: changed,
            isChat: true,
          });
        } else {
          showToast(
            {
              id: Date.now(),
              title: 'Denzel sorted',
              reply: replyText,
              transcript: transcriptText || undefined,
              changes,
              conflicts: [],
              conflictStatus: 'kept',
              action,
              canUndo: changed,
              isSortedSuccess: true,
              defaultWrongHint: firstPatch?.value || transcriptText,
              defaultFieldHint: firstPatch?.fieldLabel || 'Work / Site',
            },
            4500
          );
        }
      }
      return true;
    } catch (err) {
      if (controller.signal.aborted) {
        if (abortReasonRef.current === 'user') {
          setPhaseSync('idle');
          return false;
        }
        setPhaseSync('idle');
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
        return false;
      }

      setPhaseSync('idle');
      const isNetworkFailure =
        (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
      if (isNetworkFailure) {
        if (!payload.queueItemId) {
          void queueOfflinePayload(payload);
        }
        return false;
      }

      const errMsg = err instanceof Error ? err.message : 'Could not process that voice command.';
      const isBusy = /busy|flat out|high demand|too many requests|429|503/i.test(errMsg);
      showToast({
        id: Date.now(),
        title: isBusy ? "Denzel's line is busy" : 'Denzel error',
        reply: errMsg,
        changes: [],
        conflicts: [],
        conflictStatus: 'kept',
        action: 'none',
        canUndo: false,
        canRetry: Boolean(pendingRetryPayloadRef.current),
        isError: true,
      });
      return false;
    } finally {
      window.clearTimeout(timeoutId);
      clearStageTimers();
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const flushOfflineQueue = async () => {
    if (isSyncingQueueRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (
      phaseRef.current === 'starting' ||
      phaseRef.current === 'recording' ||
      phaseRef.current === 'grafting'
    ) {
      return;
    }

    const pending = await loadOfflineQueueDb();
    if (pending.length === 0) return;

    isSyncingQueueRef.current = true;
    setIsSyncingQueue(true);
    try {
      for (const item of pending) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) break;
        const ok = await sendToDenzel({
          audioBase64: item.audioBase64,
          audioMimeType: item.audioMimeType,
          text: item.text,
          queueItemId: item.id,
        });
        if (!ok || conflictPendingRef.current) break;
      }
    } finally {
      isSyncingQueueRef.current = false;
      setIsSyncingQueue(false);
      setOfflineQueue(await loadOfflineQueueDb());
    }
  };

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void flushOfflineQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    let t: number | null = null;
    if (navigator.onLine) {
      void loadOfflineQueueDb().then((items) => {
        if (items.length > 0) {
          t = window.setTimeout(() => void flushOfflineQueue(), 900);
        }
      });
    }
    return () => {
      if (t !== null) window.clearTimeout(t);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const checkHandsfreeAutoStop = (now: number): boolean => {
    if (recordingModeRef.current !== 'handsfree' || autoStopTriggeredRef.current) {
      return false;
    }
    if (hasSpokenRef.current && now - lastSpeechAtRef.current >= 1350) {
      autoStopTriggeredRef.current = true;
      void handleStopRecordingAndRun();
      return true;
    }
    if (!hasSpokenRef.current && now - recordingStartedAtRef.current >= 3200) {
      autoStopTriggeredRef.current = true;
      cancelActiveRecording();
      showToast({
        id: Date.now(),
        title: 'Sorry, bab · No speech heard',
        reply: "Didn't catch a peep, bab — tap and speak again!",
        changes: [],
        conflicts: [],
        conflictStatus: 'kept',
        action: 'none',
        canUndo: false,
        isRepeat: true,
      });
      return true;
    }
    return false;
  };

  const startLiveAudioVisualizer = (stream: MediaStream) => {
    stopAudioVisualizer();
    visualizerActiveRef.current = true;

    const startSilenceFallbackTimer = () => {
      silenceTimerRef.current = window.setInterval(() => {
        if (!visualizerActiveRef.current || phaseRef.current !== 'recording') return;
        checkHandsfreeAutoStop(Date.now());
      }, 150);
    };

    try {
      const ctx = ensureUnlockedAudioContext();
      if (!ctx) {
        startSilenceFallbackTimer();
        return;
      }
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          // ignore
        });
      }

      vizStreamRef.current = stream;

      const source = ctx.createMediaStreamSource(stream);
      // Bandpass filter VAD analyser strictly to human vocal frequencies (200Hz–3500Hz)
      // so low rumbles (vans, thuds, footsteps) and high tool screeches (grinders, drills, hiss) are attenuated.
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 200;
      highpass.Q.value = 0.8;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 3500;
      lowpass.Q.value = 0.8;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.45;

      // Connect through a zero-gain node to destination so iOS Safari/WebKit actively pulls the analyser
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(analyser);
      analyser.connect(silentGain);
      silentGain.connect(ctx.destination);

      audioSourceRef.current = source;
      audioHighpassRef.current = highpass;
      audioLowpassRef.current = lowpass;
      audioAnalyserRef.current = analyser;
      audioSilentGainRef.current = silentGain;

      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const timeData = new Uint8Array(analyser.fftSize);
      const binHz = (ctx.sampleRate || 48000) / analyser.fftSize;
      const freqToBin = (hz: number) =>
        Math.max(1, Math.min(analyser.frequencyBinCount - 1, Math.round(hz / binHz)));

      const lowVoiceStartBin = freqToBin(260);
      const lowVoiceEndBin = freqToBin(1150);
      const midVoiceStartBin = Math.min(lowVoiceEndBin + 1, freqToBin(2550));
      const midVoiceEndBin = freqToBin(2550);
      const vizBandBins = [260, 460, 750, 1200, 1850, 2600].map(freqToBin);

      lastVizUiUpdateRef.current = 0;
      lastSilentStateRef.current = true;

      let smoothedRms = 0;
      let noiseRmsFloor = 0.015;
      let noiseLowFloor = 10;
      let noiseVoiceFloor = 10;
      let speechStreak = 0;
      let speechBurstStartedAt = 0;
      let lastSampleAt = 0;

      const sampleAndRender = () => {
        if (!visualizerActiveRef.current || phaseRef.current !== 'recording') return;
        const now = Date.now();
        // Avoid double-sampling on the same instant when both rAF and interval fire
        if (now - lastSampleAt < 20) {
          checkHandsfreeAutoStop(now);
          return;
        }
        lastSampleAt = now;

        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {
            // ignore
          });
        }

        analyser.getByteTimeDomainData(timeData);
        analyser.getByteFrequencyData(freqData);

        let sqSum = 0;
        for (let i = 0; i < timeData.length; i++) {
          const dev = Math.abs((timeData[i] ?? 128) - 128) / 128;
          sqSum += dev * dev;
        }
        const rms = timeData.length > 0 ? Math.sqrt(sqSum / timeData.length) : 0;
        smoothedRms = smoothedRms * 0.55 + rms * 0.45;

        let lowSum = 0;
        let lowCount = 0;
        for (let i = lowVoiceStartBin; i <= lowVoiceEndBin; i++) {
          lowSum += freqData[i] ?? 0;
          lowCount += 1;
        }
        const vocalLowAvg = lowCount > 0 ? lowSum / lowCount : 0;

        let midSum = 0;
        let midCount = 0;
        for (let i = midVoiceStartBin; i <= midVoiceEndBin; i++) {
          midSum += freqData[i] ?? 0;
          midCount += 1;
        }
        const vocalMidAvg = midCount > 0 ? midSum / midCount : 0;

        // Weighted human vocal formant band (stronger weight on fundamental/F1 260–1150Hz to ignore whispers & hisses)
        const voiceAvg = vocalLowAvg * 0.62 + vocalMidAvg * 0.38;

        const binActiveFloor = Math.max(24, noiseVoiceFloor * 1.75);
        let activeVoiceBins = 0;
        for (let i = lowVoiceStartBin; i <= midVoiceEndBin; i++) {
          if ((freqData[i] ?? 0) > binActiveFloor) {
            activeVoiceBins += 1;
          }
        }

        const elapsedMs = now - recordingStartedAtRef.current;
        const rmsThreshold = Math.max(0.028, noiseRmsFloor * 2.35);
        const lowThreshold = Math.max(20, noiseLowFloor * 1.85);
        const voiceThreshold = Math.max(22, noiseVoiceFloor * 2.05);

        // Require BOTH vocal-band RMS and multi-bin harmonic formant energy (rejects single-frequency tool whines, whispers, and sub-bass bumps)
        const rawSpeechFrame =
          elapsedMs >= 160 &&
          smoothedRms > rmsThreshold &&
          vocalLowAvg > lowThreshold &&
          voiceAvg > voiceThreshold &&
          activeVoiceBins >= 3;

        if (rawSpeechFrame) {
          if (speechBurstStartedAt === 0) {
            speechBurstStartedAt = now;
            speechStreak = 1;
          } else {
            speechStreak += 1;
          }
        } else {
          speechBurstStartedAt = 0;
          speechStreak = 0;
        }

        const burstDurationMs = speechBurstStartedAt > 0 ? now - speechBurstStartedAt : 0;
        // Initial word onset must sustain >=120ms & >=3 frames (blocks hammer bangs/clinks); ongoing words require >=65ms & >=2 frames
        const isSpeakingNow = hasSpokenRef.current
          ? rawSpeechFrame && speechStreak >= 2 && burstDurationMs >= 65
          : rawSpeechFrame && speechStreak >= 3 && burstDurationMs >= 120;

        if (isSpeakingNow) {
          hasSpokenRef.current = true;
          lastSpeechAtRef.current = now;
        } else if (elapsedMs >= 160 && !rawSpeechFrame) {
          // Continuously adapt ambient floor on non-speech frames (handles vans, generators, fans, radio)
          if (rms < noiseRmsFloor) {
            noiseRmsFloor = Math.max(0.01, noiseRmsFloor * 0.86 + rms * 0.14);
          } else {
            noiseRmsFloor = Math.min(0.11, noiseRmsFloor * 0.96 + rms * 0.04);
          }
          if (vocalLowAvg < noiseLowFloor) {
            noiseLowFloor = Math.max(7, noiseLowFloor * 0.86 + vocalLowAvg * 0.14);
          } else {
            noiseLowFloor = Math.min(62, noiseLowFloor * 0.96 + vocalLowAvg * 0.04);
          }
          if (voiceAvg < noiseVoiceFloor) {
            noiseVoiceFloor = Math.max(7, noiseVoiceFloor * 0.86 + voiceAvg * 0.14);
          } else {
            noiseVoiceFloor = Math.min(62, noiseVoiceFloor * 0.96 + voiceAvg * 0.04);
          }
        }

        const withinHangover = hasSpokenRef.current && now - lastSpeechAtRef.current < 260;
        const showDots = !isSpeakingNow && !withinHangover;

        if (now - lastVizUiUpdateRef.current >= 32 || showDots !== lastSilentStateRef.current) {
          lastVizUiUpdateRef.current = now;
          lastSilentStateRef.current = showDots;
          if (showDots !== isSpeechSilentRef.current) {
            isSpeechSilentRef.current = showDots;
            setIsSpeechSilent(showDots);
          }
          if (showDots) {
            for (const bar of waveformBarRefs.current) {
              if (bar) bar.style.height = '3px';
            }
          } else {
            const rmsBoost = Math.min(1, smoothedRms * 6.5);
            const weights = [0.78, 0.95, 1.0, 1.0, 0.92, 0.74];
            for (let idx = 0; idx < vizBandBins.length; idx++) {
              const bar = waveformBarRefs.current[idx];
              if (!bar) continue;
              const freqVal = (freqData[vizBandBins[idx]] ?? 0) / 160;
              const combined = Math.min(1, Math.max(0.18, Math.max(freqVal, rmsBoost * (weights[idx] ?? 0.85))));
              bar.style.height = `${Math.round(6 + combined * 16)}px`;
            }
          }
        }

        checkHandsfreeAutoStop(now);
      };

      // Run both rAF (smooth bars) and interval (reliable silence sampling & auto-stop even if rAF throttles on iOS)
      const tick = () => {
        if (!visualizerActiveRef.current || phaseRef.current !== 'recording') return;
        sampleAndRender();
        if (visualizerActiveRef.current && phaseRef.current === 'recording') {
          audioRafRef.current = window.requestAnimationFrame(tick);
        }
      };

      silenceTimerRef.current = window.setInterval(() => {
        if (!visualizerActiveRef.current || phaseRef.current !== 'recording') return;
        sampleAndRender();
      }, 100);

      audioRafRef.current = window.requestAnimationFrame(tick);
    } catch {
      startSilenceFallbackTimer();
    }
  };

  const startRecording = async (mode: 'handsfree' | 'hold' = 'handsfree') => {
    if (
      phaseRef.current === 'recording' ||
      phaseRef.current === 'grafting' ||
      startingRecordingRef.current
    ) {
      return;
    }
    recordingModeRef.current = mode;
    hasSpokenRef.current = false;
    autoStopTriggeredRef.current = false;
    stoppingRecordingRef.current = false;
    cancelDenzelSpeech();
    setTypePromptOpen(false);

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
      setPhaseSync('idle');
      showToast({
        id: Date.now(),
        title: 'Mic not supported',
        reply: 'This browser does not support voice recording. Use Type msg below to write instead.',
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

    const unlockedCtx = ensureUnlockedAudioContext();
    setIosAudioSessionType('play-and-record');
    startingRecordingRef.current = true;
    setPhaseSync('starting');
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            noiseSuppression: true,
            echoCancellation: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      startingRecordingRef.current = false;

      if (mode === 'hold' && !isHoldActiveRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        setPhaseSync('idle');
        return;
      }

      playCueOnContext(unlockedCtx ?? ensureUnlockedAudioContext());
      hapticTap([20, 28, 20]);

      const mimeType = pickSupportedAudioMimeType();
      selectedMimeRef.current = mimeType;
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

      const now = Date.now();
      recordingStartedAtRef.current = now;
      lastSpeechAtRef.current = now;
      isSpeechSilentRef.current = true;
      setIsSpeechSilent(true);
      recorder.start(200);
      setPhaseSync('recording');
      setRecordSeconds(0);
      startLiveAudioVisualizer(stream);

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

      recordTimerRef.current = window.setInterval(() => {
        checkHandsfreeAutoStop(Date.now());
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
      setPhaseSync('idle');
      showToast({
        id: Date.now(),
        title: 'Need mic permission',
        reply: 'Tap Allow to turn on your microphone, then tap or hold Denzel to speak.',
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
    if (stoppingRecordingRef.current) return;
    stoppingRecordingRef.current = true;
    const rec = mediaRecorderRef.current;
    if (!rec) {
      stopMediaTracks();
      setPhaseSync('idle');
      stoppingRecordingRef.current = false;
      return;
    }

    const finalMime =
      rec.mimeType ||
      selectedMimeRef.current ||
      audioChunksRef.current[0]?.type ||
      'audio/webm';
    setPhaseSync('grafting');
    hapticTap(10);

    const blob = await new Promise<Blob>((resolve) => {
      if (rec.state === 'inactive') {
        resolve(new Blob(audioChunksRef.current, { type: finalMime }));
        return;
      }
      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        window.clearTimeout(safetyTimer);
        resolve(new Blob(audioChunksRef.current, { type: finalMime }));
      };
      const safetyTimer = window.setTimeout(finish, 650);
      rec.onstop = finish;
      try {
        rec.stop();
      } catch {
        finish();
      }
    });

    stopMediaTracks();
    audioChunksRef.current = [];
    setRecordSeconds(0);
    stoppingRecordingRef.current = false;

    if (blob.size < 256) {
      setPhaseSync('idle');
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
      await sendToDenzel({ audioBlob: blob, audioMimeType: finalMime });
    } catch (err) {
      setPhaseSync('idle');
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

  const sendToDenzelRef = useRef(sendToDenzel);
  sendToDenzelRef.current = sendToDenzel;

  useEffect(() => {
    const onRunCommand = (ev: Event) => {
      const detail = (ev as CustomEvent<{ text?: string }>).detail;
      const text = detail?.text?.trim();
      if (!text) return;
      void sendToDenzelRef.current({ text });
    };
    window.addEventListener(DENZEL_RUN_TEXT_COMMAND_EVENT, onRunCommand);
    return () => window.removeEventListener(DENZEL_RUN_TEXT_COMMAND_EVENT, onRunCommand);
  }, []);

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

  const handleOrbTap = () => {
    if (orbPhase === 'idle' || orbPhase === 'sorted') {
      ensureUnlockedAudioContext();
      hapticTap(10);
      void startRecording('handsfree');
      return;
    }
    if (orbPhase === 'starting') {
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
    conflictPendingRef.current = false;
    cancelDenzelSpeech();
    clearTimers();
    setResultToast(null);
    setPhaseSync('sorted');
    hapticTap(14);
    void loadOfflineQueueDb().then((items) => {
      if (items.length > 0) {
        window.setTimeout(() => void flushOfflineQueue(), 350);
      }
    });
  };

  const formatTimer = (secs: number) =>
    `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  if (!visible) return null;

  const { vw, vh } = viewportSize;
  const openOnLeft = pos.x + ORB_SIZE / 2 > vw / 2;
  const toastPositionStyle: React.CSSProperties =
    pos.y > 190
      ? { bottom: `${Math.max(128, vh - pos.y + 12)}px` }
      : { top: `${pos.y + ORB_SIZE + 12}px` };

  const isStarting = orbPhase === 'starting';
  const isRecording = orbPhase === 'recording';
  const isGrafting = orbPhase === 'grafting';
  const isCapsule = isStarting || isRecording || isGrafting;
  const CAPSULE_W = Math.min(192, vw - 20);
  const CAPSULE_H = 54;
  const renderY = isCapsule
    ? Math.max(TOP_SAFE, Math.min(vh - CAPSULE_H - 12, Math.round(pos.y + (ORB_SIZE - CAPSULE_H) / 2)))
    : pos.y;
  const horizontalAnchorStyle: React.CSSProperties = openOnLeft
    ? { right: `${Math.max(10, vw - (pos.x + ORB_SIZE))}px`, left: 'auto' }
    : { left: `${Math.max(10, pos.x)}px`, right: 'auto' };
  const thinkingLabel =
    thinkingStage === 'hearing'
      ? 'Hearing...'
      : thinkingStage === 'backup'
        ? 'Backup AI...'
        : 'Denzel grafting...';

  return (
    <>

      {/* Floating Repeat / Chat / Warning / Conflict / Error Card */}
      {resultToast && orbPhase !== 'starting' && orbPhase !== 'recording' && orbPhase !== 'grafting' && (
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
            <div className="flex items-center gap-1 shrink-0 -mt-0.5 -mr-1">
              <button
                type="button"
                onClick={() => {
                  if (speechPhase === 'speaking') {
                    hapticTap(10);
                    cancelDenzelSpeech();
                    return;
                  }
                  if (speechPhase === 'loading') {
                    return;
                  }
                  if (!resultToast?.reply) return;
                  hapticTap(12);
                  unlockDenzelPlaybackAudio();
                  speakDenzelReply(resultToast.reply);
                }}
                aria-busy={speechPhase === 'loading'}
                title={
                  speechPhase === 'speaking'
                    ? 'Stop Denzel voice'
                    : speechPhase === 'loading'
                      ? 'Starting phone voice'
                      : 'Listen to Denzel'
                }
                aria-label={
                  speechPhase === 'speaking'
                    ? 'Stop Denzel voice'
                    : speechPhase === 'loading'
                      ? 'Starting phone voice'
                      : 'Listen to Denzel'
                }
                className={`min-h-[28px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all select-none ${
                  speechPhase === 'speaking'
                    ? 'border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-500 shadow-xs'
                    : speechPhase === 'loading'
                      ? resultToast.isChat
                        ? 'border-amber-300/70 bg-amber-400/25 text-amber-200'
                        : 'border-amber-400 bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                      : resultToast.isChat
                        ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                        : 'border-slate-300 dark:border-slate-600 bg-slate-100/90 dark:bg-slate-800 text-slate-700 dark:text-slate-100 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                }`}
              >
                {speechPhase === 'loading' ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                    <span>Voice...</span>
                  </>
                ) : speechPhase === 'speaking' ? (
                  <>
                    <span className="inline-flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
                      <span className="w-[2px] h-2 bg-current rounded-full animate-pulse" />
                      <span className="w-[2px] h-3 bg-current rounded-full animate-pulse [animation-delay:120ms]" />
                      <span className="w-[2px] h-1.5 bg-current rounded-full animate-pulse [animation-delay:240ms]" />
                    </span>
                    <span>Stop</span>
                  </>
                ) : (
                  <span>Listen</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelDenzelSpeech();
                  setResultToast(null);
                }}
                aria-label="Close"
                className={`min-h-[28px] min-w-[28px] rounded-lg flex items-center justify-center cursor-pointer ${
                  resultToast.isChat
                    ? 'text-white/70 hover:text-white hover:bg-white/10'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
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

          {voiceNotice && (
            <p className={`text-[11px] font-semibold leading-snug ${
              resultToast.isChat ? 'text-amber-300' : 'text-amber-700 dark:text-amber-300'
            }`}>
              {voiceNotice}
            </p>
          )}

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
                className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-base sm:text-xs"
              />
              <input
                type="text"
                maxLength={160}
                value={fixRight}
                onChange={(e) => setFixRight(e.target.value)}
                placeholder="What it should be (e.g. Tesco Express)"
                aria-label="Correct value"
                autoFocus
                className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-base sm:text-xs font-semibold"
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

          {/* Quick Retry, Undo, Type msg, Fix & Learn, Brain & Action Row */}
          {(resultToast.canRetry ||
            resultToast.canUndo ||
            resultToast.action !== 'none' ||
            resultToast.isSortedSuccess ||
            resultToast.isChat ||
            resultToast.isRepeat ||
            resultToast.isError) && (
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
                    cancelDenzelSpeech();
                    onUndo();
                    setResultToast(null);
                  }}
                  className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Undo</span>
                </button>
              )}
              {(resultToast.isSortedSuccess ||
                resultToast.isChat ||
                resultToast.isRepeat ||
                resultToast.isError) && (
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
                  <span>Type msg</span>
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
              {onOpenBrain &&
                (resultToast.isSortedSuccess ||
                  resultToast.isChat ||
                  resultToast.isRepeat ||
                  resultToast.isError ||
                  resultToast.canRetry) && (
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
                  <span>{resultToast.canRetry ? 'Templates' : 'Brain'}</span>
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
        <div
          style={{
            bottom:
              keyboardOffset > 40
                ? `${keyboardOffset + 8}px`
                : 'calc(66px + env(safe-area-inset-bottom, 0px))',
          }}
          className="fixed left-2.5 right-2.5 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-md z-[63] flex flex-col gap-1.5"
        >
          {!typeDraft.trim() && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-0.5">
              {['Standard week', 'Long week', 'Weekend off', 'Check', 'Preview PDF'].map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => {
                    hapticTap(10);
                    void sendToDenzel({ text: cmd });
                  }}
                  className="shrink-0 min-h-[30px] px-2.5 rounded-full bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-sm text-[11px] font-bold text-[#162d4b] dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {cmd}
                </button>
              ))}
            </div>
          )}
          <form
            onSubmit={handleSendTypedCommand}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-[#162d4b]/25 dark:border-amber-500/40 shadow-2xl p-2 flex items-center gap-1.5"
          >
            {onOpenBrain ? (
              <button
                type="button"
                onClick={() => {
                  setTypePromptOpen(false);
                  onOpenBrain();
                }}
                title="Denzel history & brain"
                aria-label="Open Denzel history"
                className="min-h-[38px] min-w-[34px] rounded-xl flex items-center justify-center text-[#162d4b] dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <Brain className="w-4 h-4" />
              </button>
            ) : (
              <Keyboard className="w-4 h-4 text-[#162d4b] dark:text-amber-400 shrink-0 ml-1" />
            )}
            <input
              type="text"
              value={typeDraft}
              onChange={(e) => setTypeDraft(e.target.value)}
              placeholder="Write message to Denzel (e.g. Mon-Thu 7-7 Tesco)..."
              aria-label="Write message to Denzel"
              autoFocus
              className="flex-1 min-w-0 min-h-[40px] px-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#162d4b] dark:focus:ring-amber-400"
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
        </div>
      )}

      {/* Compact Offline Command Queue Bar (only visible when queued items exist) */}
      {offlineQueue.length > 0 && orbPhase !== 'recording' && (
        <div
          style={{
            bottom: 'calc(66px + env(safe-area-inset-bottom, 0px))',
          }}
          className="fixed left-3 z-40 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-white/95 dark:bg-slate-900/95 shadow-lg px-2.5 py-1.5 flex items-center gap-2"
        >
          <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100 whitespace-nowrap">
            {offlineQueue.length} offline queued
          </span>
          {isOnline && (
            <button
              type="button"
              disabled={isSyncingQueue}
              onClick={() => void flushOfflineQueue()}
              className="min-h-[26px] px-2 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] disabled:opacity-50 text-white text-[10px] font-extrabold cursor-pointer"
            >
              {isSyncingQueue ? 'Sending...' : 'Send now'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void clearOfflineQueueDb();
              setOfflineQueue([]);
            }}
            aria-label="Clear offline queue"
            className="min-h-[26px] min-w-[24px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Draggable Hybrid Denzel Orb / Morphing Dark Recording Capsule (Tap: Hands-free + silence auto-stop · Hold: Push-to-talk · Drag: Move) */}
      <button
        type="button"
        title="Tap for hands-free (auto-sends on silence) · Hold to talk (release to send) · Drag to move"
        aria-label={
          isRecording
            ? 'Stop recording and send to Denzel'
            : orbPhase === 'grafting'
              ? 'Cancel Denzel'
              : orbPhase === 'sorted'
                ? 'Denzel sorted — tap or hold to speak'
                : 'Tap or hold Denzel to speak'
        }
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          suppressNextClickRef.current = false;
          cancelVoiceHoldTimer();
          isHoldActiveRef.current = false;
          if (phaseRef.current === 'recording') {
            dragRef.current = null;
            return;
          }
          if (phaseRef.current === 'idle' || phaseRef.current === 'sorted') {
            ensureUnlockedAudioContext();
          }
          dragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            originX: posRef.current.x,
            originY: posRef.current.y,
            bottomSafe: getBottomSafeClearance(),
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
                void startRecording('hold');
              }
            }, 190);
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
          if (d.holdRecordingStarted || phaseRef.current === 'recording') return;
          const dx = e.clientX - d.startX;
          const dy = e.clientY - d.startY;
          if (!d.moved && Math.hypot(dx, dy) > 14) {
            d.moved = true;
            cancelVoiceHoldTimer();
          }
          if (d.moved) {
            setPos(clampOrbPosition({ x: d.originX + dx, y: d.originY + dy }, d.bottomSafe));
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
          ...horizontalAnchorStyle,
          top: `${renderY}px`,
          width: `${isCapsule ? CAPSULE_W : ORB_SIZE}px`,
          height: `${isCapsule ? CAPSULE_H : ORB_SIZE}px`,
        }}
        className={`fixed rounded-full select-none touch-none ${
          isRecording
            ? 'z-50 bg-slate-900 dark:bg-slate-950 text-white border border-slate-700/90 ring-4 ring-rose-500/35 px-3 flex flex-row items-center justify-between gap-2.5 cursor-pointer'
            : isStarting
              ? 'z-50 bg-slate-900 dark:bg-slate-950 text-white border border-sky-400/75 ring-4 ring-sky-400/25 px-3 flex flex-row items-center justify-between gap-2 cursor-wait'
              : isGrafting
                ? 'z-50 bg-slate-900 dark:bg-slate-950 text-white border border-amber-400/80 ring-4 ring-amber-400/30 px-3 flex flex-row items-center justify-between gap-2 cursor-pointer'
                : cooldownSeconds > 0
                  ? 'z-40 border-2 bg-rose-700 text-white border-rose-200 ring-4 ring-rose-500/45 flex flex-col items-center justify-center cursor-grab active:cursor-grabbing'
                  : orbPhase === 'sorted'
                    ? 'z-40 border-2 bg-emerald-600 text-white border-white/95 ring-4 ring-emerald-400/35 flex flex-col items-center justify-center cursor-grab active:cursor-grabbing'
                    : 'z-40 border-2 bg-[#162d4b] hover:bg-[#1e3d66] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 border-white/90 dark:border-slate-900 flex flex-col items-center justify-center cursor-grab active:cursor-grabbing'
        } ${
          dragging && !isCapsule
            ? 'shadow-2xl'
            : 'shadow-2xl transition-[width,height,top,background-color,border-color,box-shadow] duration-200 ease-out'
        }`}
      >
        {isRecording ? (
          <>
            <span
              aria-hidden="true"
              className="w-7 h-7 rounded-full bg-rose-500/20 border border-rose-500/45 flex items-center justify-center shrink-0 pointer-events-none"
            >
              <span className="w-3 h-3 rounded-[3px] bg-rose-500 shadow-xs" />
            </span>

            <div
              aria-hidden="true"
              className="flex-1 flex items-center justify-center gap-[5px] h-[24px] pointer-events-none"
            >
              {WAVEFORM_BAR_INDICES.map((idx) => (
                <span
                  key={`wb-${idx}`}
                  ref={(el) => {
                    waveformBarRefs.current[idx] = el;
                  }}
                  style={{
                    height: '3px',
                    width: '3px',
                  }}
                  className={`rounded-full transition-[height,background-color] duration-75 ${
                    isSpeechSilent ? 'bg-slate-400/80' : 'bg-white'
                  }`}
                />
              ))}
            </div>

            <span className="min-w-[34px] text-right text-xs font-extrabold tabular-nums text-slate-100 tracking-tight shrink-0 pointer-events-none">
              {formatTimer(recordSeconds)}
            </span>
          </>
        ) : isStarting ? (
          <>
            <span
              aria-hidden="true"
              className="w-7 h-7 rounded-full bg-sky-400/15 border border-sky-400/45 flex items-center justify-center shrink-0 pointer-events-none"
            >
              <Loader2 className="w-4 h-4 text-sky-300 animate-spin" />
            </span>

            <span className="flex-1 text-center text-xs font-extrabold text-sky-100 tracking-tight whitespace-nowrap truncate pointer-events-none">
              Starting mic...
            </span>

            <span className="w-6 h-6 shrink-0 pointer-events-none" aria-hidden="true" />
          </>
        ) : isGrafting ? (
          <>
            <span
              aria-hidden="true"
              className="w-7 h-7 rounded-full bg-amber-400/15 border border-amber-400/45 flex items-center justify-center shrink-0 pointer-events-none"
            >
              <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
            </span>

            <span className="flex-1 text-center text-xs font-extrabold text-amber-100 tracking-tight whitespace-nowrap truncate pointer-events-none">
              {thinkingLabel}
            </span>

            <span
              aria-hidden="true"
              className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-slate-300 shrink-0 pointer-events-none"
            >
              <X className="w-3.5 h-3.5 stroke-[2.5]" />
            </span>
          </>
        ) : (
          <>
            <div
              aria-hidden="true"
              className="relative h-[22px] w-full flex items-center justify-center pointer-events-none shrink-0"
            >
              {cooldownSeconds > 0 ? (
                <AlertTriangle className="w-[18px] h-[18px]" />
              ) : orbPhase === 'sorted' ? (
                <Check className="w-[21px] h-[21px] stroke-[2.75]" />
              ) : (
                <Mic className="w-[18px] h-[18px]" />
              )}
            </div>
            <span className="relative h-[12px] w-full flex items-center justify-center text-[9px] font-extrabold tabular-nums leading-none tracking-tight mt-0.5 pointer-events-none shrink-0">
              {cooldownSeconds > 0
                ? `${cooldownSeconds}s`
                : orbPhase === 'sorted'
                  ? 'Sorted'
                  : 'Denzel'}
            </span>
          </>
        )}
      </button>
    </>
  );
};

export const PaperDenzelAssistant = React.memo(PaperDenzelAssistantInner);

