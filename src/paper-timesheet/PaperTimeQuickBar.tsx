import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { PAPER_SHORT_DAYS } from './storage';

interface PaperTimeQuickBarProps {
  dayIndex: number;
  field: 'start' | 'finish';
  currentValue: string;
  onSelectTime: (value: string) => void;
  onClear: () => void;
  onDone: () => void;
}

const START_PRESETS = ['06:30', '07:00', '07:30', '08:00', '08:30'] as const;
const FINISH_PRESETS = ['15:30', '16:30', '17:30', '18:00', '19:00', '20:00'] as const;

export const PaperTimeQuickBar: React.FC<PaperTimeQuickBarProps> = ({
  dayIndex,
  field,
  currentValue,
  onSelectTime,
  onClear,
  onDone,
}) => {
  const [bottomOffset, setBottomOffset] = useState(0);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const updateOffset = () => {
      const keyboardHeight = Math.max(
        0,
        Math.round(window.innerHeight - (vv.height + vv.offsetTop))
      );
      setBottomOffset(keyboardHeight);
    };
    updateOffset();
    vv.addEventListener('resize', updateOffset);
    vv.addEventListener('scroll', updateOffset);
    return () => {
      vv.removeEventListener('resize', updateOffset);
      vv.removeEventListener('scroll', updateOffset);
    };
  }, []);

  const presets = field === 'start' ? START_PRESETS : FINISH_PRESETS;
  const dayLabel = PAPER_SHORT_DAYS[dayIndex] ?? `Day ${dayIndex + 1}`;
  const barBottom =
    bottomOffset > 40 ? `${bottomOffset + 4}px` : 'calc(62px + env(safe-area-inset-bottom, 0px))';

  return (
    <div
      style={{ bottom: barBottom }}
      onPointerDown={(e) => e.preventDefault()}
      className="fixed left-2 right-2 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-lg z-[62] rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-2xl px-2.5 py-2 flex items-center gap-1.5"
    >
      <span className="text-[11px] font-extrabold text-[#162d4b] dark:text-amber-400 whitespace-nowrap shrink-0 pl-0.5">
        {dayLabel} {field === 'start' ? 'Start' : 'Finish'}
      </span>

      <div className="flex-1 flex items-center gap-1 overflow-x-auto no-scrollbar">
        {presets.map((time) => {
          const active = currentValue === time;
          return (
            <button
              key={time}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                onSelectTime(time);
              }}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-extrabold tabular-nums whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {time}
            </button>
          );
        })}
      </div>

      {currentValue && (
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            onClear();
          }}
          aria-label="Clear time"
          className="min-h-[32px] px-2 rounded-lg text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Clear
        </button>
      )}

      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          onDone();
        }}
        aria-label="Done editing time"
        className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer"
      >
        <span>Done</span>
        <X className="w-3 h-3" />
      </button>
    </div>
  );
};
