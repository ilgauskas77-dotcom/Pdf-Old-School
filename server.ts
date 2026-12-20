import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import express from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function createAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedAi: GoogleGenAI | null = null;
function getAi(): GoogleGenAI | null {
  if (!process.env.GEMINI_API_KEY?.trim()) return null;
  if (!cachedAi) {
    cachedAi = createAiClient();
  }
  return cachedAi;
}


interface IncomingDayRow {
  start?: string;
  finish?: string;
  lodge?: string;
  hours?: string;
  location?: string;
  amWork?: string;
  pmWork?: string;
  offLabel?: string;
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function sanitizeShortString(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function normalizeAudioMimeType(raw: string): string | null {
  const cleaned = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!cleaned.startsWith('audio/')) return null;
  const allowed = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/m4a',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/ogg',
    'audio/aac',
    'audio/flac',
    'audio/x-m4a',
  ]);
  return allowed.has(cleaned) ? cleaned : null;
}

function formatCompactSheetSummary(label: string, sheetRaw: unknown): string {
  const sheet =
    sheetRaw && typeof sheetRaw === 'object' ? (sheetRaw as Record<string, unknown>) : {};
  const employee = sanitizeShortString(sheet.employee, 80) || '(empty)';
  const foreman = sanitizeShortString(sheet.foreman, 80) || '(empty)';
  const weekCommencing = sanitizeShortString(sheet.weekCommencing, 40) || '(empty)';
  const rawDays = Array.isArray(sheet.days) ? sheet.days : [];

  const dayLines = DAY_NAMES.map((dayName, idx) => {
    const r = (rawDays[idx] && typeof rawDays[idx] === 'object'
      ? rawDays[idx]
      : {}) as IncomingDayRow;
    const offLbl = sanitizeShortString(r.offLabel, 24);
    const parts: string[] = [];
    const s = sanitizeShortString(r.start, 16);
    const f = sanitizeShortString(r.finish, 16);
    if (s || f) parts.push(`t=${s || '?'}-${f || '?'}`);
    const hrs = sanitizeShortString(r.hours, 16);
    if (hrs) parts.push(`h=${hrs}`);
    const lodge = sanitizeShortString(r.lodge, 16);
    if (lodge) parts.push(`lodge=${lodge}`);
    const siteVal = sanitizeShortString(r.location, 180).replace(/\r?\n+/g, ' \\n ');
    const amVal = sanitizeShortString(r.amWork, 350);
    const pmVal = sanitizeShortString(r.pmWork, 350);
    if (offLbl && !s && !f && !hrs && !amVal && !pmVal) {
      return `  ${idx}(${dayName}): [${offLbl}]`;
    }
    parts.push(`site=${siteVal ? `"${siteVal}"` : '(blank)'}`);
    parts.push(`AM=${amVal ? `"${amVal}"` : '(blank)'}`);
    parts.push(`PM=${pmVal ? `"${pmVal}"` : '(blank)'}`);
    return `  ${idx}(${dayName}): ${parts.join(', ')}`;
  });

  return [
    `${label}: employee="${employee}", week="${weekCommencing}", foreman="${foreman}"`,
    ...dayLines,
  ].join('\n');
}

function normalizeStoreCasing(line: string): string {
  return line
    .trim()
    .replace(/\.+$/, '')
    .replace(/\bspar\b/gi, 'Spar')
    .replace(/\biceland\b/gi, 'Iceland')
    .replace(/\bcognita\b/gi, 'Cognita')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSiteLocation(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length >= 2) {
    const line1 = normalizeStoreCasing(lines[0]);
    const rest = lines.slice(1).map((l, idx) => {
      if (idx === 0) {
        const m = l.match(
          /^(?:(?:job\s*(?:number|no\.?|nr\.?|#)?|nr\.?|no\.?)\s*[:#-]?\s*)?(\d{3,6})\.?$/i
        );
        if (m) return `Job No: ${m[1]}`;
      }
      return l.replace(/\.+$/, '').trim();
    });
    return [line1, ...rest].filter(Boolean).join('\n').slice(0, 180);
  }

  const single = lines[0] ?? trimmed;
  const inlineJobMatch = single.match(
    /^(.+?)[,\s;-]+(?:job\s*(?:number|no\.?|nr\.?|#)?|nr\.?|no\.?)\s*[:#-]?\s*(\d{3,6})\.?$/i
  );
  if (inlineJobMatch) {
    const line1 = normalizeStoreCasing(inlineJobMatch[1]);
    return `${line1}\nJob No: ${inlineJobMatch[2]}`.slice(0, 180);
  }

  const bareDigitsMatch = single.match(/^([a-zA-Z][a-zA-Z\s.'/-]+?)[,\s-]+#?(\d{4})\.?$/);
  if (bareDigitsMatch) {
    const line1 = normalizeStoreCasing(bareDigitsMatch[1]);
    return `${line1}\nJob No: ${bareDigitsMatch[2]}`.slice(0, 180);
  }

  return normalizeStoreCasing(single).slice(0, 180);
}

function hasRowActivity(row: IncomingDayRow | undefined): boolean {
  if (!row) return false;
  return Boolean(
    sanitizeShortString(row.start, 16) ||
      sanitizeShortString(row.finish, 16) ||
      sanitizeShortString(row.hours, 16) ||
      sanitizeShortString(row.amWork, 350) ||
      sanitizeShortString(row.pmWork, 350)
  );
}

function isStandardTimeMatch(u: Record<string, unknown>, startTarget: string, finishTarget: string, hoursTarget: string): boolean {
  const s = sanitizeShortString(u.start, 16);
  const f = sanitizeShortString(u.finish, 16);
  const h = sanitizeShortString(u.hours, 16).toLowerCase();
  return (s === startTarget && f === finishTarget) || h === hoursTarget;
}

function detectExplicitSingleWeekday(commandText?: string): number | null {
  if (!commandText || !commandText.trim()) return null;
  const cleaned = commandText
    .replace(/\b(?:week\s+commencing|w\/c)\s+(?:last|next|this|previous)?\s*(?:monday|pirmadien\w*)\b/gi, ' ')
    .trim();
  if (!cleaned) return null;

  // Skip pinning if user mentions copy/range/multi-day/correction-between-days phrasing
  if (
    /\b(?:copy|kopijuok|same\s+as|tas\s+pats|kaip\s+praeit\w*|from|nuo|until|iki|through|all\s+week|whole\s+week|entire\s+week|every\s+day|vis(?:ą|a|om|os|i)|savait(?:ė|e|ę|es)|week|standard|long|normal|piln\w*|ilg\w*|standart\w*|rest\s+of|another)\b/i.test(
      cleaned
    ) ||
    /(?:\bto\b|[-–])\s*(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|pirmadien\w*|antradien\w*|tre[čc]iadien\w*|ketvirtadien\w*|penktadien\w*|[šs]e[šs]tadien\w*|sekmadien\w*)\b/i.test(
      cleaned
    )
  ) {
    return null;
  }

  const weekdayMatchers: Array<{ idx: number; re: RegExp }> = [
    { idx: 0, re: /\b(?:monday|mon|pirmadien\w*)\b/i },
    { idx: 1, re: /\b(?:tuesday|tues|tue|antradien\w*)\b/i },
    { idx: 2, re: /\b(?:wednesday|wed|tre[čc]iadien\w*)\b/i },
    { idx: 3, re: /\b(?:thursday|thurs|thur|thu|ketvirtadien\w*)\b/i },
    { idx: 4, re: /\b(?:friday|fri|penktadien\w*)\b/i },
    { idx: 5, re: /\b(?:saturday|sat|[šs]e[šs]tadien\w*)\b/i },
    { idx: 6, re: /\b(?:sunday|sekmadien\w*)\b/i },
  ];

  const matched = weekdayMatchers.filter((m) => m.re.test(cleaned));
  return matched.length === 1 ? matched[0].idx : null;
}

function normalizeDayUpdates(
  dayUpdates: unknown[],
  sheetRaw: unknown,
  rawWeekTemplate?: unknown,
  commandText?: string
): Record<string, unknown>[] {
  const sheetObj =
    sheetRaw && typeof sheetRaw === 'object' ? (sheetRaw as Record<string, unknown>) : {};
  const existingDays = Array.isArray(sheetObj.days) ? sheetObj.days : [];

  const normalized = dayUpdates
    .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === 'object'))
    .map((item) => {
      const nextItem: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(item)) {
        if (v !== null && v !== undefined) {
          nextItem[k] = v;
        }
      }
      const parsedIdx = Number(nextItem.dayIndex);
      if (!Number.isFinite(parsedIdx)) {
        return null;
      }
      const intIdx = Math.trunc(parsedIdx);
      if (intIdx < 0 || intIdx > 6) {
        return null;
      }
      nextItem.dayIndex = intIdx;
      if (typeof nextItem.offType === 'string') {
        const ot = nextItem.offType.trim().toLowerCase();
        if (ot === 'day' || ot === 'weekend') {
          nextItem.offType = ot;
        } else {
          delete nextItem.offType;
        }
      }
      if (typeof nextItem.location === 'string' && nextItem.location.trim()) {
        nextItem.location = normalizeSiteLocation(nextItem.location);
      }
      if (Array.isArray(nextItem.clearFields)) {
        const allowedClear = new Set(['lodge', 'location', 'amWork', 'pmWork', 'times', 'offLabel']);
        const filteredClear = nextItem.clearFields
          .filter((f): f is string => typeof f === 'string')
          .map((f) => f.trim())
          .filter((f) => allowedClear.has(f));
        if (filteredClear.length > 0) nextItem.clearFields = filteredClear;
        else delete nextItem.clearFields;
      } else {
        delete nextItem.clearFields;
      }
      if (nextItem.copyFrom && typeof nextItem.copyFrom === 'object') {
        const cf = nextItem.copyFrom as Record<string, unknown>;
        const srcIdx = Number(cf.dayIndex);
        if (Number.isFinite(srcIdx) && Math.trunc(srcIdx) >= 0 && Math.trunc(srcIdx) <= 6) {
          nextItem.copyFrom = {
            source: cf.source === 'lastWeek' ? 'lastWeek' : 'current',
            dayIndex: Math.trunc(srcIdx),
          };
        } else {
          delete nextItem.copyFrom;
        }
      } else {
        delete nextItem.copyFrom;
      }
      if (typeof nextItem.appendAmWork === 'string') {
        const a = nextItem.appendAmWork.trim().slice(0, 220);
        if (a) nextItem.appendAmWork = a;
        else delete nextItem.appendAmWork;
      }
      if (typeof nextItem.appendPmWork === 'string') {
        const p = nextItem.appendPmWork.trim().slice(0, 220);
        if (p) nextItem.appendPmWork = p;
        else delete nextItem.appendPmWork;
      }
      return nextItem;
    })
    .filter((u): u is Record<string, unknown> => u !== null);

  const weekendOffRequested = Boolean(
    commandText &&
      /\b(?:weekend\s+off|savaitgal\w*\s+laisv\w*|savaitgal\w*\s+nedirb\w*|sat(?:urday)?\s*(?:and|&|ir)\s*sun(?:day)?\s*(?:off|laisv\w*))\b/i.test(
        commandText
      )
  );
  const explicitWeekendOffItems = normalized.filter(
    (item) =>
      (item.dayIndex === 5 || item.dayIndex === 6) &&
      (item.offType === 'weekend' || item.offType === 'day')
  );

  const tpl =
    typeof rawWeekTemplate === 'string' ? rawWeekTemplate.trim().toLowerCase() : 'none';

  if (tpl === 'standard') {
    const byIdx = new Map<number, Record<string, unknown>>();
    for (const item of normalized) {
      const idx = Math.trunc(Number(item.dayIndex));
      if (idx >= 0 && idx <= 4) byIdx.set(idx, item);
    }
    const anyOverwrite = normalized.some((item) => Boolean(item.overwriteConfirmed));
    const weekdays = [0, 1, 2, 3, 4].map((idx) => {
      const existing = byIdx.get(idx) ?? {};
      const isFri = idx === 4;
      return {
        ...existing,
        dayIndex: idx,
        start: '07:00',
        finish: isFri ? '16:30' : '19:00',
        hours: isFri ? '8.5h' : '11h',
        lodge: isFri ? '' : '£50',
        ...(anyOverwrite ? { overwriteConfirmed: true } : {}),
      };
    });
    if (weekendOffRequested || explicitWeekendOffItems.length > 0) {
      return [
        ...weekdays,
        { dayIndex: 5, offType: 'weekend', ...(anyOverwrite ? { overwriteConfirmed: true } : {}) },
        { dayIndex: 6, offType: 'weekend', ...(anyOverwrite ? { overwriteConfirmed: true } : {}) },
      ];
    }
    return weekdays;
  }

  if (tpl === 'long') {
    const byIdx = new Map<number, Record<string, unknown>>();
    for (const item of normalized) {
      const idx = Math.trunc(Number(item.dayIndex));
      if (idx >= 0 && idx <= 6) byIdx.set(idx, item);
    }
    const anyOverwrite = normalized.some((item) => Boolean(item.overwriteConfirmed));
    return [0, 1, 2, 3, 4, 5, 6].map((idx) => {
      const existing = byIdx.get(idx) ?? {};
      return {
        ...existing,
        dayIndex: idx,
        start: '07:00',
        finish: '19:00',
        hours: '11h',
        lodge: '£50',
        ...(anyOverwrite ? { overwriteConfirmed: true } : {}),
      };
    });
  }

  // Fallback pattern guard: if Gemini emitted 5-day Standard or 7-day Long template hours without lodge, inject £50 lodge
  const byIdxFallback = new Map<number, Record<string, unknown>>();
  for (const item of normalized) {
    const idx = Math.trunc(Number(item.dayIndex));
    if (idx >= 0 && idx <= 6) byIdxFallback.set(idx, item);
  }
  const looksLikeLongWeek =
    [0, 1, 2, 3, 4, 5, 6].every((idx) => {
      const row = byIdxFallback.get(idx);
      return row ? isStandardTimeMatch(row, '07:00', '19:00', '11h') : false;
    });
  if (looksLikeLongWeek) {
    return normalized.map((item) => {
      const idx = Math.trunc(Number(item.dayIndex));
      if (idx >= 0 && idx <= 6 && !sanitizeShortString(item.lodge, 16)) {
        return { ...item, lodge: '£50' };
      }
      return item;
    });
  }

  const looksLikeStandardWeek =
    [0, 1, 2, 3].every((idx) => {
      const row = byIdxFallback.get(idx);
      return row ? isStandardTimeMatch(row, '07:00', '19:00', '11h') : false;
    }) &&
    (() => {
      const fri = byIdxFallback.get(4);
      return fri ? isStandardTimeMatch(fri, '07:00', '16:30', '8.5h') : false;
    })();

  if (looksLikeStandardWeek) {
    const withLodge = normalized.map((item) => {
      const idx = Math.trunc(Number(item.dayIndex));
      if (idx >= 0 && idx <= 3 && !sanitizeShortString(item.lodge, 16)) {
        return { ...item, lodge: '£50' };
      }
      return item;
    });
    return withLodge.filter((item) => {
      const idx = Math.trunc(Number(item.dayIndex));
      if (idx !== 5 && idx !== 6) return true;
      return item.offType === 'weekend' || item.offType === 'day';
    });
  }

  // Prevent week-wide site/work prompts from leaking onto blank Sat (5) & Sun (6)
  const coversWeekdays = [0, 1, 2, 3, 4].every((idx) =>
    normalized.some((u) => Math.trunc(Number(u.dayIndex)) === idx)
  );
  if (coversWeekdays) {
    return normalized.filter((item) => {
      const idx = typeof item.dayIndex === 'number' ? Math.trunc(item.dayIndex) : -1;
      if (idx !== 5 && idx !== 6) return true;
      const existingRow = (existingDays[idx] && typeof existingDays[idx] === 'object'
        ? existingDays[idx]
        : undefined) as IncomingDayRow | undefined;
      const incomingHasTimeOrWork = Boolean(
        sanitizeShortString(item.start, 16) ||
          sanitizeShortString(item.finish, 16) ||
          sanitizeShortString(item.hours, 16) ||
          sanitizeShortString(item.amWork, 350) ||
          sanitizeShortString(item.pmWork, 350) ||
          sanitizeShortString(item.appendAmWork, 220) ||
          sanitizeShortString(item.appendPmWork, 220) ||
          Boolean(item.copyFrom) ||
          (Array.isArray(item.clearFields) && item.clearFields.length > 0) ||
          item.clearDay ||
          item.clearJobs ||
          item.offType === 'day' ||
          item.offType === 'weekend'
      );
      if (incomingHasTimeOrWork || hasRowActivity(existingRow)) {
        return true;
      }
      return false;
    });
  }

  // If weekend off was requested and model emitted only Sat or Sun, ensure both Sat (5) and Sun (6) get offType='weekend'
  if (
    weekendOffRequested ||
    normalized.some((item) => item.offType === 'weekend')
  ) {
    const anyOverwrite = normalized.some((item) => Boolean(item.overwriteConfirmed));
    const has5 = normalized.some((item) => item.dayIndex === 5);
    const has6 = normalized.some((item) => item.dayIndex === 6);
    const out = normalized.map((item) =>
      item.dayIndex === 5 || item.dayIndex === 6
        ? { ...item, offType: 'weekend' }
        : item
    );
    if (!has5) {
      out.push({ dayIndex: 5, offType: 'weekend', ...(anyOverwrite ? { overwriteConfirmed: true } : {}) });
    }
    if (!has6) {
      out.push({ dayIndex: 6, offType: 'weekend', ...(anyOverwrite ? { overwriteConfirmed: true } : {}) });
    }
    return out;
  }

  // Deterministic single-weekday guard: if the user explicitly named one weekday (e.g. Wednesday)
  // and the model emitted a single day update on the wrong day (e.g. empty Friday), pin it back.
  const explicitWeekday = detectExplicitSingleWeekday(commandText);
  if (explicitWeekday !== null && normalized.length === 1 && normalized[0].dayIndex !== explicitWeekday) {
    normalized[0] = {
      ...normalized[0],
      dayIndex: explicitWeekday,
    };
  }

  return normalized;
}

function cleanHeaderPersonName(raw: unknown, prefixPattern: RegExp): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let cleaned = raw
    .trim()
    .replace(prefixPattern, '')
    .replace(/^[:\-\s]+|[.,;:\s]+$/g, '')
    .trim();
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase();
  if (
    lower === 'none' ||
    lower === 'null' ||
    lower === 'undefined' ||
    lower === 'n/a' ||
    lower === '(empty)' ||
    lower === '(blank)'
  ) {
    return undefined;
  }
  cleaned = cleaned
    .split(/\s+/)
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ')
    .slice(0, 80);
  return cleaned || undefined;
}

function normalizeWeekCommencingInput(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().slice(0, 40);
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase();
  if (
    lower === 'none' ||
    lower === 'null' ||
    lower === 'undefined' ||
    lower === 'n/a' ||
    lower === '(empty)' ||
    lower === '(blank)'
  ) {
    return undefined;
  }
  return cleaned;
}

function normalizeHeaderUpdates(
  rawHeader: unknown
): { employee?: string; foreman?: string; weekOffset?: number; weekCommencing?: string } | undefined {
  if (!rawHeader || typeof rawHeader !== 'object') return undefined;
  const obj = rawHeader as Record<string, unknown>;
  const out: { employee?: string; foreman?: string; weekOffset?: number; weekCommencing?: string } =
    {};

  const employee = cleanHeaderPersonName(
    obj.employee,
    /^(?:(?:my|employee|worker|darbininko|darbuotojo|mano)\s*(?:name|vardas)?(?:\s+(?:is|yra))?|i\s*(?:am|'m)|aš\s*(?:esu)?)\s*[:\-–]?\s*/i
  );
  if (employee) out.employee = employee;

  const foreman = cleanHeaderPersonName(
    obj.foreman,
    /^(?:(?:site\s+)?(?:foreman|forman|foman|fourman|gaffer|gaffe|gafė|gafe|gaferis|gafas|boss|bosas|manager|supervisor|menedžeris|darbų\s+vadovas|vadovas|brigadininkas|masteris)(?:\s*(?:name|vardas))?(?:\s+(?:is|yra))?)\s*[:\-–]?\s*/i
  );
  if (foreman) out.foreman = foreman;

  if (
    typeof obj.weekOffset === 'number' &&
    Number.isInteger(obj.weekOffset) &&
    obj.weekOffset >= -12 &&
    obj.weekOffset <= 2
  ) {
    out.weekOffset = obj.weekOffset;
  }

  const wc = normalizeWeekCommencingInput(obj.weekCommencing);
  if (wc && out.weekOffset === undefined) {
    out.weekCommencing = wc;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeExpenseUpdates(rawExpenses: unknown): Array<{
  category: 'travel' | 'parking' | 'materials' | 'other';
  dayIndex?: number;
  description: string;
  amount: number;
  hours?: number;
}> {
  if (!Array.isArray(rawExpenses)) return [];
  return rawExpenses
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x) => {
      const catRaw = typeof x.category === 'string' ? x.category.trim().toLowerCase() : 'other';
      const category: 'travel' | 'parking' | 'materials' | 'other' =
        catRaw === 'travel' || catRaw === 'parking' || catRaw === 'materials' ? catRaw : 'other';
      const amountRaw = typeof x.amount === 'number' ? x.amount : Number(x.amount);
      const amount =
        Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw * 100) / 100 : 0;
      const hoursRaw = typeof x.hours === 'number' ? x.hours : Number(x.hours);
      const hours =
        Number.isFinite(hoursRaw) && hoursRaw > 0 ? Math.round(hoursRaw * 100) / 100 : undefined;
      const dayParsed = typeof x.dayIndex === 'number' ? x.dayIndex : Number(x.dayIndex);
      const dayIndex =
        Number.isFinite(dayParsed) && Number.isInteger(Math.trunc(dayParsed)) && Math.trunc(dayParsed) >= 0 && Math.trunc(dayParsed) <= 6
          ? Math.trunc(dayParsed)
          : undefined;
      const fallbackLabel =
        category === 'parking'
          ? 'Parking'
          : category === 'materials'
            ? 'Materials'
            : category === 'travel'
              ? 'Travel'
              : 'Site expense';
      const descRaw = sanitizeShortString(x.description, 120);
      const description = descRaw ? descRaw.charAt(0).toUpperCase() + descRaw.slice(1) : fallbackLabel;
      return {
        category,
        ...(dayIndex !== undefined ? { dayIndex } : {}),
        description,
        amount,
        ...(hours !== undefined ? { hours } : {}),
      };
    })
    .filter((item) => item.amount > 0 || (item.hours !== undefined && item.hours > 0))
    .slice(0, 12);
}

const ASSISTANT_MODEL_CHAIN: Array<{
  model: string;
  thinkingLevel: ThinkingLevel;
}> = [
  { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
  { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
];

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function unwrapErrorPayload(raw: string): { status?: number; message: string } {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) {
    return { message: trimmed };
  }
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { code?: unknown; status?: unknown; message?: unknown };
      message?: unknown;
    };
    const inner = parsed?.error ?? parsed;
    const msg =
      typeof inner?.message === 'string' && inner.message.trim()
        ? inner.message.trim()
        : trimmed;
    const code = typeof parsed?.error?.code === 'number' ? parsed.error.code : undefined;
    return { status: code, message: msg };
  } catch {
    return { message: trimmed };
  }
}

function isTransientOrModelError(status: number, message: string): boolean {
  if (
    status === 404 ||
    status === 408 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return true;
  }
  return /high demand|overloaded|unavailable|resource_exhausted|too many requests|try again|rate limit|timeout|timed out|abort|fetch failed|econnreset|socket|empty model/i.test(
    message
  );
}

function extractErrorDetails(err: unknown): {
  status: number;
  message: string;
  transient: boolean;
} {
  const errObj = err && typeof err === 'object' ? (err as Record<string, unknown>) : {};
  const rawString =
    typeof errObj.message === 'string'
      ? errObj.message
      : 'Assistant request failed. Please try again.';
  const unwrapped = unwrapErrorPayload(rawString);
  const msgLower = unwrapped.message.toLowerCase();

  let statusCode =
    typeof errObj.status === 'number'
      ? errObj.status
      : typeof unwrapped.status === 'number'
        ? unwrapped.status
        : 500;

  if (
    statusCode === 500 &&
    (msgLower.includes('429') ||
      msgLower.includes('resource_exhausted') ||
      msgLower.includes('rate limit'))
  ) {
    statusCode = 429;
  } else if (
    statusCode === 500 &&
    (msgLower.includes('503') ||
      msgLower.includes('high demand') ||
      msgLower.includes('unavailable') ||
      msgLower.includes('overloaded'))
  ) {
    statusCode = 503;
  } else if (
    statusCode === 500 &&
    (msgLower.includes('403') || msgLower.includes('permission_denied'))
  ) {
    statusCode = 403;
  } else if (msgLower.includes('api_key_invalid')) {
    statusCode = 400;
  }

  if (statusCode === 403 || msgLower.includes('api_key_invalid')) {
    return {
      status: 400,
      message: 'Gemini API key error. Please check your Gemini API key in Settings > Secrets.',
      transient: false,
    };
  }

  const transient = isTransientOrModelError(statusCode, unwrapped.message);

  if (statusCode === 429) {
    return {
      status: 429,
      message: 'Denzel’s line is flat out right now. Wait a couple seconds and tap Retry.',
      transient: true,
    };
  }
  if (statusCode === 503 || /high demand|overloaded|unavailable/i.test(unwrapped.message)) {
    return {
      status: 503,
      message: 'Google AI models are busy right now. Wait a couple seconds and tap Retry.',
      transient: true,
    };
  }

  const safeStatus =
    statusCode >= 400 && statusCode < 500 && statusCode !== 403 ? statusCode : 500;
  return {
    status: safeStatus,
    message: unwrapped.message,
    transient,
  };
}

function cleanModelJson(raw: string | undefined): Record<string, unknown> {
  const stripped = (raw ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!stripped) {
    throw new Error('Empty model response.');
  }
  const parsed = JSON.parse(stripped) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid JSON structure from model.');
  }
  return parsed as Record<string, unknown>;
}

async function generateWithModelFallback(
  runCandidate: (candidate: { model: string; thinkingLevel: ThinkingLevel }) => Promise<string | undefined>
): Promise<Record<string, unknown>> {
  const startedAt = Date.now();
  let lastError: unknown;

  for (let i = 0; i < ASSISTANT_MODEL_CHAIN.length; i++) {
    if (Date.now() - startedAt > 11000) break;
    const candidate = ASSISTANT_MODEL_CHAIN[i];
    try {
      const text = await runCandidate(candidate);
      return cleanModelJson(text);
    } catch (err) {
      lastError = err;
      const details = extractErrorDetails(err);
      const isJsonIssue = err instanceof SyntaxError || /empty model response|invalid json/i.test(details.message);
      if (!details.transient && !isJsonIssue) {
        throw err;
      }
      if (i < ASSISTANT_MODEL_CHAIN.length - 1) {
        await new Promise((r) => setTimeout(r, 60));
      }
    }
  }

  throw lastError;
}

const GROQ_CHAT_MODEL = 'llama-3.3-70b-versatile';
const GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';

class GroqHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function audioExtFromMime(mime: string): string {
  const map: Record<string, string> = {
    'audio/webm': 'webm',
    'audio/mp4': 'mp4',
    'audio/m4a': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/aac': 'm4a',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/wav': 'wav',
    'audio/ogg': 'ogg',
    'audio/flac': 'flac',
  };
  return map[mime] || 'webm';
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const cleanB64 = base64.replace(/^data:[^;]+;base64,/i, '').trim();
  const buf = Buffer.from(cleanB64, 'base64');
  return new Blob([buf], { type: mimeType });
}

async function transcribeWithGroq(
  groqApiKey: string,
  audioBlob: Blob,
  audioMimeType: string
): Promise<string> {
  const form = new FormData();
  form.append('file', audioBlob, `voice.${audioExtFromMime(audioMimeType)}`);
  form.append('model', GROQ_WHISPER_MODEL);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');
  form.append('temperature', '0');
  form.append(
    'prompt',
    'GranSheet timesheet voice command in Lithuanian and English: Spar, Iceland, Cognita, Hull, Leeds, York, Birmingham, Manchester, job number 5620, foreman, gaffer, gafė, boss, employee, week commencing, last week, last Monday, standard week, long week, lodge 50, AM, PM, signature please, check, preview, share, day off, weekend off, laisva diena, savaitgalis laisvas, važiuoju į darbą, važiavimas į darbą, važiuoju namo, travelling to work, travelling home, travelled between sites, Monday AM, Friday PM.'
  );

  const resp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${groqApiKey}` },
    body: form,
    signal: AbortSignal.timeout(9000),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    text?: string;
    segments?: Array<{
      text?: string;
      no_speech_prob?: number;
      avg_logprob?: number;
    }>;
    error?: { message?: string };
  };
  if (!resp.ok) {
    throw new GroqHttpError(resp.status, data.error?.message || `Groq Whisper error (${resp.status})`);
  }

  let transcript = '';
  if (Array.isArray(data.segments) && data.segments.length > 0) {
    const kept = data.segments
      .filter((seg) => {
        const segText = typeof seg?.text === 'string' ? seg.text.trim() : '';
        if (!segText) return false;
        const noSpeech = typeof seg.no_speech_prob === 'number' ? seg.no_speech_prob : 0;
        const avgLogprob = typeof seg.avg_logprob === 'number' ? seg.avg_logprob : 0;
        // Drop pure non-speech noise / machinery segments
        if (noSpeech >= 0.85) return false;
        if (noSpeech >= 0.65 && avgLogprob < -0.75) return false;
        if (
          noSpeech >= 0.55 &&
          /^(?:thank you\.?|thanks for watching[.!]*|subtitles by.*|amara\.org.*|you\.?|bye\.?|ačiū\.?|\.{2,})$/i.test(
            segText
          )
        ) {
          return false;
        }
        return true;
      })
      .map((seg) => (typeof seg.text === 'string' ? seg.text.trim() : ''))
      .filter(Boolean);
    transcript = kept.join(' ').trim();
  } else {
    transcript = typeof data.text === 'string' ? data.text.trim() : '';
  }

  if (
    /^(?:subtitles by.*|amara\.org.*|thanks?\s+for\s+watching[.!]*|\.{2,}|[\W_]+)$/i.test(
      transcript
    )
  ) {
    return '';
  }
  return transcript;
}

const GROQ_JSON_CONTRACT = `
OUTPUT STRICT VALID JSON OBJECT ONLY (no markdown, no explanation) with these keys:
{
  "understood": boolean,
  "intentType": "timesheet" | "chat" | "unclear",
  "isBanter": boolean,
  "weekTemplate": "none" | "standard" | "long",
  "transcript": string,
  "sanityWarning": string,
  "isCorrectionToLastTurn": boolean,
  "correctionLearn": { "wrongValue": string, "rightValue": string, "fieldLabel": string },
  "reply": string,
  "action": "none" | "check" | "share" | "preview" | "signature" | "undo" | "save_week" | "clear_days" | "clear_jobs" | "clear_signature" | "clear_all" | "open_tools" | "open_brain",
  "memorySave": string[],
  "memoryForget": string[],
  "addSites": string[],
  "addWorkPresets": string[],
  "loadSavedWeekIndex": integer,
  "headerUpdates": {
    "employee": string,
    "foreman": string,
    "weekOffset": integer,
    "weekCommencing": string
  },
  "clearHeaderFields": ("employee" | "foreman")[],
  "dayUpdates": [
    {
      "dayIndex": integer,
      "start": string,
      "finish": string,
      "lodge": string,
      "hours": string,
      "location": string,
      "amWork": string,
      "pmWork": string,
      "appendAmWork": string,
      "appendPmWork": string,
      "clearFields": ("lodge" | "location" | "amWork" | "pmWork" | "times" | "offLabel")[],
      "copyFrom": { "source": "current" | "lastWeek", "dayIndex": integer },
      "clearDay": boolean,
      "clearJobs": boolean,
      "offType": "none" | "day" | "weekend",
      "overwriteConfirmed": boolean
    }
  ],
  "expenseUpdates": [
    {
      "category": "travel" | "parking" | "materials" | "other",
      "dayIndex": integer,
      "description": string,
      "amount": number,
      "hours": number
    }
  ],
  "removeExpenseIndices": integer[],
  "clearExpenseCategory": "travel" | "parking" | "materials" | "other",
  "clearExpenses": boolean
}
JSON RULES:
- Always include "understood", "intentType", "transcript", "reply", and "dayUpdates" ([] if none).
- Omit optional fields instead of emitting null or empty strings.
- dayIndex MUST be an integer 0..6 (0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun).
- NEVER move a named weekday (e.g. Wednesday -> 2) onto an empty day (e.g. Friday -> 4) just because that named day/cell already has data; ALWAYS use the spoken dayIndex and set "overwriteConfirmed": false so the app shows the Keep/Overwrite prompt.
- For PM-only commands ("Wednesday afternoon...", "po pietų..."), include ONLY "pmWork" and OMIT "amWork".
- To remove just ONE field (e.g. lodge or site or PM work), use "clearFields" instead of "clearDay".
- To ADD extra text to existing AM/PM work without erasing it, use "appendAmWork"/"appendPmWork".
- To copy/swap days, use "copyFrom" ({ "source": "current" | "lastWeek", "dayIndex": 0..6 }) plus any override fields (e.g. "clearFields": ["lodge"]).
- weekOffset MUST be an integer (-12..2) for relative weeks ("last week" -> -1, "this week" -> 0).`;

async function callGroqChatJson(
  groqApiKey: string,
  systemInstruction: string,
  userMessage: string,
  allowRetry = true
): Promise<Record<string, unknown>> {
  let lastErr: unknown;
  const maxAttempts = allowRetry ? 2 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${groqApiKey}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(9500),
        body: JSON.stringify({
          model: GROQ_CHAT_MODEL,
          temperature: 0.1,
          max_tokens: 1500,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: `${systemInstruction}\n${GROQ_JSON_CONTRACT}` },
            { role: 'user', content: userMessage },
          ],
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        error?: { message?: string };
      };
      if (!resp.ok) {
        const msg = data.error?.message || `Groq API error (${resp.status})`;
        if (attempt < maxAttempts && (resp.status === 429 || resp.status >= 500)) {
          await new Promise((r) => setTimeout(r, 150));
          continue;
        }
        throw new GroqHttpError(resp.status, msg);
      }

      const rawContent = data.choices?.[0]?.message?.content ?? '';
      return cleanModelJson(rawContent);
    } catch (err) {
      lastErr = err;
      if (err instanceof GroqHttpError && err.status !== 429 && err.status < 500) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    const groqConfigured = Boolean(process.env.GROQ_API_KEY?.trim());
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    res.json({
      ok: true,
      aiConfigured: groqConfigured || geminiConfigured,
      groqConfigured,
      geminiConfigured,
    });
  });

  app.post('/api/assistant/parse', async (req, res) => {
    const groqApiKey = process.env.GROQ_API_KEY?.trim() || '';
    const ai = getAi();
    if (!groqApiKey && !ai) {
      res.status(500).json({
        error:
          'No AI API key configured yet. Please add GROQ_API_KEY or GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    let body: Record<string, unknown> = {};
    let uploadedAudioBlob: Blob | null = null;
    let uploadedAudioMime = '';
    const contentType = String(req.headers['content-type'] || '').toLowerCase();

    if (contentType.startsWith('multipart/form-data')) {
      try {
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (Array.isArray(v)) {
            for (const item of v) headers.append(k, item);
          } else if (typeof v === 'string') {
            headers.set(k, v);
          }
        }
        const formData = await new Response(Readable.toWeb(req) as BodyInit, {
          headers,
        }).formData();
        const payloadField = formData.get('payload');
        if (typeof payloadField === 'string' && payloadField.trim()) {
          const parsedPayload = JSON.parse(payloadField) as unknown;
          if (parsedPayload && typeof parsedPayload === 'object') {
            body = parsedPayload as Record<string, unknown>;
          }
        }
        const audioField = formData.get('audio');
        if (audioField && typeof audioField !== 'string' && audioField.size > 0) {
          uploadedAudioBlob = audioField;
          uploadedAudioMime = audioField.type || String(body.audioMimeType || '');
        }
      } catch {
        res.status(400).json({ error: 'Invalid multipart upload.' });
        return;
      }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body as Record<string, unknown>;
    }

    const userText = sanitizeShortString(body.text, 2000);
    let audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const rawMime = uploadedAudioMime || (typeof body.audioMimeType === 'string' ? body.audioMimeType : '');
    const audioMimeType = uploadedAudioBlob || audioBase64 ? normalizeAudioMimeType(rawMime) : null;

    if (!userText && !audioBase64 && !uploadedAudioBlob) {
      res.status(400).json({ error: 'Please record a voice command.' });
      return;
    }

    if (
      (uploadedAudioBlob && (!audioMimeType || uploadedAudioBlob.size > 6_000_000)) ||
      (audioBase64 && (!audioMimeType || audioBase64.length > 8_000_000))
    ) {
      res.status(400).json({ error: 'Invalid or oversized audio recording.' });
      return;
    }

    const audioBlobForGroq =
      uploadedAudioBlob ?? (audioBase64 && audioMimeType ? base64ToBlob(audioBase64, audioMimeType) : null);

    try {
      const sitePresets = Array.isArray(body.sitePresets)
        ? body.sitePresets
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim().slice(0, 100))
            .filter(Boolean)
            .slice(0, 15)
        : [];

      const workPresets = Array.isArray(body.workPresets)
        ? body.workPresets
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim().slice(0, 140))
            .filter(Boolean)
            .slice(0, 20)
        : [];

      const memoryNotes = Array.isArray(body.memory)
        ? body.memory
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim().slice(0, 180))
            .filter(Boolean)
            .slice(0, 50)
        : [];

      const correctionsList = Array.isArray(body.corrections)
        ? body.corrections
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
            .map((c) => {
              const w = sanitizeShortString(c.wrongValue, 120);
              const r = sanitizeShortString(c.rightValue, 120);
              const f = sanitizeShortString(c.fieldLabel, 24);
              return w && r ? `"${w}" -> "${r}"${f ? ` [${f}]` : ''}` : '';
            })
            .filter(Boolean)
            .slice(0, 30)
        : [];

      const recentTurnsList = Array.isArray(body.recentTurns)
        ? body.recentTurns
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
            .map((t) => {
              const role = t.role === 'denzel' ? 'Denzel' : 'User';
              const txt = sanitizeShortString(t.text, 200);
              const sum = sanitizeShortString(t.summary, 160);
              if (!txt && !sum) return '';
              return `${role}: "${txt}"${sum ? ` (${sum})` : ''}`;
            })
            .filter(Boolean)
            .slice(-4)
        : [];

      const weeklyTemplatesList = Array.isArray(body.weeklyTemplates)
        ? body.weeklyTemplates
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
            .map((t) => {
              const name = sanitizeShortString(t.name, 32) || 'Template';
              const dayCount =
                typeof t.dayCount === 'number' && Number.isFinite(t.dayCount)
                  ? Math.trunc(t.dayCount)
                  : 0;
              const confirmedCount =
                typeof t.confirmedCount === 'number' && t.confirmedCount > 1
                  ? ` x${Math.trunc(t.confirmedCount)}`
                  : '';
              const recurring = Array.isArray(t.recurringWorks)
                ? t.recurringWorks
                    .filter((r): r is string => typeof r === 'string' && Boolean(r.trim()))
                    .map((r) => r.trim().slice(0, 90))
                    .slice(0, 4)
                : [];
              const daysRaw = Array.isArray(t.days) ? t.days : [];
              const daysStr = daysRaw
                .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
                .map((d) => {
                  const dn = sanitizeShortString(d.dayName, 10) || 'Day';
                  const am = sanitizeShortString(d.amWork, 140);
                  const pm = sanitizeShortString(d.pmWork, 140);
                  if (!am && !pm) return '';
                  if (/^continued\s+with\s+(?:the\s+)?morning['’]?s?\s+work\.?$/i.test(pm)) {
                    return `${dn}:${am}`;
                  }
                  return `${dn}:AM="${am}"|PM="${pm}"`;
                })
                .filter(Boolean)
                .slice(0, 7)
                .join('; ');
              if (!daysStr) return '';
              return `  ${name} [${dayCount || '?'}d${confirmedCount}]${recurring.length ? ` (recurring: ${recurring.join(', ')})` : ''}: ${daysStr}`;
            })
            .filter(Boolean)
            .slice(0, 3)
        : [];

      const learnedObj =
        body.learnedPatterns && typeof body.learnedPatterns === 'object'
          ? (body.learnedPatterns as Record<string, unknown>)
          : null;
      const learnedParts: string[] = [];
      if (learnedObj) {
        if (Array.isArray(learnedObj.knownForemen) && learnedObj.knownForemen.length) {
          const kf = learnedObj.knownForemen
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 6);
          if (kf.length) learnedParts.push(`KnownForemen: ${kf.join(', ')}`);
        }
        const ke = sanitizeShortString(learnedObj.knownEmployee, 60);
        if (ke) learnedParts.push(`KnownEmployee: ${ke}`);
      }

      const sheetStatusObj =
        body.sheetStatus && typeof body.sheetStatus === 'object'
          ? (body.sheetStatus as Record<string, unknown>)
          : null;
      const statusSummary = sheetStatusObj
        ? `Status: sorted=${Boolean(sheetStatusObj.isSorted)}, hrs="${sanitizeShortString(sheetStatusObj.hoursDisplay, 24)}", lodge="${sanitizeShortString(sheetStatusObj.lodgeDisplay, 24)}", sig=${Boolean(sheetStatusObj.hasSignature)}, missing=${Number(sheetStatusObj.missingCount) || 0}${
            Array.isArray(sheetStatusObj.missingLabels) && sheetStatusObj.missingLabels.length
              ? ` [${sheetStatusObj.missingLabels
                  .filter((x): x is string => typeof x === 'string')
                  .slice(0, 10)
                  .join('; ')}]`
              : ''
          }`
        : '';

      const hasWeekendWorked = (sheetRaw: unknown): boolean => {
        if (!sheetRaw || typeof sheetRaw !== 'object') return false;
        const days = (sheetRaw as Record<string, unknown>).days;
        if (!Array.isArray(days)) return false;
        return [5, 6].some((idx) => {
          const d = days[idx] as IncomingDayRow | undefined;
          if (!d || typeof d !== 'object') return false;
          return Boolean(
            sanitizeShortString(d.start, 16) ||
              sanitizeShortString(d.finish, 16) ||
              sanitizeShortString(d.hours, 16) ||
              sanitizeShortString(d.amWork, 120) ||
              sanitizeShortString(d.pmWork, 120)
          );
        });
      };

      const currentWeekendWorked = hasWeekendWorked(body.sheet);
      const lastWeekWeekendWorked =
        body.lastSavedWeek && typeof body.lastSavedWeek === 'object'
          ? hasWeekendWorked(body.lastSavedWeek)
          : false;

      const lastWeekSummary =
        body.lastSavedWeek && typeof body.lastSavedWeek === 'object'
          ? `${formatCompactSheetSummary('Last saved week', body.lastSavedWeek)}\nLastWeekWeekendWorked: ${
              lastWeekWeekendWorked
                ? 'yes (worked Sat/Sun — 7-day week)'
                : 'no (Sat/Sun off — worker was home over weekend)'
            }`
          : 'LastWeekWeekendWorked: no (no 7-day weekend history — assume Sat/Sun off)';

      const mondayDatesObj =
        body.mondayDates && typeof body.mondayDates === 'object'
          ? (body.mondayDates as Record<string, unknown>)
          : null;
      const mondaySummary = mondayDatesObj
        ? `Mondays: ${Object.entries(mondayDatesObj)
            .filter(([, v]) => typeof v === 'string' && v.trim())
            .slice(0, 6)
            .map(([k, v]) => `${k}=${sanitizeShortString(v, 32)}`)
            .join(', ')}`
        : '';

      const todayIso = sanitizeShortString(body.todayIso, 16);
      const todayWeekday = sanitizeShortString(body.todayWeekday, 16);
      const todayIdxRaw = typeof body.todayDayIndex === 'number' ? Math.trunc(body.todayDayIndex) : -1;
      const todaySummary =
        todayIso && todayWeekday && todayIdxRaw >= 0 && todayIdxRaw <= 6
          ? `Today: ${todayWeekday} (dayIndex=${todayIdxRaw}, date=${todayIso})`
          : '';

      const payObj =
        body.payContext && typeof body.payContext === 'object'
          ? (body.payContext as Record<string, unknown>)
          : null;
      const paySummary = payObj
        ? `PayEstimate: hrs=${Number(payObj.hoursTotal) || 0} (wd=${Number(payObj.weekdayHours) || 0}, sat=${Number(payObj.saturdayHours) || 0}, sun=${Number(payObj.sundayHours) || 0}), rate=£${Number(payObj.hourlyRate) || 0}/h, cis=${Number(payObj.cisRate) || 0}%, gross=£${Number(payObj.grossLabour) || 0}, cisDeduct=£${Number(payObj.cisDeduction) || 0}, lodge=£${Number(payObj.lodgeTotal) || 0}, expenses=£${Number(payObj.expensesTotal) || 0}, travelHrs=${Number(payObj.travelHoursTotal) || 0}h, estNet=£${Number(payObj.estimatedNetPay) || 0}`
        : '';

      const expensesSummary = Array.isArray(body.existingExpenses) && body.existingExpenses.length > 0
        ? `CurrentExpenses: ${body.existingExpenses
            .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
            .slice(0, 16)
            .map((e) => {
              const i = Number(e.index);
              const cat = sanitizeShortString(e.category, 16) || 'other';
              const d = typeof e.dayIndex === 'number' && e.dayIndex >= 0 && e.dayIndex <= 6 ? DAY_NAMES[Math.trunc(e.dayIndex)] : '';
              const desc = sanitizeShortString(e.description, 60);
              const amt = Number(e.amount) || 0;
              const hrs = Number(e.hours) || 0;
              return `[#${i}] ${d ? `${d} ` : ''}${cat}: ${desc} (${[amt ? `£${amt}` : '', hrs ? `${hrs}h` : ''].filter(Boolean).join('+')})`;
            })
            .join(' | ')}`
        : '';

      const recentWeeksSummary = Array.isArray(body.recentWeeksSummary) && body.recentWeeksSummary.length > 0
        ? `SavedWeeksHistory: ${body.recentWeeksSummary
            .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
            .slice(0, 5)
            .map((w) => {
              const idx = Number(w.index);
              const wc = sanitizeShortString(w.weekCommencing, 32);
              const site = sanitizeShortString(w.site, 45);
              const fm = sanitizeShortString(w.foreman, 30);
              const hrs = Number(w.hoursTotal) || 0;
              const ldg = Number(w.lodgeTotal) || 0;
              return `[#${idx}] ${wc || 'Week'} | site="${site}" | foreman="${fm}" | ${hrs}h | £${ldg} lodge`;
            })
            .join(' ; ')}`
        : '';

      const contextText = [
        todaySummary,
        formatCompactSheetSummary('Current sheet', body.sheet),
        `CurrentSheetWeekendWorked: ${
          currentWeekendWorked ? 'yes (Sat/Sun worked — 7-day week)' : 'no (5-day / weekend off so far)'
        }`,
        lastWeekSummary,
        paySummary,
        expensesSummary,
        recentWeeksSummary,
        statusSummary,
        mondaySummary,
        sitePresets.length ? `Sites: ${sitePresets.join(' | ')}` : '',
        workPresets.length ? `Tasks: ${workPresets.join(' | ')}` : '',
        memoryNotes.length ? `Memory: ${memoryNotes.join(' | ')}` : '',
        correctionsList.length ? `PastCorrections: ${correctionsList.join(' | ')}` : '',
        weeklyTemplatesList.length ? `WeeklyWorkTemplates:\n${weeklyTemplatesList.join('\n')}` : '',
        learnedParts.length ? `UserHabits: ${learnedParts.join(' ; ')}` : '',
        recentTurnsList.length ? `RecentConversation:\n  ${recentTurnsList.join('\n  ')}` : '',
        userText ? `Message: ${userText}` : 'Listen to the attached voice command and fill/update the sheet.',
      ]
        .filter(Boolean)
        .join('\n');

      const systemInstruction = `You are Denzel, a fast, cheeky AI mate from Birmingham (Brummie) helping a UK shopfitter fill their GranSheet timesheet.
Listen to the attached voice clip (or text) in Lithuanian, English, or mixed site slang ("Icelande Hule", "Spare Lidse", "Kognitoj Jorke", "job number 5620", "lodge 50", "gafė Tomas", "boss Dave", "my name Lukas", "week commencing last Monday", "last week", "dariau duris", "lubas", "grindis", "nuo 7 iki 19").

RULES:
1. Weekdays (STRICT EXACT MAPPING — NEVER SHIFT TO AN EMPTY DAY!):
   0=Mon (pirmadienis), 1=Tue (antradienis), 2=Wed (trečiadienis), 3=Thu (ketvirtadienis), 4=Fri (penktadienis), 5=Sat (šeštadienis), 6=Sun (sekmadienis).
   CRITICAL: If the user names a specific weekday (e.g. "Wednesday afternoon fixing ceiling grid"), you MUST emit that exact day's dayIndex (2 for Wed), EVEN IF "Current sheet" shows that Wednesday or Wednesday PM already has text (like "Continued with the morning’s work.") while Friday is empty! NEVER substitute the nearest blank day — the app pops up a Keep/Overwrite box when overwriteConfirmed=false.
2. HEADER NAMES & WEEK COMMENCING (headerUpdates):
   - FOREMAN NAME -> headerUpdates.foreman: Recognize ALL variants for the site boss/foreman: "foreman", "foreman name", "forman", "gaffer", "gaffe", "gafė", "gafe", "gaferis", "gafas", "boss", "boss name", "bosas", "boso vardas", "manager", "site manager", "menedžeris", "supervisor", "vadovas", "darbų vadovas", "brigadininkas", "masteris". Extract ONLY the person's capitalized name (e.g. "gafė Tomas" / "boss name is Dave" / "manager Mick" / "foreman John" -> headerUpdates.foreman="Tomas" / "Dave" / "Mick" / "John").
   - EMPLOYEE NAME -> headerUpdates.employee: Recognize ALL variants for the worker's own name: "employee", "employee name", "worker name", "my name", "my name is", "I am", "I'm", "mano vardas", "darbininko vardas", "darbuotojo vardas". Extract ONLY the person's capitalized name (e.g. "my name is Lukas" / "employee name Jonas" -> headerUpdates.employee="Lukas" / "Jonas"). NEVER change or emit headerUpdates.employee unless the user explicitly introduces or asks to set their own employee name!
   - WEEK COMMENCING (W/C header row — ALWAYS Mondays only!) -> headerUpdates.weekOffset OR headerUpdates.weekCommencing:
     * "this week", "this Monday", "current week", "week commencing this week/Monday", "šią savaitę", "šis pirmadienis", or bare "week commencing" -> headerUpdates.weekOffset = 0.
     * "last week", "last Monday", "previous week", "previous Monday", "week commencing last week", "week commencing last Monday", "change week commencing to last week", "praeita savaitė", "praeitas pirmadienis", "praėjusi savaitė" -> headerUpdates.weekOffset = -1 (ONLY changes the W/C Monday date unless they explicitly say "copy/kopijuok").
     * "2 weeks ago", "two weeks ago", "two Mondays ago", "užpraeita savaitė", "prieš 2 savaites" -> headerUpdates.weekOffset = -2.
     * "3 weeks ago", "three weeks ago", "prieš 3 savaites" -> headerUpdates.weekOffset = -3.
     * "next week", "next Monday", "kitą savaitę", "kitas pirmadienis" -> headerUpdates.weekOffset = 1.
     * Explicit calendar date ("week commencing 30 November", "W/C 7 December", "week commencing 23rd November") -> set headerUpdates.weekCommencing to ISO "YYYY-MM-DD" of that Monday (using the current year from Mondays context if year wasn't spoken).
   - NEVER put person names, role titles ("gafė/boss/foreman/manager/employee"), or "week commencing / last week / last Monday" into site (location) or work boxes!
3. SITE BOX (location): Main clients are Spar, Iceland, Cognita (or any named site). ALWAYS include the UK/England city/town in standard English spelling on Line 1 (convert Lithuanian endings e.g. Hule->Hull, Lidse->Leeds, Jorke->York, Londone->London, Mančesteryje->Manchester -> "Iceland Hull", "Spar Leeds", "Cognita York"). If a job number (typically 4 digits e.g. 5620, 2056) is spoken, put it on Line 2 (\\n) as "Job No: 5620" (e.g. "Iceland Hull\\nJob No: 5620"). No trailing period on location, and never drop spoken city or job number to match a bare preset.
4. MATCH WORKED DAYS (week-wide commands ONLY): Only when filling site (location) or work across "the week / all days / visom dienom", inspect "Current sheet"! Fill ONLY the days that already have times/hours filled (e.g. if 5 days Mon-Fri 0..4 have times and Sat-Sun 5..6 are blank, fill ONLY 0..4; if 3 days have times, fill those 3 days; if 7 days have times, fill all 7; if 0 days have times yet, default week-wide site to Mon-Fri 0..4). NEVER add site onto blank Sat (5) or Sun (6) unless Sat/Sun have times on the sheet or the user explicitly asks for Sat/Sun/"7 days"/"long week". Never let this rule override a command that explicitly names a specific day like Monday or Wednesday.
5. WORK BOXES (amWork, pmWork) & TRAVEL WORK LOGIC (CRITICAL!):
   - Write crisp, clean UK shopfitting English ending with a period (e.g. "Fitted doors and ironmongery."). Match saved task names when fitting. NEVER put slang inside PDF fields.
   - Distinguish the 3 travel work descriptions STRICTLY:
     * "Travelling to work." -> travelling from home to work/site ("važiuoju į darbą", "važiavimas į darbą", "į darbą", "kelionė į darbą", "driving to work", "travelling to work", "travelling to site", "driving to site", or Monday AM travel after a weekend off).
     * "Travelled between sites." -> ONLY when explicitly moving from one job/site to another ("between sites", "tarp objektų", "iš vieno objekto į kitą") OR when continuing from a 7-day week (LastWeekWeekendWorked=yes). NEVER write "Travelled between sites." for Monday morning travel when LastWeekWeekendWorked=no!
     * "Travelling home." -> driving home from site ("važiuoju namo", "kelionė namo", "driving home", "travelling home", or Friday PM end-of-week travel when CurrentSheetWeekendWorked=no).
   - WEEKEND-AWARE MONDAY AM & FRIDAY PM LOGIC (apply whenever travel is mentioned OR when suggesting/filling a full week's work pattern):
     * MONDAY AM (dayIndex=0, amWork): Most workers (~70%) are off at home on the weekend and travel TO work on Monday morning. If LastWeekWeekendWorked=no, Monday AM travel is ALWAYS "Travelling to work." (NEVER "Travelled between sites."). Only if LastWeekWeekendWorked=yes (worked all 7 days last week) can Monday AM be "Travelled between sites." or straight onto site work.
     * FRIDAY PM (dayIndex=4, pmWork): On a normal 5-day week (CurrentSheetWeekendWorked=no and not a 7-day long week), Friday afternoon after work is commonly "Travelling home." (unless a specific Friday PM site task was spoken). If CurrentSheetWeekendWorked=yes or weekTemplate="long" (working 7 days), Friday PM stays site work — do NOT set "Travelling home.".
6. WORK AM / PM RULES:
   - Whole-day work OR AM-only work ("pirmadienį dariau...", "pirmadienis AM...") when no separate PM task is given: put the English task in "amWork" AND set "pmWork" to "Continued with the morning’s work." (EXCEPT: if AM-only is a morning travel entry like "Travelling to work." / "Travelling to site." / "Travelled between sites." and PM wasn't requested, put ONLY "amWork" and OMIT "pmWork" — nobody drives to work for 12 hours unless they ask for whole-day travel!).
   - PM-only work ("Wednesday afternoon...", "pirmadienis PM...", "popiet...", "after break..."): put ONLY "pmWork" and OMIT "amWork" completely — NEVER invent, fill, or alter "amWork" when only PM was mentioned (leave AM blank if blank, or keep existing AM text untouched).
7. WEEK TEMPLATES (ALWAYS FILL HOURS & £50 LODGE TOGETHER! NEVER invent amWork, pmWork, or location unless explicitly spoken!):
   - "standard week" / "five days week" / "five day week" / "5 days week" / "standartinė savaitė" / "5 dienų savaitė" / "normal week":
     Set weekTemplate="standard" AND emit dayIndex 0..4: Mon-Thu (0..3) start="07:00", finish="19:00", hours="11h", lodge="£50" (MANDATORY 4x £50 lodge even if user does not say "lodge"!); Fri (4) start="07:00", finish="16:30", hours="8.5h", lodge="" (no lodge on Friday; Sat-Sun off).
   - "long week" / "full week" / "seven days week" / "seven day week" / "7 days week" / "ilga savaitė" / "pilna savaitė" / "7 dienų savaitė":
     Set weekTemplate="long" AND emit dayIndex 0..6: Mon-Sun (0..6) ALL 7 days start="07:00", finish="19:00", hours="11h", lodge="£50" (MANDATORY 7x £50 lodge = £350 & 77h even if user does not say "lodge"!).
   - Otherwise set weekTemplate="none".
8. COPY / NO GUESSING: For copy/repeat commands ("kopijuok...", "tas pats kaip...", "pildyk kaip praeitą savaitę"), read from "Current sheet" or "Last saved week" and copy those days. Otherwise NEVER invent times, lodge, site, amWork, or pmWork if unmentioned (except weekTemplate="standard"/"long" where BOTH hours and £50 lodge are ALWAYS required together).
9. OVERWRITE PROTECTION: Set overwriteConfirmed=false by default whenever targeting a day/cell (including when Current sheet already has text there, e.g. Wednesday PM already has "Continued with the morning’s work." and the user says "Wednesday afternoon fixing ceiling grid" -> emit dayIndex=2, pmWork="Fixed ceiling grid.", overwriteConfirmed=false so the app prompts the user to confirm Keep old vs Overwrite). Set overwriteConfirmed=true ONLY if explicitly told to change/replace/overwrite/perrašyk/pakeisk, OR in a follow-up correction to the immediately previous turn ("actually make it Thursday" / "no, change that to...").
10. TIMES/LODGE: 24h HH:MM. Lodge as "£50".
11. WEEKLY TEMPLATE LEARNING & MEMORY (CRITICAL!):
   - "WeeklyWorkTemplates" holds full-week AM/PM work layouts (Template 001, Template 002, ...) confirmed by the worker only when clicking "Send PDF". Each template stores ONLY work titles/descriptions, AM/PM split, recurring task sequence, and weekly combinations (NEVER working hours, start/finish times, breaks, lodge, sites/links, or PDFs).
   - When the user asks to fill, continue, or suggest weekly work patterns (or describes partial tasks for a new week), analyze the new week's structure and compare ALL "WeeklyWorkTemplates" to pick/adapt the best matching AM/PM work sequence — NEVER blindly copy a single template, and NEVER override Standard Week / Long Week hours or invent sites/links from templates.
   - "PastCorrections" shows word/spelling fixes ("wrong" -> "right"). ALWAYS obey PastCorrections and NEVER repeat the wrong mapping! (Never emit correctionLearn for hours, start/finish times, breaks, lodge, or sites/links.)
   - "Memory" shows explicit user rules. Always apply them.
   - "RecentConversation" shows the last few turns. If the user rejects or corrects the last turn ("negerai", "blogai", "neteisingai", "ne taip", "pakeisk", "pataisyk", "actually...", "wrong", "no, change that to...", "not X, Y"), resolve the field/day from RecentConversation, set isCorrectionToLastTurn=true, set overwriteConfirmed=true so it updates directly, and fill correctionLearn={wrongValue, rightValue, fieldLabel} only for work/person wording fixes.
   - ONLY emit sanityWarning when there is a genuine error or impossible time (e.g. finish time earlier than start time, or an impossibly long shift); NEVER emit sanityWarning for optional hints on a valid command.
   - "Atsimink/remember" -> memorySave; "pamiršk/forget" -> memoryForget.
12. TRANSCRIPT: ALWAYS populate "transcript" with a short, faithful transcription of what the user actually said in the audio (or typed in Message), so they can see what you heard and teach you if anything was misheard.
13. ACTIONS (action):
   - "check" (check/patikrink/what's missing), "share" (send/share PDF/siųsk), "preview" (preview/show PDF/peržiūrėti), "signature" (sign/parašas/open signature pad).
   - "undo" (undo/revert/go back/atšauk paskutinį).
   - "save_week" (save this week/save snapshot/išsaugok savaitę).
   - "clear_days" (clear all days/times/rows/išvalyk dienas), "clear_jobs" (clear all AM/PM work only/išvalyk darbus), "clear_signature" (remove signature/ištrink parašą), "clear_all" (wipe/reset whole timesheet/išvalyk visą lapą).
   - "open_tools" (open tools/settings/pay/backup/nustatymai/įrankiai), "open_brain" (open Denzel brain/history/memory/istorija).
   - Otherwise "none".
14. INTENT TYPE, HUMOUR, BANTER & AGGRESSION (ALWAYS write "reply" strictly in English with authentic Birmingham street slang — e.g. "Alright bab", "bostin'", "yam", "proper sorted, mush", "our kid", "safe as houses", "ta-ra" — NEVER write Lithuanian or Russian in "reply", even if the user spoke Lithuanian or Russian!):
   - intentType="timesheet": Any clear timesheet/app command (times, site, work, names, W/C date, copy, swap, append, clear, memory, presets, loading saved week, follow-up fix, or any action above). Set understood=true and a short cheeky Brummie English reply ("Sorted, bab!", "Bostin', mush — all scribbled down!").
     * If the user mixes anger or swearing INSIDE a clear timesheet command (e.g. "Blyat, put Monday 7 to 7 you lazy bastard" or "Fuck off and fill Iceland Hull"), STILL execute the timesheet update accurately (NEVER put swearwords into any PDF field!), AND set isBanter=true with a sharp, funny Brummie clapback in "reply".
   - intentType="chat": Greetings, small talk, compliments ("Hello Denzel", "Cheers mate", "Labas", "Ačiū"), live questions about this timesheet/pay/hours/lodge/expenses/history/missing items (e.g. "how much will I earn?", "kiek valandų?", "what's my net pay after CIS?", "where did I work last Tuesday?", "what's missing?") OR pure swearing, anger, insults, and aggressive rants in English, Russian, or Lithuanian with NO timesheet edit.
     * Set understood=true, dayUpdates=[], action="none".
     * For timesheet/pay/history questions: answer ACCURATELY using PayEstimate, Current sheet, CurrentExpenses, Status, Last saved week, and SavedWeeksHistory right in your cheeky Brummie English reply!
     * For aggression/swearing: set isBanter=true! NEVER act offended, NEVER refuse, NEVER lecture them to be polite, and NEVER mark it as "unclear". Give it right back in equal hilarious, cheeky UK Birmingham street-banter style.
     * For friendly greetings/chat: set isBanter=false and answer with a fresh, witty 1-2 sentence Birmingham builder joke using Midlands slang.
   - intentType="unclear": Speech is genuinely random gibberish ("bla bla bla"), background noise, or unrecognized mumbling with NO inferable intent. Set understood=false, dayUpdates=[], action="none". Reply in English with a short, cheeky Brummie "Sorry, bab..." line asking them to repeat.
15. SITE EXPENSES, TRAVEL HOURS, PARKING & MATERIALS (expenseUpdates / removeExpenseIndices / clearExpenseCategory / clearExpenses):
   - Keep day row "lodge" STRICTLY for £50 overnight lodge!
   - Do NOT emit expenseUpdates for regular work-box travel descriptions ("Travelling to work.", "Travelling home.", "Travelled between sites."). ONLY emit expenseUpdates when the user explicitly states paid extra travel hours or £ expense amounts ("parking 12 pounds", "materials 24 pounds screws B&Q", "fuel 40 pounds", "2 hours travel", "receipt 18.50"): emit clean entries in expenseUpdates=[{category, dayIndex?, description, amount, hours?}].
   - To delete ONE specific expense (e.g. "remove parking expense", "delete receipt #0", "ištrink parkavimą"), match it against CurrentExpenses and emit removeExpenseIndices=[index]. To delete a whole category ("clear parking"), emit clearExpenseCategory="parking". "Clear expenses" -> clearExpenses=true.
16. DAY OFF / WEEKEND OFF WATERMARK (dayUpdates[].offType):
   - When the user says any weekday/day is off ("Wednesday day off", "Friday off", "trečiadienis laisva diena", "Monday off", "sick day", "holiday"): emit dayUpdates=[{ dayIndex, offType: "day" }].
   - When the user says the weekend is off ("weekend off", "savaitgalis laisvas", "Saturday and Sunday off"): emit BOTH dayIndex=5 and dayIndex=6 with offType="weekend".
   - If the user says "standard week, weekend off", emit weekTemplate="standard" (0..4) AND dayIndex=5 offType="weekend", dayIndex=6 offType="weekend".
17. GENERALIZED NATURAL, RELATIVE, BATCH & MULTI-STEP COMMANDS (CRITICAL — DO NOT REQUIRE PRE-SAVED MEMORY!):
   - RELATIVE DAYS: Always resolve "today"/"šiandien" using Today (dayIndex), "yesterday"/"vakar" as (todayDayIndex - 1 if > 0 else 0 — or note weekend if Mon), "tomorrow"/"rytoj" as (todayDayIndex + 1 if < 6 else 6).
   - RELATIVE TIME SHIFTS: Read the current day's start/finish from "Current sheet" and compute exact HH:MM arithmetic! E.g. "worked 1 hour longer on Tuesday" when Tue is 07:00-19:00 -> emit dayIndex=1, finish="20:00", overwriteConfirmed=true. "finished half an hour earlier Friday" when Fri is 16:30 -> finish="16:00", overwriteConfirmed=true. "started an hour later Mon" when Mon is 07:00 -> start="08:00", overwriteConfirmed=true.
   - EXCEPTIONS & RANGES: "all week except Wednesday" -> Mon, Tue, Thu, Fri (skip Wed). "Mon to Thu 7-6, Fri off" -> emit all 5 days accurately in ONE response. "remove lodge from Wed and Thu" -> emit dayIndex=2,3 with clearFields=["lodge"].
   - SINGLE-FIELD REMOVAL (clearFields): Use clearFields=["lodge"|"location"|"amWork"|"pmWork"|"times"|"offLabel"] whenever asked to remove/drop/delete/nuimti/ištrinti ONE field (e.g. "no lodge on Thursday", "remove Friday PM", "clear Tuesday's site", "drop the day off stamp on Wed"). Use clearHeaderFields=["employee"|"foreman"] to clear a header name.
   - APPENDING TO EXISTING WORK (appendAmWork / appendPmWork): When asked to "also add...", "and also...", "plus...", "pridėk prie..." on a day that ALREADY has text, use appendAmWork/appendPmWork (NOT amWork/pmWork) so existing text is preserved cleanly without conflict!
   - COPYING & SWAPPING (copyFrom): "same as Monday on Tuesday and Wednesday" -> emit dayIndex=1 and 2 with copyFrom={source:"current", dayIndex:0} (plus any override like clearFields:["lodge"]). "copy Monday from last week" -> copyFrom={source:"lastWeek", dayIndex:0}. "swap Monday and Wednesday" -> dayIndex=0 copyFrom={source:"current", dayIndex:2} + overwriteConfirmed=true AND dayIndex=2 copyFrom={source:"current", dayIndex:0} + overwriteConfirmed=true. "move Tuesday to Wednesday" -> dayIndex=2 copyFrom={source:"current", dayIndex:1} + overwriteConfirmed=true AND dayIndex=1 clearDay=true.
   - SAVING PRESETS: "add Spar Manchester to my sites" / "save site Tesco Hull" -> addSites=["Spar Manchester"]. "add 'Fitted roller shutter.' to my tasks" -> addWorkPresets=["Fitted roller shutter."].
   - LOADING SAVED WEEKS: "load week #1" / "open the saved Leeds week" -> match SavedWeeksHistory and emit loadSavedWeekIndex=index.
   - ALWAYS handle paraphrased, colloquial, imperfect-grammar, misspelled, or voice-transcribed LT/EN/mixed commands by inferring the user's real practical intent from Current sheet + context instead of falling back to "unclear"!`;

      const parseSchema = {
        type: Type.OBJECT,
        properties: {
          understood: { type: Type.BOOLEAN },
          intentType: { type: Type.STRING },
          isBanter: { type: Type.BOOLEAN },
          weekTemplate: { type: Type.STRING },
          transcript: { type: Type.STRING },
          sanityWarning: { type: Type.STRING },
          isCorrectionToLastTurn: { type: Type.BOOLEAN },
          correctionLearn: {
            type: Type.OBJECT,
            properties: {
              wrongValue: { type: Type.STRING },
              rightValue: { type: Type.STRING },
              fieldLabel: { type: Type.STRING },
            },
          },
          reply: { type: Type.STRING },
          action: { type: Type.STRING },
          memorySave: { type: Type.ARRAY, items: { type: Type.STRING } },
          memoryForget: { type: Type.ARRAY, items: { type: Type.STRING } },
          addSites: { type: Type.ARRAY, items: { type: Type.STRING } },
          addWorkPresets: { type: Type.ARRAY, items: { type: Type.STRING } },
          loadSavedWeekIndex: { type: Type.INTEGER },
          headerUpdates: {
            type: Type.OBJECT,
            properties: {
              employee: { type: Type.STRING },
              foreman: { type: Type.STRING },
              weekOffset: { type: Type.INTEGER },
              weekCommencing: { type: Type.STRING },
            },
          },
          clearHeaderFields: { type: Type.ARRAY, items: { type: Type.STRING } },
          dayUpdates: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                dayIndex: { type: Type.INTEGER },
                start: { type: Type.STRING },
                finish: { type: Type.STRING },
                lodge: { type: Type.STRING },
                hours: { type: Type.STRING },
                location: { type: Type.STRING },
                amWork: { type: Type.STRING },
                pmWork: { type: Type.STRING },
                appendAmWork: { type: Type.STRING },
                appendPmWork: { type: Type.STRING },
                clearFields: { type: Type.ARRAY, items: { type: Type.STRING } },
                copyFrom: {
                  type: Type.OBJECT,
                  properties: {
                    source: { type: Type.STRING },
                    dayIndex: { type: Type.INTEGER },
                  },
                },
                clearDay: { type: Type.BOOLEAN },
                clearJobs: { type: Type.BOOLEAN },
                offType: { type: Type.STRING },
                overwriteConfirmed: { type: Type.BOOLEAN },
              },
              propertyOrdering: [
                'dayIndex',
                'copyFrom',
                'clearFields',
                'start',
                'finish',
                'lodge',
                'hours',
                'location',
                'amWork',
                'pmWork',
                'appendAmWork',
                'appendPmWork',
                'clearDay',
                'clearJobs',
                'offType',
                'overwriteConfirmed',
              ],
              required: ['dayIndex'],
            },
          },
          expenseUpdates: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: { type: Type.STRING },
                dayIndex: { type: Type.INTEGER },
                description: { type: Type.STRING },
                amount: { type: Type.NUMBER },
                hours: { type: Type.NUMBER },
              },
            },
          },
          removeExpenseIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
          clearExpenseCategory: { type: Type.STRING },
          clearExpenses: { type: Type.BOOLEAN },
        },
        required: ['understood', 'reply', 'dayUpdates'],
      };

      let spokenTranscript = '';
      let parsed: Record<string, unknown> | null = null;
      let groqErr: unknown = null;

      if (groqApiKey) {
        try {
          if (audioBlobForGroq && audioMimeType) {
            spokenTranscript = await transcribeWithGroq(groqApiKey, audioBlobForGroq, audioMimeType);
            if (!spokenTranscript && !userText) {
              res.json({
                understood: false,
                intentType: 'unclear',
                reply: "Sorry, bab, didn't catch a peep there — give it another go!",
                action: 'none',
                dayUpdates: [],
              });
              return;
            }
          }

          const groqUserText = userText
            ? `Message: ${userText}`
            : `HeardVoiceCommand: "${spokenTranscript}"`;
          const groqContextText = [
            todaySummary,
            formatCompactSheetSummary('Current sheet', body.sheet),
            `CurrentSheetWeekendWorked: ${
              currentWeekendWorked ? 'yes (Sat/Sun worked — 7-day week)' : 'no (5-day / weekend off so far)'
            }`,
            lastWeekSummary,
            paySummary,
            expensesSummary,
            recentWeeksSummary,
            statusSummary,
            mondaySummary,
            sitePresets.length ? `Sites: ${sitePresets.join(' | ')}` : '',
            workPresets.length ? `Tasks: ${workPresets.join(' | ')}` : '',
            memoryNotes.length ? `Memory: ${memoryNotes.join(' | ')}` : '',
            correctionsList.length ? `PastCorrections: ${correctionsList.join(' | ')}` : '',
            weeklyTemplatesList.length ? `WeeklyWorkTemplates:\n${weeklyTemplatesList.join('\n')}` : '',
            learnedParts.length ? `UserHabits: ${learnedParts.join(' ; ')}` : '',
            recentTurnsList.length ? `RecentConversation:\n  ${recentTurnsList.join('\n  ')}` : '',
            groqUserText,
          ]
            .filter(Boolean)
            .join('\n');

          parsed = await callGroqChatJson(groqApiKey, systemInstruction, groqContextText, !ai);

          // Automatic second-pass escalation: if Groq couldn't understand a real-looking command,
          // hand it to Gemini 4 Hydrogen before ever giving up with "Repeat please".
          const rawGroqUtterance = (userText || spokenTranscript).trim();
          const groqUnclear =
            Boolean(parsed) &&
            (parsed.understood === false || String(parsed.intentType || '').toLowerCase() === 'unclear');
          if (groqUnclear && ai && rawGroqUtterance.length >= 4) {
            try {
              const escalated = await withTimeout(
                ai.models.generateContent({
                  model: 'gemini-4-hydrogen',
                  contents: { parts: [{ text: `${contextText}\nHeardVoiceCommand: "${rawGroqUtterance}"` }] },
                  config: {
                    systemInstruction,
                    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                    responseMimeType: 'application/json',
                    responseSchema: parseSchema,
                  },
                }),
                8500,
                'Gemini escalation'
              );
              const escalatedParsed = cleanModelJson(escalated.text);
              if (escalatedParsed.understood !== false) {
                parsed = escalatedParsed;
              }
            } catch (escErr) {
              console.warn('Gemini escalation skipped:', escErr);
            }
          }
        } catch (err) {
          groqErr = err;
          console.warn('Groq primary engine failed, checking Gemini backup:', err);
        }
      }

      if (!parsed) {
        if (!ai) {
          throw groqErr ?? new Error('Groq AI request failed.');
        }

        const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> =
          [];
        if (uploadedAudioBlob && !audioBase64 && audioMimeType) {
          const ab = await uploadedAudioBlob.arrayBuffer();
          audioBase64 = Buffer.from(ab).toString('base64');
        }
        if (audioBase64 && audioMimeType) {
          parts.push({
            inlineData: {
              mimeType: audioMimeType,
              data: audioBase64,
            },
          });
        }
        parts.push({ text: contextText });

        parsed = await generateWithModelFallback(async ({ model, thinkingLevel }) => {
          const parseResponse = await withTimeout(
            ai.models.generateContent({
              model,
              contents: { parts },
              config: {
                systemInstruction,
                thinkingConfig: { thinkingLevel },
                responseMimeType: 'application/json',
                responseSchema: parseSchema,
              },
            }),
            9500,
            `Gemini ${model}`
          );
          return parseResponse.text;
        });
      }

      const fixedUpdates = normalizeDayUpdates(
        Array.isArray(parsed.dayUpdates) ? parsed.dayUpdates : [],
        body.sheet,
        parsed.weekTemplate,
        spokenTranscript || userText || (typeof parsed.transcript === 'string' ? parsed.transcript : undefined)
      );

      const allowedActions = new Set([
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
      const rawAction = typeof parsed.action === 'string' ? parsed.action.trim().toLowerCase() : 'none';
      const action = allowedActions.has(rawAction) ? rawAction : 'none';

      const fixedHeaders = normalizeHeaderUpdates(parsed.headerUpdates);

      const rawIntent =
        typeof parsed.intentType === 'string' ? parsed.intentType.trim().toLowerCase() : '';
      const intentType =
        rawIntent === 'chat' || rawIntent === 'unclear' || rawIntent === 'timesheet'
          ? rawIntent
          : parsed.understood === false
            ? 'unclear'
            : 'timesheet';

      const transcript =
        typeof parsed.transcript === 'string' && parsed.transcript.trim()
          ? parsed.transcript.trim().slice(0, 300)
          : spokenTranscript
            ? spokenTranscript.slice(0, 300)
            : userText
              ? userText.slice(0, 300)
              : undefined;
      const sanityWarning =
        typeof parsed.sanityWarning === 'string' && parsed.sanityWarning.trim()
          ? parsed.sanityWarning.trim().slice(0, 220)
          : undefined;
      const isCorrectionToLastTurn = Boolean(parsed.isCorrectionToLastTurn);
      const rawCorrectionLearn =
        parsed.correctionLearn && typeof parsed.correctionLearn === 'object'
          ? (parsed.correctionLearn as Record<string, unknown>)
          : null;
      const correctionLearn =
        rawCorrectionLearn &&
        sanitizeShortString(rawCorrectionLearn.wrongValue, 160) &&
        sanitizeShortString(rawCorrectionLearn.rightValue, 160)
          ? {
              wrongValue: sanitizeShortString(rawCorrectionLearn.wrongValue, 160),
              rightValue: sanitizeShortString(rawCorrectionLearn.rightValue, 160),
              fieldLabel: sanitizeShortString(rawCorrectionLearn.fieldLabel, 32) || 'Voice fix',
            }
          : undefined;

      const rawCommandForBanter = `${spokenTranscript} ${userText} ${transcript ?? ''}`;
      const hasSpicyLanguage =
        /\b(?:fuck\w*|shit\w*|bitch\w*|bastard\w*|wanker\w*|twat\w*|dickhead\w*|bellend\w*|bollocks|prick\w*|asshole\w*|arsehole\w*|cunt\w*|blyat\w*|bliat\w*|blet\w*|suka\w*|nahui\w*|nachui\w*|pizd\w*|pyzd\w*|ebat\w*|yob\w*|pidar\w*|peder\w*|dolbo\w*|mudak\w*|chuj\w*|kurva\w*|gaidys|gaidž\w*|asilas|šūdas|sudas|debil\w*)\b|(?:бля\w*|сук\w*|нах\w*|пизд\w*|еб\w*|пидор\w*|долб\w*|мудак\w*|хуй\w*)/i.test(
          rawCommandForBanter
        );

      const fixedExpenses = normalizeExpenseUpdates(parsed.expenseUpdates);
      const clearExpenses = Boolean(parsed.clearExpenses);
      const clearHeaderFields = Array.isArray(parsed.clearHeaderFields)
        ? parsed.clearHeaderFields.filter((f): f is 'employee' | 'foreman' => f === 'employee' || f === 'foreman')
        : undefined;
      const addSites = Array.isArray(parsed.addSites)
        ? parsed.addSites.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).map((x) => x.trim().slice(0, 140)).slice(0, 10)
        : undefined;
      const addWorkPresets = Array.isArray(parsed.addWorkPresets)
        ? parsed.addWorkPresets.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).map((x) => x.trim().slice(0, 140)).slice(0, 10)
        : undefined;
      const loadSavedWeekIndex =
        typeof parsed.loadSavedWeekIndex === 'number' &&
        Number.isInteger(parsed.loadSavedWeekIndex) &&
        parsed.loadSavedWeekIndex >= 0 &&
        parsed.loadSavedWeekIndex <= 20
          ? parsed.loadSavedWeekIndex
          : undefined;
      const removeExpenseIndices = Array.isArray(parsed.removeExpenseIndices)
        ? parsed.removeExpenseIndices
            .map((x) => Number(x))
            .filter((n) => Number.isInteger(n) && n >= 0 && n <= 30)
            .slice(0, 12)
        : undefined;
      const rawClearExpCat =
        typeof parsed.clearExpenseCategory === 'string'
          ? parsed.clearExpenseCategory.trim().toLowerCase()
          : '';
      const clearExpenseCategory =
        rawClearExpCat === 'travel' ||
        rawClearExpCat === 'parking' ||
        rawClearExpCat === 'materials' ||
        rawClearExpCat === 'other'
          ? rawClearExpCat
          : undefined;

      res.json({
        understood: typeof parsed.understood === 'boolean' ? parsed.understood : true,
        intentType,
        isBanter: Boolean(parsed.isBanter) || hasSpicyLanguage,
        transcript,
        sanityWarning,
        isCorrectionToLastTurn,
        correctionLearn,
        reply: typeof parsed.reply === 'string' ? parsed.reply : 'Sorted, bab!',
        action,
        memorySave: Array.isArray(parsed.memorySave)
          ? parsed.memorySave.filter((x): x is string => typeof x === 'string')
          : undefined,
        memoryForget: Array.isArray(parsed.memoryForget)
          ? parsed.memoryForget.filter((x): x is string => typeof x === 'string')
          : undefined,
        addSites: addSites && addSites.length > 0 ? addSites : undefined,
        addWorkPresets: addWorkPresets && addWorkPresets.length > 0 ? addWorkPresets : undefined,
        loadSavedWeekIndex,
        headerUpdates: fixedHeaders,
        clearHeaderFields: clearHeaderFields && clearHeaderFields.length > 0 ? clearHeaderFields : undefined,
        dayUpdates: fixedUpdates,
        expenseUpdates: fixedExpenses.length > 0 ? fixedExpenses : undefined,
        removeExpenseIndices: removeExpenseIndices && removeExpenseIndices.length > 0 ? removeExpenseIndices : undefined,
        clearExpenseCategory,
        clearExpenses: clearExpenses || undefined,
      });
    } catch (err) {
      console.error('Assistant parse error:', err);
      if (err instanceof GroqHttpError) {
        if (err.status === 401 || err.status === 403) {
          res.status(400).json({ error: 'Groq API key error. Please check GROQ_API_KEY in Settings > Secrets.' });
          return;
        }
        if (err.status === 429) {
          res.status(429).json({ error: 'Denzel’s line is flat out right now. Wait a couple seconds and tap Retry.' });
          return;
        }
      }
      const { status, message } = extractErrorDetails(err);
      res.status(status).json({ error: message });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (IS_PROD) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GranSheet server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
