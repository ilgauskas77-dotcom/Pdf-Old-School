import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Eraser,
  History,
  MapPin,
  PenTool,
  Sparkles,
} from 'lucide-react';
import {
  PAPER_DAYS,
  PAPER_SHORT_DAYS,
  blankPaperRow,
  calculatePaperDayHours,
  clonePaperSheet,
  computePaperAppTotals,
  formatHoursDisplay,
  formatLodgeDisplay,
  formatLodgeOnBlur,
  formatTimeOnBlur,
  sanitizeLodgeTyping,
  sanitizeTimeTyping,
} from './storage';
import type { PaperDayRow, PaperSheetData } from './types';

interface PaperCardViewProps {
  sheet: PaperSheetData;
  onUpdateSheetTyping: (next: PaperSheetData) => void;
  onCommitSheet: (next: PaperSheetData) => void;
  onFieldFocus: (headerField?: 'employee' | 'foreman') => void;
  onDayFieldFocus: (dayIndex: number, field: keyof PaperDayRow) => void;
  onFieldBlur: () => void;
  onOpenWeekPicker: () => void;
  onOpenSignature: () => void;
  onOpenSitesForDay: (dayIndex: number) => void;
  onOpenWorksForDay: (dayIndex: number, slot: 'amWork' | 'pmWork') => void;
  hasLastWeek?: boolean;
  onCopyLastWeek?: () => void;
}

const SELECTED_DAY_STORAGE_KEY = 'spv-paper-card-selected-day-v1';
const START_CHIPS = ['07:00', '07:30', '08:00'] as const;
const FINISH_CHIPS = ['16:30', '18:00', '19:00'] as const;

const PaperCardViewInner: React.FC<PaperCardViewProps> = ({
  sheet,
  onUpdateSheetTyping,
  onCommitSheet,
  onFieldFocus,
  onDayFieldFocus,
  onFieldBlur,
  onOpenWeekPicker,
  onOpenSignature,
  onOpenSitesForDay,
  onOpenWorksForDay,
  hasLastWeek = false,
  onCopyLastWeek,
}) => {
  const [selectedDay, setSelectedDay] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = Number(sessionStorage.getItem(SELECTED_DAY_STORAGE_KEY));
        if (Number.isInteger(saved) && saved >= 0 && saved <= 6) {
          return saved;
        }
      } catch {
        // ignore storage errors
      }
    }
    const firstIncomplete = sheet.days.findIndex((d, idx) => {
      if (idx >= 5) return false;
      return !d.start.trim() || !d.finish.trim() || !d.location.trim() || !d.amWork.trim();
    });
    return firstIncomplete >= 0 ? firstIncomplete : 0;
  });
  const [copyToast, setCopyToast] = useState('');
  const [multiCopyOpen, setMultiCopyOpen] = useState(false);
  const [copyTargets, setCopyTargets] = useState<number[]>([]);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.setItem(SELECTED_DAY_STORAGE_KEY, String(selectedDay));
    } catch {
      // ignore storage errors
    }
  }, [selectedDay]);

  const totals = computePaperAppTotals(sheet);
  const row = sheet.days[selectedDay] ?? blankPaperRow();
  const dayName = PAPER_DAYS[selectedDay] ?? 'Monday';

  const showQuickCopyNote = (msg: string) => {
    setCopyToast(msg);
    window.setTimeout(() => {
      setCopyToast((cur) => (cur === msg ? '' : cur));
    }, 1800);
  };

  const setDayTime = (field: 'start' | 'finish', value: string, immediateCommit = false) => {
    const days = sheet.days.map((r, i) => {
      if (i !== selectedDay) return r;
      const nextStart = field === 'start' ? value : r.start;
      const nextFinish = field === 'finish' ? value : r.finish;
      const nextHours = calculatePaperDayHours(nextStart, nextFinish);
      const nextRow: PaperDayRow = { ...r, [field]: value, hours: nextHours };
      if (value.trim()) delete nextRow.offLabel;
      return nextRow;
    });
    const next = { ...sheet, totalHours: '', days };
    if (immediateCommit) {
      onCommitSheet(next);
    } else {
      onUpdateSheetTyping(next);
    }
  };

  const setDayLodge = (value: string, immediateCommit = false) => {
    const days = sheet.days.map((r, i) => {
      if (i !== selectedDay) return r;
      const nextRow: PaperDayRow = { ...r, lodge: value };
      if (value.trim()) delete nextRow.offLabel;
      return nextRow;
    });
    const next = { ...sheet, totalLodge: '', days };
    if (immediateCommit) {
      onCommitSheet(next);
    } else {
      onUpdateSheetTyping(next);
    }
  };

  const setDayTextField = (
    field: 'location' | 'amWork' | 'pmWork',
    value: string,
    immediateCommit = false
  ) => {
    const days = sheet.days.map((r, i) => {
      if (i !== selectedDay) return r;
      const nextRow: PaperDayRow = { ...r, [field]: value };
      if (value.trim()) delete nextRow.offLabel;
      return nextRow;
    });
    const next = { ...sheet, days };
    if (immediateCommit) {
      onCommitSheet(next);
    } else {
      onUpdateSheetTyping(next);
    }
  };

  const handleCopyDayToNext = () => {
    if (selectedDay >= 6) return;
    const next = clonePaperSheet(sheet);
    next.days[selectedDay + 1] = { ...row };
    next.totalHours = '';
    next.totalLodge = '';
    onCommitSheet(next);
    setSelectedDay(selectedDay + 1);
    showQuickCopyNote(`Copied to ${PAPER_SHORT_DAYS[selectedDay + 1]}`);
  };

  const handleCopySiteMonToFri = () => {
    if (!row.location.trim()) return;
    const next = clonePaperSheet(sheet);
    for (let i = 0; i < 5; i++) {
      next.days[i] = { ...next.days[i], location: row.location };
    }
    onCommitSheet(next);
    showQuickCopyNote('Site copied to Mon–Fri');
  };

  const handleCopyDayToIndices = (indices: number[], customLabel?: string) => {
    const valid = indices.filter((i) => i >= 0 && i <= 6 && i !== selectedDay);
    if (valid.length === 0) return;
    const next = clonePaperSheet(sheet);
    for (const idx of valid) {
      next.days[idx] = { ...row };
    }
    next.totalHours = '';
    next.totalLodge = '';
    onCommitSheet(next);
    setMultiCopyOpen(false);
    setCopyTargets([]);
    showQuickCopyNote(
      customLabel ||
        (valid.length === 1
          ? `Copied to ${PAPER_SHORT_DAYS[valid[0]]}`
          : `Copied to ${valid.length} days`)
    );
  };

  const toggleMultiCopyOpen = () => {
    setMultiCopyOpen((open) => {
      if (!open) {
        const defaults = [0, 1, 2, 3, 4].filter((i) => i > selectedDay);
        setCopyTargets(defaults);
      }
      return !open;
    });
  };

  const toggleCopyTargetDay = (idx: number) => {
    if (idx === selectedDay) return;
    setCopyTargets((cur) =>
      cur.includes(idx) ? cur.filter((d) => d !== idx) : [...cur, idx].sort((a, b) => a - b)
    );
  };

  const handleClearDay = () => {
    const next = clonePaperSheet(sheet);
    next.days[selectedDay] = blankPaperRow();
    next.totalHours = '';
    next.totalLodge = '';
    onCommitSheet(next);
  };

  const handleToggleDayOff = () => {
    const next = clonePaperSheet(sheet);
    if (selectedDay >= 5) {
      const bothWeekendOff = Boolean(next.days[5]?.offLabel && next.days[6]?.offLabel);
      if (bothWeekendOff) {
        next.days[5] = blankPaperRow();
        next.days[6] = blankPaperRow();
      } else {
        next.days[5] = { ...blankPaperRow(), offLabel: 'WEEKEND OFF' };
        next.days[6] = { ...blankPaperRow(), offLabel: 'WEEKEND OFF' };
      }
      showQuickCopyNote(bothWeekendOff ? 'Cleared weekend off' : 'Weekend marked OFF');
    } else {
      const isOff = Boolean(next.days[selectedDay]?.offLabel);
      next.days[selectedDay] = isOff ? blankPaperRow() : { ...blankPaperRow(), offLabel: 'DAY OFF' };
      showQuickCopyNote(isOff ? `Cleared ${PAPER_SHORT_DAYS[selectedDay]}` : `${PAPER_SHORT_DAYS[selectedDay]} marked DAY OFF`);
    }
    next.totalHours = '';
    next.totalLodge = '';
    onCommitSheet(next);
  };

  const dayStatus = (d: PaperDayRow, idx: number) => {
    if (d.offLabel) return 'complete';
    const hasAny = Boolean(
      d.start.trim() ||
        d.finish.trim() ||
        d.lodge.trim() ||
        d.hours.trim() ||
        d.location.trim() ||
        d.amWork.trim() ||
        d.pmWork.trim()
    );
    if (!hasAny) return idx < 5 ? 'empty-weekday' : 'empty-weekend';
    const complete = Boolean(
      d.start.trim() &&
        d.finish.trim() &&
        d.hours.trim() &&
        d.location.trim() &&
        d.amWork.trim() &&
        d.pmWork.trim()
    );
    return complete ? 'complete' : 'partial';
  };

  const isEmptyWeek = sheet.days.every(
    (d) =>
      !d.offLabel &&
      !d.start.trim() &&
      !d.finish.trim() &&
      !d.lodge.trim() &&
      !d.hours.trim() &&
      !d.location.trim() &&
      !d.amWork.trim() &&
      !d.pmWork.trim()
  );

  const handleApplyStandardStarter = () => {
    const next = clonePaperSheet(sheet);
    for (let i = 0; i < 5; i++) {
      const start = '07:00';
      const finish = i < 4 ? '19:00' : '16:30';
      const lodge = i < 4 ? '£50' : '';
      next.days[i] = {
        ...next.days[i],
        start,
        finish,
        lodge,
        hours: calculatePaperDayHours(start, finish),
      };
    }
    next.totalHours = '';
    next.totalLodge = '';
    onCommitSheet(next);
    showQuickCopyNote('Standard Mon–Fri filled');
  };

  const handleJumpNextDay = () => {
    for (let offset = 1; offset <= 7; offset++) {
      const candidate = (selectedDay + offset) % 7;
      if (candidate < 5 && dayStatus(sheet.days[candidate], candidate) !== 'complete') {
        setSelectedDay(candidate);
        return;
      }
    }
    setSelectedDay((selectedDay + 1) % 7);
  };

  const handleCardTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    const t = e.touches[0];
    if (!t) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleCardTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const origin = swipeStartRef.current;
    swipeStartRef.current = null;
    const t = e.changedTouches[0];
    if (!origin || !t) return;
    const dx = t.clientX - origin.x;
    const dy = t.clientY - origin.y;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0 && selectedDay < 6) setSelectedDay(selectedDay + 1);
      else if (dx > 0 && selectedDay > 0) setSelectedDay(selectedDay - 1);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-2.5 sm:px-4 pt-2.5 pb-24 mb-[calc(58px+env(safe-area-inset-bottom,0px))]">
      <div className="max-w-xl mx-auto space-y-2.5">
        {/* Compact Sheet Basics Card */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs p-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                Employee
              </label>
              <input
                type="text"
                maxLength={80}
                value={sheet.employee}
                onFocus={() => onFieldFocus('employee')}
                onBlur={onFieldBlur}
                onChange={(e) => onUpdateSheetTyping({ ...sheet, employee: e.target.value })}
                placeholder="Full name"
                className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-base sm:text-xs font-semibold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                Foreman
              </label>
              <input
                type="text"
                maxLength={80}
                value={sheet.foreman}
                onFocus={() => onFieldFocus('foreman')}
                onBlur={onFieldBlur}
                onChange={(e) => onUpdateSheetTyping({ ...sheet, foreman: e.target.value })}
                placeholder="Foreman name"
                className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-base sm:text-xs font-semibold text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenWeekPicker}
              className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 flex items-center gap-1.5 text-left cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Calendar className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
              <span className="text-xs font-semibold truncate text-slate-800 dark:text-slate-100">
                {sheet.weekCommencing.trim() || 'Pick Monday'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenSignature}
              className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 flex items-center justify-between gap-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                <PenTool className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
                <span>{sheet.signature ? 'Signed' : 'Foreman Sign'}</span>
              </span>
              {sheet.signature && (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
            </button>
          </div>

          <div className="flex items-center justify-between pt-0.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <span>
              Total:{' '}
              <span className="text-slate-900 dark:text-white tabular-nums">
                {formatHoursDisplay(sheet.totalHours.trim() || totals.autoHours || '0h')}
              </span>
              {' · '}
              <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                {formatLodgeDisplay(sheet.totalLodge.trim() || totals.autoLodge || '£0')}
              </span>
            </span>
            <span className="text-slate-400">{totals.workedDays}/7 days</span>
          </div>
        </section>

        {/* Empty-week 1-tap starter strip */}
        {isEmptyWeek && (
          <div className={`grid gap-2 ${hasLastWeek && onCopyLastWeek ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <button
              type="button"
              onClick={handleApplyStandardStarter}
              className="min-h-[42px] px-3 rounded-xl bg-[#162d4b] hover:bg-[#1e3d66] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>Standard Mon–Fri</span>
            </button>
            {hasLastWeek && onCopyLastWeek && (
              <button
                type="button"
                onClick={onCopyLastWeek}
                className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
              >
                <History className="w-3.5 h-3.5 shrink-0 text-[#162d4b] dark:text-amber-400" />
                <span>Copy last week</span>
              </button>
            )}
          </div>
        )}

        {/* Mon-Sun Quick Day Selector */}
        <div className="grid grid-cols-7 gap-1">
          {PAPER_SHORT_DAYS.map((short, idx) => {
            const d = sheet.days[idx];
            const st = dayStatus(d, idx);
            const active = selectedDay === idx;
            return (
              <button
                key={short}
                type="button"
                onClick={() => setSelectedDay(idx)}
                className={`min-h-[48px] px-1 rounded-xl border flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all ${
                  active
                    ? 'border-[#162d4b] bg-[#162d4b] text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span className="text-[11px] font-extrabold leading-none">{short}</span>
                <span
                  className={`text-[9px] font-bold tabular-nums leading-none ${
                    active ? 'opacity-90' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {d.offLabel ? 'OFF' : d.hours.trim() || '—'}
                </span>
                <span
                  className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                    st === 'complete'
                      ? active
                        ? 'bg-emerald-300 dark:bg-emerald-800'
                        : 'bg-emerald-500'
                      : st === 'partial'
                        ? 'bg-amber-400'
                        : active
                          ? 'bg-white/30 dark:bg-slate-950/30'
                          : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* Active Day Card (supports horizontal swipe left/right between days) */}
        <section
          onTouchStart={handleCardTouchStart}
          onTouchEnd={handleCardTouchEnd}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-3.5 space-y-3"
        >
          <div className="space-y-2">
            {/* Row 1: Day title + hours + quick feedback */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {dayName}
                </h2>
                {row.hours.trim() && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold tabular-nums">
                    {row.hours}
                  </span>
                )}
              </div>
              {copyToast ? (
                <span className="text-[11px] font-bold text-sky-700 dark:text-sky-400 truncate">
                  {copyToast}
                </span>
              ) : (
                <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                  Swipe day ←→
                </span>
              )}
            </div>

            {/* Row 2: Un-cramped 4-column thumb actions */}
            <div className="grid grid-cols-4 gap-1.5">
              {selectedDay < 6 ? (
                <button
                  type="button"
                  onClick={handleCopyDayToNext}
                  className="min-h-[38px] px-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3 h-3 shrink-0" />
                  <span>→ {PAPER_SHORT_DAYS[selectedDay + 1]}</span>
                </button>
              ) : (
                <span className="min-h-[38px] rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-[10px] font-semibold text-slate-400 inline-flex items-center justify-center">
                  Last day
                </span>
              )}
              <button
                type="button"
                onClick={toggleMultiCopyOpen}
                className={`min-h-[38px] px-1.5 rounded-xl border text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                  multiCopyOpen
                    ? 'border-[#162d4b] bg-[#162d4b] text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Copy className="w-3 h-3 shrink-0" />
                <span>Copy to</span>
              </button>
              <button
                type="button"
                onClick={handleToggleDayOff}
                className={`min-h-[38px] px-1.5 rounded-xl border text-[11px] font-bold inline-flex items-center justify-center cursor-pointer whitespace-nowrap ${
                  row.offLabel
                    ? 'border-[#162d4b] bg-[#162d4b] text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <span>{selectedDay >= 5 ? 'Wknd off' : 'Day off'}</span>
              </button>
              <button
                type="button"
                onClick={handleClearDay}
                aria-label={`Clear ${dayName}`}
                className="min-h-[38px] px-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Eraser className="w-3 h-3 shrink-0" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {row.offLabel && (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 py-2.5 px-3 flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-[0.2em] text-slate-500 dark:text-slate-300">
                {row.offLabel}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Watermark added to PDF
              </span>
            </div>
          )}

          {multiCopyOpen && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-900/70 bg-sky-50/60 dark:bg-sky-950/25 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
                  Copy {PAPER_SHORT_DAYS[selectedDay]} to:
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleCopyDayToIndices([1, 2, 3], 'Copied to Tue–Thu')}
                    className="min-h-[26px] px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Tue–Thu
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyDayToIndices([0, 1, 2, 3, 4], 'Copied to Mon–Fri')}
                    className="min-h-[26px] px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Mon–Fri
                  </button>
                  {selectedDay < 4 && (
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyDayToIndices(
                          [0, 1, 2, 3, 4].filter((i) => i > selectedDay),
                          `Copied ${PAPER_SHORT_DAYS[selectedDay + 1]}–Fri`
                        )
                      }
                      className="min-h-[26px] px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Rest of week
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1">
                {PAPER_SHORT_DAYS.map((short, idx) => {
                  const isSource = idx === selectedDay;
                  const picked = copyTargets.includes(idx);
                  return (
                    <button
                      key={`mc-${short}`}
                      type="button"
                      disabled={isSource}
                      onClick={() => toggleCopyTargetDay(idx)}
                      className={`min-h-[30px] rounded-lg text-[10px] font-extrabold cursor-pointer transition-colors ${
                        isSource
                          ? 'bg-slate-200/70 dark:bg-slate-800/40 text-slate-400 cursor-not-allowed'
                          : picked
                            ? 'bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950'
                            : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {short}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setMultiCopyOpen(false)}
                  className="min-h-[30px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={copyTargets.length === 0}
                  onClick={() => handleCopyDayToIndices(copyTargets)}
                  className="min-h-[30px] px-3 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] disabled:opacity-40 text-white text-[11px] font-extrabold cursor-pointer"
                >
                  Copy ({copyTargets.length})
                </button>
              </div>
            </div>
          )}

          {/* Times + Quick Chips */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  Start
                </label>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={5}
                value={row.start}
                onFocus={() => onDayFieldFocus(selectedDay, 'start')}
                onBlur={() => {
                  onFieldBlur();
                  const formatted = formatTimeOnBlur(row.start);
                  if (formatted !== row.start) setDayTime('start', formatted, true);
                }}
                onChange={(e) => setDayTime('start', sanitizeTimeTyping(e.target.value))}
                placeholder="07:00"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm font-extrabold tabular-nums text-center text-slate-900 dark:text-white"
              />
              <div className="grid grid-cols-3 gap-1">
                {START_CHIPS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDayTime('start', t, true)}
                    className={`min-h-[36px] rounded-lg text-[11px] font-bold tabular-nums cursor-pointer ${
                      row.start === t
                        ? 'bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  Finish
                </label>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={5}
                value={row.finish}
                onFocus={() => onDayFieldFocus(selectedDay, 'finish')}
                onBlur={() => {
                  onFieldBlur();
                  const formatted = formatTimeOnBlur(row.finish);
                  if (formatted !== row.finish) setDayTime('finish', formatted, true);
                }}
                onChange={(e) => setDayTime('finish', sanitizeTimeTyping(e.target.value))}
                placeholder="19:00"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm font-extrabold tabular-nums text-center text-slate-900 dark:text-white"
              />
              <div className="grid grid-cols-3 gap-1">
                {FINISH_CHIPS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDayTime('finish', t, true)}
                    className={`min-h-[36px] rounded-lg text-[11px] font-bold tabular-nums cursor-pointer ${
                      row.finish === t
                        ? 'bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Lodge */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
              Lodge
            </span>
            <button
              type="button"
              onClick={() => setDayLodge(row.lodge === '£50' ? '' : '£50', true)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-extrabold cursor-pointer ${
                row.lodge === '£50'
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              £50
            </button>
            <button
              type="button"
              onClick={() => setDayLodge('', true)}
              className={`min-h-[36px] px-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                !row.lodge.trim()
                  ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                  : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              None
            </button>
            <input
              type="text"
              inputMode="decimal"
              maxLength={10}
              value={row.lodge}
              onFocus={() => onDayFieldFocus(selectedDay, 'lodge')}
              onBlur={() => {
                onFieldBlur();
                const formatted = formatLodgeOnBlur(row.lodge);
                if (formatted !== row.lodge) setDayLodge(formatted, true);
              }}
              onChange={(e) => setDayLodge(sanitizeLodgeTyping(e.target.value))}
              placeholder="Custom £"
              className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-xs font-bold tabular-nums text-center"
            />
          </div>

          {/* Site & Job No */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400" />
                Job No & Site
              </label>
              <div className="flex items-center gap-1.5">
                {row.location.trim() && (
                  <button
                    type="button"
                    onClick={handleCopySiteMonToFri}
                    className="min-h-[36px] px-2.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-[11px] font-bold cursor-pointer"
                  >
                    Copy Mon–Fri
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenSitesForDay(selectedDay)}
                  className="min-h-[36px] px-3 rounded-lg bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950 text-[11px] font-extrabold cursor-pointer"
                >
                  Pick Site
                </button>
              </div>
            </div>
            <textarea
              rows={2}
              maxLength={180}
              value={row.location}
              onFocus={() => onDayFieldFocus(selectedDay, 'location')}
              onBlur={onFieldBlur}
              onChange={(e) => setDayTextField('location', e.target.value)}
              placeholder={'e.g. Iceland Hull\nJob No: 5620'}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-base sm:text-sm font-semibold text-slate-900 dark:text-white resize-none"
            />
          </div>

          {/* AM Work */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                <Briefcase className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400" />
                Morning (AM)
              </label>
              <button
                type="button"
                onClick={() => onOpenWorksForDay(selectedDay, 'amWork')}
                className="min-h-[36px] px-3 rounded-lg bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950 text-[11px] font-extrabold cursor-pointer"
              >
                Pick Work
              </button>
            </div>
            <textarea
              rows={2}
              maxLength={350}
              value={row.amWork}
              onFocus={() => onDayFieldFocus(selectedDay, 'amWork')}
              onBlur={onFieldBlur}
              onChange={(e) => setDayTextField('amWork', e.target.value)}
              placeholder="Morning work (07:00–13:00)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-base sm:text-sm font-medium text-slate-900 dark:text-white resize-none"
            />
          </div>

          {/* PM Work */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                <Briefcase className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400" />
                Afternoon (PM)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const phrase = 'Continued with the morning’s work.';
                    setDayTextField(
                      'pmWork',
                      row.pmWork.trim() === phrase ? '' : phrase,
                      true
                    );
                  }}
                  className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    row.pmWork.trim() === 'Continued with the morning’s work.'
                      ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Sparkles className="w-3 h-3 text-amber-500" />
                  <span>Same as AM</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWorksForDay(selectedDay, 'pmWork')}
                  className="min-h-[36px] px-3 rounded-lg bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950 text-[11px] font-extrabold cursor-pointer"
                >
                  Pick Work
                </button>
              </div>
            </div>
            <textarea
              rows={2}
              maxLength={350}
              value={row.pmWork}
              onFocus={() => onDayFieldFocus(selectedDay, 'pmWork')}
              onBlur={onFieldBlur}
              onChange={(e) => setDayTextField('pmWork', e.target.value)}
              placeholder="Afternoon work (13:00–19:00)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-base sm:text-sm font-medium text-slate-900 dark:text-white resize-none"
            />
          </div>

          {/* Smart jump to next incomplete day */}
          <button
            type="button"
            onClick={handleJumpNextDay}
            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-extrabold text-[#162d4b] dark:text-amber-400 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>Next day</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </section>
      </div>
    </div>
  );
};

export const PaperCardView = React.memo(PaperCardViewInner);
