import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  Briefcase,
  Calculator,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Download,
  Info,
  MapPin,
  Moon,
  Plus,
  Receipt,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  downloadAppBackupFile,
  downloadMonthlyPayCsv,
  restoreAppBackupFromJson,
} from './backupUtils';
import { PaperDenzelBrainContent } from './PaperDenzelBrainContent';
import {
  PaperWorkSitesContent,
  type WorkSlot,
} from './PaperWorkSitesContent';
import {
  PAPER_SHORT_DAYS,
  computePaperAppTotals,
  findNextMissingPaperWorkSlot,
  formatHoursDisplay,
  formatLodgeDisplay,
  formatPaperDuration,
  loadPaperCisRate,
  loadPaperHourlyRate,
  loadPaperWeeksHistory,
  parseHoursToMinutes,
  parseNumericCell,
  parseWeekCommencingMonthKey,
  savePaperCisRate,
  savePaperHourlyRate,
} from './storage';
import type {
  PaperDayRow,
  PaperExpenseCategory,
  PaperExpenseItem,
  PaperSheetData,
  PenInkColor,
} from './types';

export type ToolTab = 'pay' | 'works' | 'sites' | 'brain';

interface PaperToolsSheetProps {
  open: boolean;
  sheet: PaperSheetData;
  initialTab?: ToolTab;
  openSeq?: number;
  initialFocus?: { dayIndex: number; field: keyof PaperDayRow } | null;
  onClose: () => void;
  onUpdateSheet: (next: PaperSheetData) => void;
  isDarkTheme?: boolean;
  onToggleTheme?: () => void;
  onOpenAbout?: () => void;
}

interface ParsedSavedWeekStats {
  id: string;
  weekCommencing: string;
  employee: string;
  foreman: string;
  monthKey: string;
  monthLabel: string;
  sortDateMs: number;
  minutes: number;
  lodge: number;
  expenses: number;
  travelHours: number;
  hoursLabel: string;
  lodgeLabel: string;
}

export const PaperToolsSheet: React.FC<PaperToolsSheetProps> = ({
  open,
  sheet,
  initialTab = 'pay',
  openSeq = 0,
  initialFocus = null,
  onClose,
  onUpdateSheet,
  isDarkTheme = false,
  onToggleTheme,
  onOpenAbout,
}) => {
  const [tab, setTab] = useState<ToolTab>(initialTab);
  const [selectedDay, setSelectedDay] = useState<number>(0);
  const [workSlot, setWorkSlot] = useState<WorkSlot>('amWork');
  const [hourlyRate, setHourlyRate] = useState<number>(() => loadPaperHourlyRate());
  const [cisRate, setCisRate] = useState<number>(() => loadPaperCisRate());
  const [backupNotice, setBackupNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const backupInputRef = React.useRef<HTMLInputElement | null>(null);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('latest');
  const [extraCategory, setExtraCategory] = useState<PaperExpenseCategory>('parking');
  const [extraValue, setExtraValue] = useState<string>('');
  const [extraDesc, setExtraDesc] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setSelectedMonthKey('latest');

    if (initialTab === 'sites') {
      if (initialFocus) {
        setSelectedDay(initialFocus.dayIndex);
      } else {
        const firstOpenSiteIdx = sheet.days.findIndex(
          (d, idx) => idx < 5 && !d.location.trim()
        );
        setSelectedDay(firstOpenSiteIdx >= 0 ? firstOpenSiteIdx : 0);
      }
      setWorkSlot('amWork');
      return;
    }

    if (
      initialFocus &&
      (initialFocus.field === 'amWork' || initialFocus.field === 'pmWork') &&
      !sheet.days[initialFocus.dayIndex]?.[initialFocus.field]?.trim()
    ) {
      setSelectedDay(initialFocus.dayIndex);
      setWorkSlot(initialFocus.field);
      return;
    }

    const firstMissingWork = findNextMissingPaperWorkSlot(sheet.days);
    if (firstMissingWork) {
      setSelectedDay(firstMissingWork.dayIndex);
      setWorkSlot(firstMissingWork.workSlot);
      return;
    }

    setSelectedDay(initialFocus?.dayIndex ?? 0);
    setWorkSlot(initialFocus?.field === 'pmWork' ? 'pmWork' : 'amWork');
  }, [open, initialTab, openSeq, initialFocus]);

  const handleSelectTab = (nextTab: ToolTab) => {
    setTab(nextTab);
    if (nextTab === 'works') {
      const currentFilled = Boolean(sheet.days[selectedDay]?.[workSlot]?.trim());
      if (currentFilled || selectedDay >= 5) {
        const firstMissingWork = findNextMissingPaperWorkSlot(sheet.days);
        if (firstMissingWork) {
          setSelectedDay(firstMissingWork.dayIndex);
          setWorkSlot(firstMissingWork.workSlot);
        }
      }
    } else if (nextTab === 'sites') {
      if (sheet.days[selectedDay]?.location.trim()) {
        const firstOpenSiteIdx = sheet.days.findIndex(
          (d, idx) => idx < 5 && !d.location.trim()
        );
        if (firstOpenSiteIdx >= 0) {
          setSelectedDay(firstOpenSiteIdx);
        }
      }
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const totals = useMemo(() => computePaperAppTotals(sheet), [sheet]);

  const monthlyArchive = useMemo(() => {
    if (!open) {
      return {
        weeks: [] as ParsedSavedWeekStats[],
        months: [] as Array<{ key: string; label: string }>,
      };
    }
    const rawWeeks = loadPaperWeeksHistory();
    const parsed: ParsedSavedWeekStats[] = rawWeeks
      .map((w) => {
        const meta = parseWeekCommencingMonthKey(w.weekCommencing, w.savedAt);
        const sheetTotals = computePaperAppTotals(w.sheet);
        const parsedMins =
          parseHoursToMinutes(w.totalHours) ?? Math.round(sheetTotals.hoursTotal * 60);
        const parsedLodge = w.totalLodge.trim()
          ? parseNumericCell(w.totalLodge)
          : sheetTotals.lodgeTotal;
        return {
          id: w.id,
          weekCommencing: w.weekCommencing || 'Saved week',
          employee: w.employee || w.sheet.employee || '',
          foreman: w.sheet.foreman || '',
          monthKey: meta.monthKey,
          monthLabel: meta.monthLabel,
          sortDateMs: meta.sortDateMs,
          minutes: parsedMins,
          lodge: parsedLodge,
          expenses: sheetTotals.expensesTotal,
          travelHours: sheetTotals.travelHoursTotal,
          hoursLabel: formatPaperDuration(parsedMins),
          lodgeLabel: `£${Math.round(parsedLodge)}`,
        };
      })
      .sort((a, b) => b.sortDateMs - a.sortDateMs);

    const monthMap = new Map<string, string>();
    for (const item of parsed) {
      if (!monthMap.has(item.monthKey)) {
        monthMap.set(item.monthKey, item.monthLabel);
      }
    }
    const months = Array.from(monthMap.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => b.key.localeCompare(a.key));

    return { weeks: parsed, months };
  }, [open]);

  if (!open) return null;

  const applyInkColor = (color: PenInkColor) => {
    onUpdateSheet({ ...sheet, inkColor: color });
  };

  const extrasList = Array.isArray(sheet.extras) ? sheet.extras : [];

  const handleAddExtra = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(extraValue.replace(/,/g, '.').trim());
    if (!Number.isFinite(numeric) || numeric <= 0) return;

    const cleanVal = Math.round(numeric * 100) / 100;
    const defaultLabel =
      extraCategory === 'travel'
        ? 'Travel time'
        : extraCategory === 'parking'
          ? 'Site parking'
          : extraCategory === 'materials'
            ? 'Materials'
            : 'Site expense';

    const newItem: PaperExpenseItem = {
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category: extraCategory,
      description: extraDesc.trim().slice(0, 120) || defaultLabel,
      amount: extraCategory === 'travel' ? 0 : cleanVal,
      ...(extraCategory === 'travel' ? { hours: cleanVal } : {}),
      createdAt: new Date().toISOString(),
    };

    onUpdateSheet({
      ...sheet,
      extras: [...extrasList, newItem],
    });
    setExtraValue('');
    setExtraDesc('');
  };

  const handleRemoveExtra = (id: string) => {
    onUpdateSheet({
      ...sheet,
      extras: extrasList.filter((item) => item.id !== id),
    });
  };

  const manualHoursMins = sheet.totalHours.trim()
    ? parseHoursToMinutes(sheet.totalHours)
    : null;
  const effectiveHours = manualHoursMins !== null ? manualHoursMins / 60 : totals.hoursTotal;
  const effectiveLodge = sheet.totalLodge.trim()
    ? parseNumericCell(sheet.totalLodge)
    : totals.lodgeTotal;
  const cisMultiplier = Math.max(0, Math.min(1, 1 - cisRate / 100));
  const grossPay = (effectiveHours + totals.travelHoursTotal) * hourlyRate;
  const cisDeduction = grossPay * (cisRate / 100);
  const netEstimated = grossPay - cisDeduction + effectiveLodge + totals.expensesTotal;

  const activeMonthKey =
    selectedMonthKey === 'all'
      ? 'all'
      : selectedMonthKey === 'latest' ||
          !monthlyArchive.months.some((m) => m.key === selectedMonthKey)
        ? monthlyArchive.months[0]?.key ?? 'all'
        : selectedMonthKey;

  const activeMonthIdx = monthlyArchive.months.findIndex((m) => m.key === activeMonthKey);
  const filteredSavedWeeks =
    activeMonthKey === 'all'
      ? monthlyArchive.weeks
      : monthlyArchive.weeks.filter((w) => w.monthKey === activeMonthKey);

  const summaryMinutes = filteredSavedWeeks.reduce((acc, w) => acc + w.minutes, 0);
  const summaryLodge = filteredSavedWeeks.reduce((acc, w) => acc + w.lodge, 0);
  const summaryExpenses = filteredSavedWeeks.reduce((acc, w) => acc + w.expenses, 0);
  const summaryTravelHours = filteredSavedWeeks.reduce((acc, w) => acc + w.travelHours, 0);
  const summaryNet =
    (summaryMinutes / 60 + summaryTravelHours) * hourlyRate * cisMultiplier +
    summaryLodge +
    summaryExpenses;
  const activeMonthLabel =
    activeMonthKey === 'all'
      ? `All (${monthlyArchive.weeks.length} wks)`
      : monthlyArchive.months[activeMonthIdx]?.label ?? 'Monthly';

  const tabs: Array<{
    id: ToolTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'pay', label: 'Pay', icon: Calculator },
    { id: 'works', label: 'Works', icon: Briefcase },
    { id: 'sites', label: 'Sites', icon: MapPin },
    { id: 'brain', label: 'Brain', icon: Brain },
  ];

  const isExpandedListTab = tab === 'works' || tab === 'sites' || tab === 'brain';

  return (
    <>
      {/* Backdrop behind the bottom bar so bottom buttons remain visible and clickable */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[1px]"
      />

      {/* Upward Tools Card right above the 5-button bottom bar */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Paper Timesheet Tools"
        className={`fixed left-2 right-2 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-md z-50 bottom-[calc(4.35rem+env(safe-area-inset-bottom,0px))] ${
          isExpandedListTab
            ? 'h-[min(560px,calc(100dvh-5.5rem-env(safe-area-inset-bottom,0px)))]'
            : 'h-[min(520px,calc(100dvh-5.5rem-env(safe-area-inset-bottom,0px)))]'
        } max-h-[calc(100dvh-5.5rem-env(safe-area-inset-bottom,0px))] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden transition-[height] duration-150`}
      >
        <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
              Tools
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Pay, monthly totals, works, sites &amp; Denzel brain
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDarkTheme ? 'Light mode' : 'Dark mode'}
                className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                {isDarkTheme ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            )}
            {onOpenAbout && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAbout();
                }}
                aria-label="How to use GranSheet"
                title="How to use"
                className="min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 text-[11px] font-bold cursor-pointer"
              >
                <Info className="w-3.5 h-3.5" />
                <span>Guide</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close tools"
              className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 4 Section Tabs */}
        <div className="px-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800 grid grid-cols-4 gap-1 shrink-0">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`min-h-[34px] px-1 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {tab === 'brain' ? (
          <PaperDenzelBrainContent
            open={open}
            sheet={sheet}
            onUpdateSheet={onUpdateSheet}
            onCloseTools={onClose}
          />
        ) : isExpandedListTab ? (
          <PaperWorkSitesContent
            open={open}
            tab={tab === 'works' ? 'work' : 'sites'}
            sheet={sheet}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            workSlot={workSlot}
            onSelectWorkSlot={setWorkSlot}
            onUpdateSheet={onUpdateSheet}
            onClose={onClose}
          />
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
            {tab === 'pay' && (
              <>
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Days
                      </div>
                      <div className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                        {totals.workedDays}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Hours
                      </div>
                      <div className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                        {formatHoursDisplay(sheet.totalHours.trim() || totals.autoHours || '0h')}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Lodge
                      </div>
                      <div className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                        {formatLodgeDisplay(sheet.totalLodge.trim() || totals.autoLodge || '£0')}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="paper-rate-input"
                        className="text-[11px] font-bold leading-tight text-slate-700 dark:text-slate-200"
                      >
                        Hourly rate
                        <span className="block text-[10px] font-medium text-slate-400">£ / hr</span>
                      </label>
                      <input
                        id="paper-rate-input"
                        type="number"
                        min={1}
                        max={250}
                        step="0.5"
                        value={hourlyRate}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          setHourlyRate(val);
                          savePaperHourlyRate(val);
                        }}
                        className="w-16 min-h-[34px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-right text-sm font-bold tabular-nums"
                      />
                    </div>

                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        Week Net
                      </span>
                      <span className="text-base font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                        £{netEstimated.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* Configurable CIS / Tax Deduction Rate */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 shrink-0">
                      CIS deduction
                    </span>
                    <div className="flex items-center gap-1">
                      {[0, 20, 30].map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => {
                            setCisRate(rate);
                            savePaperCisRate(rate);
                          }}
                          className={`min-h-[30px] px-2 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                            cisRate === rate
                              ? 'bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {rate}%
                        </button>
                      ))}
                      <input
                        type="number"
                        min={0}
                        max={50}
                        step={1}
                        aria-label="Custom CIS percentage"
                        value={cisRate}
                        onChange={(e) => {
                          const v = Math.max(0, Math.min(50, Number(e.target.value) || 0));
                          setCisRate(v);
                          savePaperCisRate(v);
                        }}
                        className="w-12 min-h-[30px] px-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center text-base sm:text-[11px] font-bold tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
                      Pen ink
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyInkColor('blue')}
                        className={`min-h-[32px] px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          sheet.inkColor === 'blue'
                            ? 'border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-[#173b8f]" />
                        Blue
                      </button>
                      <button
                        type="button"
                        onClick={() => applyInkColor('black')}
                        className={`min-h-[32px] px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          sheet.inkColor === 'black'
                            ? 'border-zinc-900 bg-zinc-100 text-zinc-900 dark:border-zinc-300 dark:bg-zinc-800 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-zinc-900 dark:bg-zinc-200" />
                        Black
                      </button>
                    </div>
                  </div>
                </div>

                {/* Travel & Site Expenses (Personal Pay Log — separate from PDF boxes) */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Receipt className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        Travel &amp; Site Expenses
                      </span>
                    </div>
                    {(totals.travelHoursTotal > 0 || totals.expensesTotal > 0) && (
                      <span className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                        {[
                          totals.travelHoursTotal > 0 ? `+${totals.travelHoursTotal}h travel` : '',
                          totals.expensesTotal > 0 ? `+£${totals.expensesTotal.toFixed(2)}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </div>

                  <form onSubmit={handleAddExtra} className="grid grid-cols-[auto_76px_1fr_auto] gap-1.5">
                    <select
                      aria-label="Expense category"
                      value={extraCategory}
                      onChange={(e) => setExtraCategory(e.target.value as PaperExpenseCategory)}
                      className="min-h-[32px] px-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      <option value="parking">Parking</option>
                      <option value="materials">Materials</option>
                      <option value="travel">Travel</option>
                      <option value="other">Other</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      value={extraValue}
                      onChange={(e) => setExtraValue(e.target.value)}
                      placeholder={extraCategory === 'travel' ? 'Hours' : '£'}
                      aria-label={extraCategory === 'travel' ? 'Travel hours' : 'Amount in pounds'}
                      className="min-h-[32px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold tabular-nums"
                    />
                    <input
                      type="text"
                      maxLength={80}
                      value={extraDesc}
                      onChange={(e) => setExtraDesc(e.target.value)}
                      placeholder="Note (e.g. NCP)"
                      aria-label="Expense note"
                      className="min-w-0 min-h-[32px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium"
                    />
                    <button
                      type="submit"
                      disabled={!extraValue.trim() || Number(extraValue) <= 0}
                      aria-label="Add expense"
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] disabled:opacity-40 text-white text-[11px] font-extrabold inline-flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </form>

                  {extrasList.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Log parking, materials, or paid travel hours here or tell Denzel. Included in
                      Week Net &amp; Monthly totals without overflowing PDF boxes.
                    </p>
                  ) : (
                    <div className="space-y-1 max-h-24 overflow-y-auto pr-0.5">
                      {extrasList.map((item) => {
                        const catLabel =
                          item.category === 'travel'
                            ? 'Travel'
                            : item.category === 'parking'
                              ? 'Parking'
                              : item.category === 'materials'
                                ? 'Materials'
                                : 'Other';
                        const dayTag =
                          typeof item.dayIndex === 'number' && PAPER_SHORT_DAYS[item.dayIndex]
                            ? `${PAPER_SHORT_DAYS[item.dayIndex]} · `
                            : '';
                        const valParts = [
                          item.hours && item.hours > 0 ? `${item.hours}h` : '',
                          item.amount > 0 ? `£${item.amount.toFixed(2)}` : '',
                        ]
                          .filter(Boolean)
                          .join(' + ');
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-extrabold text-[#162d4b] dark:text-amber-400">
                                {catLabel}
                              </span>{' '}
                              <span className="text-slate-500 dark:text-slate-400">
                                {dayTag}
                                {item.description}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {valParts || '£0.00'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveExtra(item.id)}
                                aria-label="Delete expense"
                                className="min-h-[24px] min-w-[24px] rounded flex items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Monthly & Saved Weeks Summary */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <CalendarRange className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        Monthly Summary
                      </span>
                    </div>

                    {monthlyArchive.months.length > 0 && (
                      <div className="flex items-center gap-1 shrink-0">
                        {monthlyArchive.months.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedMonthKey((cur) =>
                                cur === 'all' ? 'latest' : 'all'
                              )
                            }
                            className={`min-h-[26px] px-2 rounded-lg border text-[10px] font-extrabold cursor-pointer ${
                              activeMonthKey === 'all'
                                ? 'border-[#162d4b] bg-[#162d4b] text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            All
                          </button>
                        )}
                        <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                          <button
                            type="button"
                            disabled={
                              activeMonthKey === 'all' ||
                              activeMonthIdx < 0 ||
                              activeMonthIdx >= monthlyArchive.months.length - 1
                            }
                            onClick={() => {
                              const older = monthlyArchive.months[activeMonthIdx + 1];
                              if (older) setSelectedMonthKey(older.key);
                            }}
                            aria-label="Previous month"
                            className="min-h-[26px] min-w-[24px] flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-30 cursor-pointer"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-1.5 text-[10px] font-extrabold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                            {activeMonthLabel}
                          </span>
                          <button
                            type="button"
                            disabled={activeMonthKey === 'all' || activeMonthIdx <= 0}
                            onClick={() => {
                              const newer = monthlyArchive.months[activeMonthIdx - 1];
                              if (newer) setSelectedMonthKey(newer.key);
                            }}
                            aria-label="Next month"
                            className="min-h-[26px] min-w-[24px] flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-30 cursor-pointer"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {monthlyArchive.weeks.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Saved and shared weeks appear here automatically with monthly hours, lodge,
                      and CIS net totals.
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-3 gap-1.5">
                        <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 px-2 py-1">
                          <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            Hours ({filteredSavedWeeks.length}w)
                          </div>
                          <div className="text-xs font-extrabold tabular-nums text-slate-900 dark:text-white">
                            {formatPaperDuration(summaryMinutes)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 px-2 py-1">
                          <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            Lodge
                          </div>
                          <div className="text-xs font-extrabold tabular-nums text-slate-900 dark:text-white">
                            £{Math.round(summaryLodge)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900/60 px-2 py-1">
                          <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Est. Net
                          </div>
                          <div className="text-xs font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                            £{summaryNet.toFixed(2)}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1 max-h-24 overflow-y-auto pr-0.5">
                        {filteredSavedWeeks.map((w) => {
                          const wkNet =
                            (w.minutes / 60 + w.travelHours) * hourlyRate * cisMultiplier +
                            w.lodge +
                            w.expenses;
                          return (
                            <div
                              key={w.id}
                              className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200/60 dark:border-slate-800"
                            >
                              <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                {w.weekCommencing}
                              </span>
                              <span className="font-semibold tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                                {w.hoursLabel} · {w.lodgeLabel}
                                {w.expenses > 0 ? ` · +£${Math.round(w.expenses)}` : ''} ·{' '}
                                <span className="font-extrabold text-emerald-700 dark:text-emerald-400">
                                  £{wkNet.toFixed(0)}
                                </span>
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const count = downloadMonthlyPayCsv({
                            rows: filteredSavedWeeks,
                            label: activeMonthLabel,
                            hourlyRate,
                            cisRate,
                          });
                          setBackupNotice({ text: `Exported ${count} weeks to CSV.` });
                        }}
                        className="w-full min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-extrabold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export {activeMonthLabel} CSV</span>
                      </button>
                    </>
                  )}
                </section>

                {/* Data Backup & Restore (JSON) */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                      Backup &amp; Restore
                    </span>
                    <span className="text-[10px] font-semibold text-slate-400">
                      Weeks, presets &amp; Brain
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const res = downloadAppBackupFile();
                        setBackupNotice({ text: `Saved ${res.filename}` });
                      }}
                      className="min-h-[36px] px-2.5 rounded-xl bg-[#162d4b] hover:bg-[#1e3d66] text-white text-[11px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export Backup</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => backupInputRef.current?.click()}
                      className="min-h-[36px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-[11px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Import Backup</span>
                    </button>
                  </div>
                  <input
                    ref={backupInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      void file.text().then((txt) => {
                        const res = restoreAppBackupFromJson(txt);
                        if (!res.ok) {
                          setBackupNotice({ text: res.error, isError: true });
                          return;
                        }
                        setHourlyRate(loadPaperHourlyRate());
                        setCisRate(loadPaperCisRate());
                        setBackupNotice({
                          text: `Restored ${res.restoredCount} items. Refresh page to see all restored weeks.`,
                        });
                      });
                    }}
                  />
                  {backupNotice && (
                    <p
                      className={`text-[11px] font-bold ${
                        backupNotice.isError
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {backupNotice.text}
                    </p>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
};
