import { blankPaperRow, calculatePaperDayHours, clonePaperSheet } from './storage';
import type { PaperSheetData } from './types';

export type LocalDenzelMatch =
  | {
      kind: 'action';
      action:
        | 'check'
        | 'preview'
        | 'share'
        | 'signature'
        | 'undo'
        | 'save_week'
        | 'open_tools'
        | 'open_brain';
      reply: string;
    }
  | { kind: 'sheet'; nextSheet: PaperSheetData; changes: string[]; reply: string };

/**
 * Resolves unambiguous, zero-latency typed commands locally (0 ms, works offline)
 * before hitting the AI server.
 */
export function matchLocalDenzelCommand(
  rawText: string,
  currentSheet: PaperSheetData
): LocalDenzelMatch | null {
  const cleaned = rawText
    .trim()
    .toLowerCase()
    .replace(/[.!?,;:]+$/g, '')
    .replace(/\s+/g, ' ');

  if (!cleaned || cleaned.length > 48) return null;

  // Quick UI actions
  if (/^(?:check|patikrink|check sheet|check missing|kas truksta|kas trūksta)$/.test(cleaned)) {
    return { kind: 'action', action: 'check', reply: "Checking yer sheet now, bab!" };
  }
  if (/^(?:preview|preview pdf|peržiūrėti|perziureti|peržiūrėti pdf|perziureti pdf|show pdf)$/.test(cleaned)) {
    return { kind: 'action', action: 'preview', reply: "Opening the PDF preview, mush!" };
  }
  if (/^(?:share|send|send pdf|share pdf|siųsk|siusk|siųsk pdf|siusk pdf)$/.test(cleaned)) {
    return { kind: 'action', action: 'share', reply: "Sorted — opening Share PDF!" };
  }
  if (/^(?:sign|signature|signature please|parašas|parasas|pasirašyti|pasirasyti)$/.test(cleaned)) {
    return { kind: 'action', action: 'signature', reply: "Here's the signature pad, bab!" };
  }
  if (/^(?:undo|atšauk|atsauk|go back|atgal)$/.test(cleaned)) {
    return { kind: 'action', action: 'undo', reply: "Wound that one back, our kid!" };
  }
  if (/^(?:save week|save this week|save snapshot|išsaugok savaitę|issaugok savaite|išsaugok|issaugok)$/.test(cleaned)) {
    return { kind: 'action', action: 'save_week', reply: "Saved this week to yer history, bab!" };
  }
  if (/^(?:open tools|tools|settings|pay|nustatymai|įrankiai|irankiai)$/.test(cleaned)) {
    return { kind: 'action', action: 'open_tools', reply: "Popping Tools open for ya, mush!" };
  }
  if (/^(?:open brain|denzel brain|history|command history|istorija|smegenys)$/.test(cleaned)) {
    return { kind: 'action', action: 'open_brain', reply: "Opening me brain & command log, bab!" };
  }

  // Instant standard 5-day week (Mon-Thu 07:00-19:00 £50, Fri 07:00-16:30 no lodge)
  if (
    /^(?:standard week|normal week|5 days? week|five days? week|standartinė savaitė|standartine savaite|5 dienų savaitė|5 dienu savaite)$/.test(
      cleaned
    )
  ) {
    const next = clonePaperSheet(currentSheet);
    for (let i = 0; i < 5; i++) {
      const start = '07:00';
      const finish = i < 4 ? '19:00' : '16:30';
      const lodge = i < 4 ? '£50' : '';
      const row = { ...next.days[i] };
      delete row.offLabel;
      next.days[i] = {
        ...row,
        start,
        finish,
        lodge,
        hours: calculatePaperDayHours(start, finish),
      };
    }
    next.totalHours = '';
    next.totalLodge = '';
    return {
      kind: 'sheet',
      nextSheet: next,
      changes: ['Mon–Thu: 07:00–19:00 · £50 (11h)', 'Fri: 07:00–16:30 (8.5h)'],
      reply: "Bostin' — standard Mon–Fri week & lodge sorted instantly!",
    };
  }

  // Instant long 7-day week (Mon-Sun 07:00-19:00 £50)
  if (
    /^(?:long week|full week|7 days? week|seven days? week|ilga savaitė|ilga savaite|pilna savaitė|pilna savaite|7 dienų savaitė|7 dienu savaite)$/.test(
      cleaned
    )
  ) {
    const next = clonePaperSheet(currentSheet);
    for (let i = 0; i < 7; i++) {
      const row = { ...next.days[i] };
      delete row.offLabel;
      next.days[i] = {
        ...row,
        start: '07:00',
        finish: '19:00',
        lodge: '£50',
        hours: calculatePaperDayHours('07:00', '19:00'),
      };
    }
    next.totalHours = '';
    next.totalLodge = '';
    return {
      kind: 'sheet',
      nextSheet: next,
      changes: ['Mon–Sun: 07:00–19:00 · £50 (77h / £350)'],
      reply: "Proper grafter! Full 7-day week & £350 lodge slotted straight in!",
    };
  }

  // Instant Weekend Off watermark
  if (/^(?:weekend off|sat sun off|savaitgalis laisvas|laisvas savaitgalis)$/.test(cleaned)) {
    const next = clonePaperSheet(currentSheet);
    next.days[5] = { ...blankPaperRow(), offLabel: 'WEEKEND OFF' };
    next.days[6] = { ...blankPaperRow(), offLabel: 'WEEKEND OFF' };
    next.totalHours = '';
    next.totalLodge = '';
    return {
      kind: 'sheet',
      nextSheet: next,
      changes: ['Sat–Sun: WEEKEND OFF'],
      reply: "Sorted, bab — weekend stamped OFF!",
    };
  }

  return null;
}
