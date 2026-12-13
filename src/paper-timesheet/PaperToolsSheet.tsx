import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  Briefcase,
  Calculator,
  MapPin,
  Monitor,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { PaperDenzelBrainContent } from './PaperDenzelBrainContent';
import {
  PaperWorkSitesContent,
  type WorkSlot,
} from './PaperWorkSitesContent';
import {
  computePaperAppTotals,
  findNextMissingPaperWorkSlot,
  formatHoursDisplay,
  formatLodgeDisplay,
  loadPaperHourlyRate,
  parseHoursToMinutes,
  parseNumericCell,
  savePaperHourlyRate,
} from './storage';
import type { PaperDayRow, PaperSheetData, PaperThemeMode, PenInkColor } from './types';

export type ToolTab = 'pay' | 'theme' | 'works' | 'sites' | 'brain';

interface PaperToolsSheetProps {
  open: boolean;
  sheet: PaperSheetData;
  initialTab?: ToolTab;
  openSeq?: number;
  initialFocus?: { dayIndex: number; field: keyof PaperDayRow } | null;
  themeMode: PaperThemeMode;
  onChangeThemeMode: (mode: PaperThemeMode) => void;
  onClose: () => void;
  onUpdateSheet: (next: PaperSheetData) => void;
}

export const PaperToolsSheet: React.FC<PaperToolsSheetProps> = ({
  open,
  sheet,
  initialTab = 'pay',
  openSeq = 0,
  initialFocus = null,
  themeMode,
  onChangeThemeMode,
  onClose,
  onUpdateSheet,
}) => {
  const [tab, setTab] = useState<ToolTab>(initialTab);
  const [selectedDay, setSelectedDay] = useState<number>(0);
  const [workSlot, setWorkSlot] = useState<WorkSlot>('amWork');
  const [hourlyRate, setHourlyRate] = useState<number>(() => loadPaperHourlyRate());

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);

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

  if (!open) return null;

  const applyInkColor = (color: PenInkColor) => {
    onUpdateSheet({ ...sheet, inkColor: color });
  };

  const manualHoursMins = sheet.totalHours.trim()
    ? parseHoursToMinutes(sheet.totalHours)
    : null;
  const effectiveHours = manualHoursMins !== null ? manualHoursMins / 60 : totals.hoursTotal;
  const effectiveLodge = sheet.totalLodge.trim()
    ? parseNumericCell(sheet.totalLodge)
    : totals.lodgeTotal;
  const grossPay = effectiveHours * hourlyRate;
  const cisDeduction = grossPay * 0.2;
  const netEstimated = grossPay - cisDeduction + effectiveLodge;

  const tabs: Array<{
    id: ToolTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'pay', label: 'Pay', icon: Calculator },
    { id: 'theme', label: 'Theme', icon: Moon },
    { id: 'works', label: 'Works', icon: Briefcase },
    { id: 'sites', label: 'Sites', icon: MapPin },
    { id: 'brain', label: 'Brain', icon: Brain },
  ];

  const themeOptions: Array<{
    id: PaperThemeMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'auto', label: 'Auto', icon: Monitor },
    { id: 'dark', label: 'Dark', icon: Moon },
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
            : 'h-[238px]'
        } max-h-[calc(100dvh-5.5rem-env(safe-area-inset-bottom,0px))] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden transition-[height] duration-150`}
      >
        <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
              Tools
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pay, theme, works, sites &amp; Denzel brain
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tools"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 5 Section Tabs */}
        <div className="px-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800 grid grid-cols-5 gap-1 shrink-0">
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
          <PaperDenzelBrainContent open={open} />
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
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {tab === 'theme' && (
              <div className="space-y-2">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
                    Dark Mode
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {themeOptions.map((opt) => {
                      const Icon = opt.icon;
                      const active = themeMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onChangeThemeMode(opt.id)}
                          className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                            active
                              ? 'border-[#162d4b] bg-[#162d4b] text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
                    Pen ink
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyInkColor('blue')}
                      className={`min-h-[36px] px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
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
                      className={`min-h-[36px] px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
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
            )}

            {tab === 'pay' && (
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
                      Total
                    </span>
                    <span className="text-base font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                      £{netEstimated.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
};
