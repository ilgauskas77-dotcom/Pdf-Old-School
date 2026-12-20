import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  GraduationCap,
  Info,
  LayoutList,
  Loader2,
  Moon,
  Sun,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { type AiAppliedPatch, PaperDenzelAssistant } from './PaperAssistant';
import { PaperCardView } from './PaperCardView';
import { PaperTimeQuickBar } from './PaperTimeQuickBar';
import { MondayWeekStepper } from './MondayWeekStepper';
import { PaperBottomBar, type BottomMenuId } from './PaperBottomBar';
import type { ToolTab } from './PaperToolsSheet';
import { useOnlineStatus } from './usePWAInstall';

const PaperAboutModal = lazy(() =>
  import('./PaperAboutModal').then((m) => ({ default: m.PaperAboutModal }))
);
const PaperCheckModal = lazy(() =>
  import('./PaperCheckModal').then((m) => ({ default: m.PaperCheckModal }))
);
const PaperPdfPreviewModal = lazy(() =>
  import('./PaperPdfPreviewModal').then((m) => ({ default: m.PaperPdfPreviewModal }))
);
const PaperSignatureDialog = lazy(() =>
  import('./PaperSignatureDialog').then((m) => ({ default: m.PaperSignatureDialog }))
);
const PaperToolsSheet = lazy(() =>
  import('./PaperToolsSheet').then((m) => ({ default: m.PaperToolsSheet }))
);
import {
  PAPER_DAYS,
  applyPaperThemeMode,
  blankPaperAppSheet,
  blankPaperRow,
  calculatePaperDayHours,
  clonePaperSheet,
  computePaperAppTotals,
  deletePaperWeekFromHistory,
  formatHoursDisplay,
  formatLodgeDisplay,
  formatLodgeOnBlur,
  formatTimeOnBlur,
  getPaperCompletionProgress,
  getPaperMissingItems,
  loadCachedBlankBgImage,
  loadPaperAppSheet,
  loadPaperThemeMode,
  loadPaperViewMode,
  loadPaperWeeksHistory,
  recordConfirmedWeeklyTemplate,
  recordDenzelCorrection,
  sanitizeHoursTyping,
  sanitizeLodgeTyping,
  sanitizeTimeTyping,
  saveCachedBlankBgImage,
  savePaperAppSheet,
  savePaperThemeMode,
  savePaperViewMode,
  savePaperWeekSnapshot,
  timeToMinutes,
} from './storage';
import type {
  PaperDayRow,
  PaperMissingItem,
  PaperSavedWeek,
  PaperSheetData,
  PaperThemeMode,
  PaperViewMode,
} from './types';

// Exact A4 point coordinates matching /assets/SPV-Blank-Timesheet.pdf
const PDF_W = 595.2756;
const PDF_H = 841.8898;
const COLS = [36, 54, 108, 156, 192, 228, 292, 426, 560] as const;
const ROW_TOP = 672;
const ROW_HEIGHT = 78;

const pctX = (x: number) => `${(x / PDF_W) * 100}%`;
const pctY = (pdfTop: number) => `${((PDF_H - pdfTop) / PDF_H) * 100}%`;
const pctW = (w: number) => `${(w / PDF_W) * 100}%`;
const pctH = (h: number) => `${(h / PDF_H) * 100}%`;

interface DragFillState {
  sourceKey: string;
  sourceField: keyof PaperDayRow;
  sourceValue: string;
  visitedKeys: string[];
}

interface AnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
  bottom: number;
}

type ClearCellTarget = {
  kind: 'day';
  dayIndex: number;
  field: keyof PaperDayRow;
  label: string;
  anchorRect?: AnchorRect;
};

const DRAG_HOLD_MS = 280;
const CLEAR_HOLD_EXTRA_MS = 820; // 280ms + 820ms = 1.1s total steady hold to clear

const DAY_FIELD_LABELS: Record<keyof PaperDayRow, string> = {
  start: 'Start time',
  finish: 'Finish time',
  lodge: 'Lodge',
  hours: 'Hours',
  location: 'Job No & Site',
  amWork: 'Morning work',
  pmWork: 'Afternoon work',
  offLabel: 'Status',
};

function isWorkField(field: keyof PaperDayRow): boolean {
  return field === 'amWork' || field === 'pmWork';
}

function isClearHoldField(field: keyof PaperDayRow): boolean {
  return field === 'location' || field === 'amWork' || field === 'pmWork';
}

function canDragCopyTo(sourceField: keyof PaperDayRow, targetField: keyof PaperDayRow): boolean {
  if (isWorkField(sourceField)) return isWorkField(targetField);
  return sourceField === targetField;
}

function normalizeCellValue(field: keyof PaperDayRow, raw: string): string {
  if (field === 'start' || field === 'finish') {
    return formatTimeOnBlur(raw) || raw;
  }
  if (field === 'lodge') {
    return formatLodgeOnBlur(raw) || raw;
  }
  return raw;
}

function resetDocZoom(): void {
  const viewportMeta = document.querySelector('meta[name="viewport"]');
  if (viewportMeta) {
    const base = viewportMeta.getAttribute('content') || '';
    if (base) {
      viewportMeta.setAttribute('content', `${base}, maximum-scale=1.0`);
      window.setTimeout(() => viewportMeta.setAttribute('content', base), 60);
    }
  }
}

function moveCaretToEnd(el: HTMLInputElement | HTMLTextAreaElement): void {
  const apply = () => {
    if (document.activeElement !== el) return;
    const len = el.value.length;
    try {
      el.setSelectionRange(len, len);
    } catch {
      // ignore if browser blocks selection on this input
    }
  };
  apply();
  window.requestAnimationFrame(apply);
  window.setTimeout(apply, 20);
  window.setTimeout(apply, 60);
}

interface CenteredPaperTextareaProps {
  cellKey: string;
  focusKey: string;
  ariaLabel: string;
  maxLength: number;
  value: string;
  onFocusEdit: () => void;
  onBlurEdit: () => void;
  onChange: (value: string) => void;
  boxStyle: React.CSSProperties;
  textStyle: React.CSSProperties;
  boxClassName: string;
  textClassName: string;
  isMissing?: boolean;
  isDragSource: boolean;
  isDragTarget: boolean;
  dragPreviewText: string | null;
  onCellPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  shouldAllowClickFocus: () => boolean;
  caretAtEndOnFocus?: boolean;
}

const CenteredPaperTextarea: React.FC<CenteredPaperTextareaProps> = React.memo(({
  cellKey,
  focusKey,
  ariaLabel,
  maxLength,
  value,
  onFocusEdit,
  onBlurEdit,
  onChange,
  boxStyle,
  textStyle,
  boxClassName,
  textClassName,
  isMissing = false,
  isDragSource,
  isDragTarget,
  dragPreviewText,
  onCellPointerDown,
  shouldAllowClickFocus,
  caretAtEndOnFocus = false,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const justFocusedRef = useRef(0);
  const prevMeasureRef = useRef<string>('');
  const [isFocused, setIsFocused] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measureKey = `${value}|${String(textStyle.fontSize)}|${String(boxStyle.width)}|${String(boxStyle.height)}`;
    if (prevMeasureRef.current === measureKey) return;
    prevMeasureRef.current = measureKey;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, textStyle.fontSize, boxStyle.width, boxStyle.height]);

  const showPreview = isDragTarget && !isDragSource && !value.trim() && dragPreviewText;

  return (
    <div
      data-paper-cell={cellKey}
      onPointerDown={onCellPointerDown}
      onClick={(e) => {
        if (!shouldAllowClickFocus()) {
          e.preventDefault();
          return;
        }
        const el = ref.current;
        if (!el) return;
        const wasFocused = document.activeElement === el;
        el.style.pointerEvents = 'auto';
        el.focus();
        if (caretAtEndOnFocus && !wasFocused) {
          moveCaretToEnd(el);
        }
      }}
      style={boxStyle}
      className={`group/cell absolute flex items-center cursor-text overflow-hidden focus-within:bg-sky-500/[0.09] focus-within:ring-1 focus-within:ring-inset focus-within:ring-sky-600/45 ${boxClassName} ${
        isDragSource
          ? 'ring-2 ring-inset ring-sky-600 bg-sky-500/15'
          : isDragTarget
            ? 'ring-2 ring-inset ring-sky-500 bg-sky-500/20'
            : isMissing
              ? 'ring-2 ring-inset ring-rose-500/80 bg-rose-500/[0.11]'
              : ''
      }`}
    >
      {showPreview ? (
        <div
          style={textStyle}
          className={`w-full max-h-full overflow-hidden text-left opacity-55 pointer-events-none select-none whitespace-pre-wrap break-words ${textClassName}`}
        >
          {dragPreviewText}
        </div>
      ) : (
        <textarea
          ref={ref}
          data-paper-focus={focusKey}
          rows={1}
          enterKeyHint="enter"
          aria-label={ariaLabel}
          maxLength={maxLength}
          value={value}
          onFocus={(e) => {
            if (!shouldAllowClickFocus()) {
              e.currentTarget.blur();
              return;
            }
            setIsFocused(true);
            if (caretAtEndOnFocus) {
              justFocusedRef.current = Date.now();
              moveCaretToEnd(e.currentTarget);
            }
            onFocusEdit();
          }}
          onClick={(e) => {
            if (caretAtEndOnFocus && Date.now() - justFocusedRef.current < 450) {
              justFocusedRef.current = 0;
              moveCaretToEnd(e.currentTarget);
            }
          }}
          onBlur={(e) => {
            setIsFocused(false);
            e.currentTarget.style.pointerEvents = '';
            onBlurEdit();
          }}
          onChange={(e) => onChange(e.target.value)}
          style={textStyle}
          className={`w-full max-h-full bg-transparent resize-none focus:outline-none text-left ${
            isFocused ? 'pointer-events-auto overflow-y-auto' : 'pointer-events-none overflow-hidden'
          } ${textClassName}`}
        />
      )}
    </div>
  );
});

interface TapToFocusPaperInputProps {
  cellKey: string;
  focusKey: string;
  inputMode: 'numeric' | 'decimal' | 'text';
  ariaLabel: string;
  maxLength: number;
  value: string;
  onFocusEdit: () => void;
  onBlurEdit: () => void;
  onChange: (value: string) => void;
  boxStyle: React.CSSProperties;
  textStyle: React.CSSProperties;
  boxHighlightClass: string;
  inputClassName: string;
  onCellPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  shouldAllowClickFocus: () => boolean;
}

const TapToFocusPaperInput: React.FC<TapToFocusPaperInputProps> = React.memo(({
  cellKey,
  focusKey,
  inputMode,
  ariaLabel,
  maxLength,
  value,
  onFocusEdit,
  onBlurEdit,
  onChange,
  boxStyle,
  textStyle,
  boxHighlightClass,
  inputClassName,
  onCellPointerDown,
  shouldAllowClickFocus,
}) => {
  const ref = useRef<HTMLInputElement | null>(null);
  const [isFocused, setIsFocused] = useState(false);

  return (
    <div
      data-paper-cell={cellKey}
      onPointerDown={onCellPointerDown}
      onClick={(e) => {
        if (!shouldAllowClickFocus()) {
          e.preventDefault();
          return;
        }
        const el = ref.current;
        if (!el) return;
        el.style.pointerEvents = 'auto';
        el.focus();
        moveCaretToEnd(el);
      }}
      style={boxStyle}
      className={`group/cell absolute overflow-hidden cursor-text ${boxHighlightClass}`}
    >
      <input
        ref={ref}
        type="text"
        data-paper-focus={focusKey}
        inputMode={inputMode}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label={ariaLabel}
        maxLength={maxLength}
        value={value}
        onFocus={(e) => {
          if (!shouldAllowClickFocus()) {
            e.currentTarget.blur();
            return;
          }
          setIsFocused(true);
          moveCaretToEnd(e.currentTarget);
          onFocusEdit();
        }}
        onClick={(e) => moveCaretToEnd(e.currentTarget)}
        onBlur={(e) => {
          setIsFocused(false);
          e.currentTarget.style.pointerEvents = '';
          onBlurEdit();
        }}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        style={textStyle}
        className={`w-full h-full px-1 text-center tabular-nums font-normal ${
          isFocused ? 'pointer-events-auto' : 'pointer-events-none'
        } ${inputClassName}`}
      />
    </div>
  );
});

export const PaperTimesheetApp: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [sheet, setSheet] = useState<PaperSheetData>(() => loadPaperAppSheet());
  const sheetRef = useRef<PaperSheetData>(sheet);
  sheetRef.current = sheet;
  const [weeksHistory, setWeeksHistory] = useState<PaperSavedWeek[]>(() => loadPaperWeeksHistory());

  const undoStackRef = useRef<PaperSheetData[]>([]);
  const redoStackRef = useRef<PaperSheetData[]>([]);
  const typingUndoCapturedRef = useRef(false);
  const saveDebounceRef = useRef<number | null>(null);
  const [historyTick, setHistoryTick] = useState(0);

  const [bgImage, setBgImage] = useState<string | null>(() => loadCachedBlankBgImage());
  const [bgError, setBgError] = useState('');

  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const zoomPercentRef = useRef<number>(100);
  zoomPercentRef.current = zoomPercent;
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [deskSize, setDeskSize] = useState<{ width: number; height: number } | null>(null);

  const [activeMenu, setActiveMenu] = useState<BottomMenuId>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsInitialTab, setToolsInitialTab] = useState<ToolTab>('pay');
  const [toolsOpenedFrom, setToolsOpenedFrom] = useState<'tools' | 'week'>('tools');
  const [toolsOpenSeq, setToolsOpenSeq] = useState(0);
  const [toolsInitialFocus, setToolsInitialFocus] = useState<{
    dayIndex: number;
    field: keyof PaperDayRow;
  } | null>(null);
  const lastFocusedCellRef = useRef<{ dayIndex: number; field: keyof PaperDayRow } | null>(null);
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);
  const [showMissingHighlights, setShowMissingHighlights] = useState(false);
  const [isSheetInputFocused, setIsSheetInputFocused] = useState(false);

  const [pdfBusy, setPdfBusy] = useState(false);
  const pdfBusyRef = useRef(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewFilename, setPreviewFilename] = useState('SPV_Timesheet.pdf');

  const [dragFill, setDragFill] = useState<DragFillState | null>(null);
  const dragFillRef = useRef<DragFillState | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const holdClearTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const [clearHoldArming, setClearHoldArming] = useState<{ label: string; active: boolean } | null>(
    null
  );
  const clearHoldArmingRef = useRef(false);
  const [pendingClearTarget, setPendingClearTarget] = useState<ClearCellTarget | null>(null);
  const suppressClickUntilRef = useRef(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const deskRef = useRef<HTMLDivElement | null>(null);
  const sheetWrapperRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollAnchorRef = useRef<
    | { reset: true }
    | { normX: number; normY: number; screenOffsetX: number; screenOffsetY: number }
    | null
  >(null);
  const pinchStateRef = useRef<{
    active: boolean;
    startDist: number;
    startPercent: number;
    deskLeft: number;
    deskTop: number;
    anchorSheetX: number;
    anchorSheetY: number;
    normX: number;
    normY: number;
    baseOffsetX: number;
    baseOffsetY: number;
    lastMidDeskX: number;
    lastMidDeskY: number;
    lastPercent: number;
  } | null>(null);
  const tapCandidateRef = useRef<{
    x: number;
    y: number;
    time: number;
    pointerId: number;
    pointerType: string;
    wasFocusedText: boolean;
  } | null>(null);
  const lastTapRef = useRef<{
    x: number;
    y: number;
    time: number;
  } | null>(null);

  const [themeMode, setThemeMode] = useState<PaperThemeMode>(() => loadPaperThemeMode());
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  );
  const [viewMode, setViewMode] = useState<PaperViewMode>(() => loadPaperViewMode());
  const viewModeRef = useRef<PaperViewMode>(viewMode);
  viewModeRef.current = viewMode;
  const [activeSheetTimeField, setActiveSheetTimeField] = useState<{
    dayIndex: number;
    field: 'start' | 'finish';
  } | null>(null);
  const [learnedNotice, setLearnedNotice] = useState<string | null>(null);
  const learnedNoticeTimerRef = useRef<number | null>(null);
  const recentAiPatchesRef = useRef<
    Map<string, { value: string; fieldLabel: string; expiresAt: number }>
  >(new Map());
  const activeEditingFieldRef = useRef<{
    patchKey: string;
    dayIndex?: number;
    field: string;
    fieldLabel: string;
  } | null>(null);

  const switchViewMode = useCallback((nextMode: PaperViewMode) => {
    setViewMode(nextMode);
    savePaperViewMode(nextMode);
    setActiveSheetTimeField(null);
    if (nextMode === 'cards') {
      setIsFullScreen(false);
      setZoomPercent(100);
    }
  }, []);

  useEffect(() => {
    applyPaperThemeMode(themeMode);
    savePaperThemeMode(themeMode);
    if (themeMode !== 'auto') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(mq.matches);
    const onChange = (e: MediaQueryListEvent) => {
      setSystemDark(e.matches);
      applyPaperThemeMode('auto');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themeMode]);

  const isDarkTheme = themeMode === 'dark' || (themeMode === 'auto' && systemDark);

  useEffect(() => {
    return () => {
      if (learnedNoticeTimerRef.current !== null) {
        window.clearTimeout(learnedNoticeTimerRef.current);
      }
    };
  }, []);

  // Scroll focused A4 sheet input into view when mobile keyboard opens
  useEffect(() => {
    if (viewMode !== 'sheet') return;
    const vv = window.visualViewport;
    if (!vv) return;
    let timer: number | null = null;
    const onViewportResize = () => {
      const el = document.activeElement;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
      if (!sheetWrapperRef.current?.contains(el)) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        } catch {
          // ignore unsupported scrollIntoView options
        }
      }, 90);
    };
    vv.addEventListener('resize', onViewportResize);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      vv.removeEventListener('resize', onViewportResize);
    };
  }, [viewMode]);

  // Load blank SPV template image lazily only if not cached yet (instant repeat startup)
  useEffect(() => {
    if (bgImage) return;
    let cancelled = false;
    import('./pdfExport')
      .then(({ renderBlankPaperTemplateImage }) => renderBlankPaperTemplateImage())
      .then((url) => {
        saveCachedBlankBgImage(url);
        if (!cancelled) setBgImage(url);
      })
      .catch(() => {
        if (!cancelled) setBgError('Could not load /assets/SPV-Blank-Timesheet.pdf');
      });
    return () => {
      cancelled = true;
    };
  }, [bgImage]);

  // Idle preload PDF template bytes & font so export/share/preview feels instant
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | null = null;
    let timerId: number | null = null;
    const warm = () => {
      void import('./pdfExport').then((m) => m.warmPaperPdfAssets());
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(warm, { timeout: 2200 });
    } else {
      timerId = window.setTimeout(warm, 1200);
    }
    return () => {
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  useEffect(() => {
    const flushPendingSave = () => {
      if (saveDebounceRef.current !== null) {
        window.clearTimeout(saveDebounceRef.current);
        saveDebounceRef.current = null;
        savePaperAppSheet(sheetRef.current);
      }
    };
    window.addEventListener('pagehide', flushPendingSave);
    return () => {
      flushPendingSave();
      window.removeEventListener('pagehide', flushPendingSave);
    };
  }, []);

  // Always start fitted 100% cleanly & prevent Safari two-finger gesture viewport zoom
  useEffect(() => {
    setZoomPercent(100);
    resetDocZoom();
    deskRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });

    const onPageShow = () => {
      setZoomPercent(100);
      resetDocZoom();
      deskRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    };
    const preventGesture = (e: Event) => {
      e.preventDefault();
    };
    const desk = deskRef.current;
    const onSelectStart = (e: Event) => {
      const target = e.target;
      const isFocusedText =
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
        document.activeElement === target &&
        longPressTimerRef.current === null &&
        !dragFillRef.current &&
        !pinchStateRef.current?.active;
      if (!isFocusedText) {
        e.preventDefault();
        window.getSelection()?.removeAllRanges();
      }
    };
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('gesturestart', preventGesture);
    document.addEventListener('gesturechange', preventGesture);
    desk?.addEventListener('selectstart', onSelectStart);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('gesturestart', preventGesture);
      document.removeEventListener('gesturechange', preventGesture);
      desk?.removeEventListener('selectstart', onSelectStart);
    };
  }, []);

  // Measure sheet container accurately on resize / fullscreen changes
  useLayoutEffect(() => {
    const el = deskRef.current;
    if (!el) return;

    const measure = () => {
      const cs = window.getComputedStyle(el);
      const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const width = Math.max(0, Math.floor(el.clientWidth - padX - 2));
      const height = Math.max(0, Math.floor(el.clientHeight - padY - 2));
      setDeskSize((prev) =>
        prev && prev.width === width && prev.height === height ? prev : { width, height }
      );
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isFullScreen, zoomPercent <= 105, viewMode]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullScreen((was) => {
          if (was) {
            pendingScrollAnchorRef.current = { reset: true };
            setZoomPercent(100);
            resetDocZoom();
            deskRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
          }
          return false;
        });
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const pushHistorySnapshot = useCallback((snapshot: PaperSheetData) => {
    undoStackRef.current = [...undoStackRef.current.slice(-49), clonePaperSheet(snapshot)];
    redoStackRef.current = [];
    setHistoryTick((t) => t + 1);
  }, []);

  const flushDebouncedSave = useCallback((next: PaperSheetData) => {
    if (saveDebounceRef.current !== null) {
      window.clearTimeout(saveDebounceRef.current);
      saveDebounceRef.current = null;
    }
    savePaperAppSheet(next);
  }, []);

  const scheduleDebouncedSave = useCallback((next: PaperSheetData) => {
    if (saveDebounceRef.current !== null) {
      window.clearTimeout(saveDebounceRef.current);
    }
    saveDebounceRef.current = window.setTimeout(() => {
      saveDebounceRef.current = null;
      savePaperAppSheet(next);
    }, 180);
  }, []);

  const showLearnedNoticeToast = useCallback((msg: string) => {
    setLearnedNotice(msg);
    if (learnedNoticeTimerRef.current !== null) {
      window.clearTimeout(learnedNoticeTimerRef.current);
    }
    learnedNoticeTimerRef.current = window.setTimeout(() => {
      setLearnedNotice(null);
    }, 3000);
  }, []);

  const recordAiPatchedFields = useCallback((patches: AiAppliedPatch[]) => {
    const expiresAt = Date.now() + 5 * 60 * 1000;
    for (const p of patches) {
      if (
        p.field !== 'amWork' &&
        p.field !== 'pmWork' &&
        p.field !== 'employee' &&
        p.field !== 'foreman'
      ) {
        continue;
      }
      const key = typeof p.dayIndex === 'number' ? `day:${p.dayIndex}:${p.field}` : p.field;
      recentAiPatchesRef.current.set(key, {
        value: p.value.trim(),
        fieldLabel: p.fieldLabel,
        expiresAt,
      });
    }
  }, []);

  const checkAutoCorrectionForPatchKey = useCallback(
    (patchKey: string, currentVal: string, fallbackLabel: string) => {
      const entry = recentAiPatchesRef.current.get(patchKey);
      if (!entry) return;
      recentAiPatchesRef.current.delete(patchKey);
      if (Date.now() > entry.expiresAt) return;
      const cleanNew = currentVal.trim();
      if (cleanNew.toLowerCase() === entry.value.toLowerCase()) return;
      if (!cleanNew) return;
      recordDenzelCorrection(entry.value, cleanNew, entry.fieldLabel || fallbackLabel);
      showLearnedNoticeToast(`Denzel learned: "${entry.value}" -> "${cleanNew}"`);
    },
    [showLearnedNoticeToast]
  );

  const commitSheetWithHistory = useCallback(
    (next: PaperSheetData, fromAi = false) => {
      if (!fromAi && recentAiPatchesRef.current.size > 0) {
        for (const [key, entry] of Array.from(recentAiPatchesRef.current.entries())) {
          if (Date.now() > entry.expiresAt) {
            recentAiPatchesRef.current.delete(key);
            continue;
          }
          let newVal = '';
          if (key === 'employee') {
            newVal = next.employee.trim();
          } else if (key === 'foreman') {
            newVal = next.foreman.trim();
          } else if (key.startsWith('day:')) {
            const [, dStr, field] = key.split(':');
            const row = next.days[Number(dStr)];
            newVal = row ? String(row[field as keyof PaperDayRow] ?? '').trim() : '';
          }
          if (newVal.toLowerCase() !== entry.value.toLowerCase()) {
            checkAutoCorrectionForPatchKey(key, newVal, entry.fieldLabel);
          }
        }
      }
      pushHistorySnapshot(sheetRef.current);
      typingUndoCapturedRef.current = false;
      setSheet(next);
      flushDebouncedSave(next);
    },
    [checkAutoCorrectionForPatchKey, pushHistorySnapshot, flushDebouncedSave]
  );

  // Used during character-by-character typing (captures snapshot on first keystroke in focused field)
  const commitTypingChange = useCallback(
    (next: PaperSheetData) => {
      if (!typingUndoCapturedRef.current) {
        pushHistorySnapshot(sheetRef.current);
        typingUndoCapturedRef.current = true;
      }
      setSheet(next);
      scheduleDebouncedSave(next);
    },
    [pushHistorySnapshot, scheduleDebouncedSave]
  );

  const handleFieldFocus = useCallback((headerField?: 'employee' | 'foreman') => {
    typingUndoCapturedRef.current = false;
    setIsSheetInputFocused(true);
    setActiveSheetTimeField(null);
    if (headerField) {
      activeEditingFieldRef.current = {
        patchKey: headerField,
        field: headerField,
        fieldLabel: headerField === 'employee' ? 'Employee' : 'Foreman',
      };
    } else {
      activeEditingFieldRef.current = null;
    }
  }, []);

  const handleDayFieldFocus = useCallback((dayIndex: number, field: keyof PaperDayRow) => {
    lastFocusedCellRef.current = { dayIndex, field };
    typingUndoCapturedRef.current = false;
    setIsSheetInputFocused(true);
    activeEditingFieldRef.current = {
      patchKey: `day:${dayIndex}:${field}`,
      dayIndex,
      field,
      fieldLabel: DAY_FIELD_LABELS[field],
    };
    if (viewModeRef.current === 'sheet' && (field === 'start' || field === 'finish')) {
      setActiveSheetTimeField({ dayIndex, field });
    } else {
      setActiveSheetTimeField(null);
    }
  }, []);

  const handleFieldBlur = useCallback(() => {
    typingUndoCapturedRef.current = false;
    setIsSheetInputFocused(false);
    flushDebouncedSave(sheetRef.current);
    const active = activeEditingFieldRef.current;
    activeEditingFieldRef.current = null;
    if (active) {
      let currentVal = '';
      if (typeof active.dayIndex === 'number') {
        const row = sheetRef.current.days[active.dayIndex];
        currentVal = row ? String(row[active.field as keyof PaperDayRow] ?? '') : '';
      } else if (active.field === 'employee' || active.field === 'foreman') {
        currentVal = sheetRef.current[active.field];
      }
      checkAutoCorrectionForPatchKey(active.patchKey, currentVal, active.fieldLabel);
    }
  }, [checkAutoCorrectionForPatchKey, flushDebouncedSave]);

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (!stack.length) return;
    const prev = stack[stack.length - 1];
    undoStackRef.current = stack.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current.slice(-49), clonePaperSheet(sheetRef.current)];
    typingUndoCapturedRef.current = false;
    setSheet(prev);
    flushDebouncedSave(prev);
    setHistoryTick((t) => t + 1);
  }, [flushDebouncedSave]);

  const handleRedo = useCallback(() => {
    const stack = redoStackRef.current;
    if (!stack.length) return;
    const next = stack[stack.length - 1];
    redoStackRef.current = stack.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current.slice(-49), clonePaperSheet(sheetRef.current)];
    typingUndoCapturedRef.current = false;
    setSheet(next);
    flushDebouncedSave(next);
    setHistoryTick((t) => t + 1);
  }, [flushDebouncedSave]);

  const handleClearDaysOnly = useCallback(() => {
    const next: PaperSheetData = {
      ...sheetRef.current,
      totalLodge: '',
      totalHours: '',
      days: Array.from({ length: 7 }, blankPaperRow),
    };
    commitSheetWithHistory(next);
  }, [commitSheetWithHistory]);

  const handleClearJobsOnly = useCallback(() => {
    const hasJobs = sheetRef.current.days.some((row) =>
      Boolean(row.amWork.trim() || row.pmWork.trim())
    );
    if (!hasJobs) return;
    const next: PaperSheetData = {
      ...sheetRef.current,
      days: sheetRef.current.days.map((row) => ({
        ...row,
        amWork: '',
        pmWork: '',
      })),
    };
    commitSheetWithHistory(next);
  }, [commitSheetWithHistory]);

  const handleClearSignature = useCallback(() => {
    if (!sheetRef.current.signature) return;
    commitSheetWithHistory({ ...sheetRef.current, signature: null });
  }, [commitSheetWithHistory]);

  const handleClearAll = useCallback(() => {
    commitSheetWithHistory(blankPaperAppSheet(sheetRef.current.inkColor));
  }, [commitSheetWithHistory]);

  const updateDayField = useCallback(
    (dayIndex: number, field: keyof PaperDayRow, value: string) => {
      const days = sheetRef.current.days.map((row, i) => {
        if (i !== dayIndex) return row;
        const nextRow: PaperDayRow = { ...row, [field]: value };
        if (value.trim()) {
          delete nextRow.offLabel;
        }
        return nextRow;
      });
      commitTypingChange({ ...sheetRef.current, days });
    },
    [commitTypingChange]
  );

  const handleTimeChange = useCallback(
    (dayIndex: number, field: 'start' | 'finish', rawValue: string) => {
      const val = sanitizeTimeTyping(rawValue);
      const days = sheetRef.current.days.map((row, i) => {
        if (i !== dayIndex) return row;
        const nextStart = field === 'start' ? val : row.start;
        const nextFinish = field === 'finish' ? val : row.finish;
        const nextHours = calculatePaperDayHours(nextStart, nextFinish);
        const nextRow: PaperDayRow = { ...row, [field]: val, hours: nextHours };
        if (val.trim()) {
          delete nextRow.offLabel;
        }
        return nextRow;
      });
      commitTypingChange({ ...sheetRef.current, days });
    },
    [commitTypingChange]
  );

  const handleTimeBlur = useCallback(
    (dayIndex: number, field: 'start' | 'finish') => {
      setActiveSheetTimeField((cur) =>
        cur && cur.dayIndex === dayIndex && cur.field === field ? null : cur
      );
      const row = sheetRef.current.days[dayIndex];
      if (!row) {
        handleFieldBlur();
        return;
      }
      const formatted = formatTimeOnBlur(row[field]);
      const nextStart = field === 'start' ? formatted : row.start;
      const nextFinish = field === 'finish' ? formatted : row.finish;
      const nextHours = calculatePaperDayHours(nextStart, nextFinish);
      if (formatted !== row[field] || nextHours !== row.hours) {
        const days = sheetRef.current.days.map((r, i) =>
          i === dayIndex ? { ...r, [field]: formatted, hours: nextHours } : r
        );
        const nextSheet = { ...sheetRef.current, days };
        sheetRef.current = nextSheet;
        setSheet(nextSheet);
        savePaperAppSheet(nextSheet);
      }
      handleFieldBlur();
    },
    [handleFieldBlur]
  );

  const handleQuickTimePick = useCallback(
    (dayIndex: number, field: 'start' | 'finish', value: string) => {
      const current = sheetRef.current;
      const days = current.days.map((r, i) => {
        if (i !== dayIndex) return r;
        const nextStart = field === 'start' ? value : r.start;
        const nextFinish = field === 'finish' ? value : r.finish;
        const nextHours = calculatePaperDayHours(nextStart, nextFinish);
        const nextRow: PaperDayRow = { ...r, [field]: value, hours: nextHours };
        if (value.trim()) {
          delete nextRow.offLabel;
        }
        return nextRow;
      });
      commitSheetWithHistory({ ...current, totalHours: '', days });
    },
    [commitSheetWithHistory]
  );

  const shouldAllowClickFocus = useCallback(() => Date.now() >= suppressClickUntilRef.current, []);

  // Drag-to-copy across cells (0.28s hold + drag) & Clear cell (1.6s steady hold in place)
  const cancelHoldClearOnly = useCallback(() => {
    if (holdClearTimerRef.current !== null) {
      window.clearTimeout(holdClearTimerRef.current);
      holdClearTimerRef.current = null;
    }
    if (clearHoldArmingRef.current) {
      clearHoldArmingRef.current = false;
      setClearHoldArming(null);
    }
  }, []);

  const cancelPendingLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    cancelHoldClearOnly();
    longPressOriginRef.current = null;
    if (!dragFillRef.current) {
      sheetWrapperRef.current?.classList.remove('paper-dragging');
    }
  }, [cancelHoldClearOnly]);

  const openClearConfirmation = useCallback(
    (target: ClearCellTarget) => {
      cancelPendingLongPress();
      dragFillRef.current = null;
      setDragFill(null);
      sheetWrapperRef.current?.classList.remove('paper-dragging');
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      window.getSelection()?.removeAllRanges();
      suppressClickUntilRef.current = Date.now() + 600;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(24);
      }
      setPendingClearTarget(target);
    },
    [cancelPendingLongPress]
  );

  const executeClearTarget = useCallback(
    (target: ClearCellTarget) => {
      const patchKey = `day:${target.dayIndex}:${target.field}`;
      recentAiPatchesRef.current.delete(patchKey);
      const current = sheetRef.current;
      const days = current.days.map((row, idx) => {
        if (idx !== target.dayIndex) return row;
        const nextRow = { ...row, [target.field]: '' };
        if (target.field === 'start' || target.field === 'finish') {
          nextRow.hours = '';
        }
        return nextRow;
      });
      commitSheetWithHistory({ ...current, days });
      setPendingClearTarget(null);
    },
    [commitSheetWithHistory]
  );

  const startHoldClearCountdown = useCallback(
    (label: string, getTarget: () => ClearCellTarget | null) => {
      cancelHoldClearOnly();
      clearHoldArmingRef.current = true;
      setClearHoldArming({ label, active: false });
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (clearHoldArmingRef.current) {
            setClearHoldArming({ label, active: true });
          }
        });
      });
      holdClearTimerRef.current = window.setTimeout(() => {
        holdClearTimerRef.current = null;
        clearHoldArmingRef.current = false;
        setClearHoldArming(null);
        const target = getTarget();
        if (target) {
          openClearConfirmation(target);
        } else {
          dragFillRef.current = null;
          setDragFill(null);
          sheetWrapperRef.current?.classList.remove('paper-dragging');
        }
      }, CLEAR_HOLD_EXTRA_MS);
    },
    [cancelHoldClearOnly, openClearConfirmation]
  );

  const beginDragFill = (
    dayIndex: number,
    field: keyof PaperDayRow,
    value: string
  ) => {
    const rawValue = sheetRef.current.days[dayIndex]?.[field] ?? value;
    if (!rawValue.trim()) return;
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    sheetWrapperRef.current?.classList.add('paper-dragging');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    window.getSelection()?.removeAllRanges();
    suppressClickUntilRef.current = Date.now() + 550;
    const resolvedValue = normalizeCellValue(field, rawValue);
    if (resolvedValue !== rawValue) {
      const currentSheet = sheetRef.current;
      const days = currentSheet.days.map((row, idx) => {
        if (idx !== dayIndex) return row;
        const nextRow = { ...row, [field]: resolvedValue };
        if (
          (field === 'start' || field === 'finish') &&
          timeToMinutes(nextRow.start) !== null &&
          timeToMinutes(nextRow.finish) !== null
        ) {
          nextRow.hours = calculatePaperDayHours(nextRow.start, nextRow.finish);
        }
        return nextRow;
      });
      const updated = { ...currentSheet, days };
      sheetRef.current = updated;
      setSheet(updated);
      savePaperAppSheet(updated);
    }
    const sourceKey = `${dayIndex}:${field}`;
    const initial: DragFillState = {
      sourceKey,
      sourceField: field,
      sourceValue: resolvedValue,
      visitedKeys: [sourceKey],
    };
    dragFillRef.current = initial;
    setDragFill(initial);
  };

  const handleCellLongPressStart = (
    dayIndex: number,
    field: keyof PaperDayRow,
    value: string,
    e: React.PointerEvent<HTMLElement>
  ) => {
    const rawValue = sheetRef.current.days[dayIndex]?.[field] ?? value;
    if (
      e.button !== 0 ||
      !rawValue.trim() ||
      dragFillRef.current ||
      pinchStateRef.current?.active ||
      pendingClearTarget
    ) {
      return;
    }
    cancelPendingLongPress();
    sheetWrapperRef.current?.classList.add('paper-dragging');
    const origin = { x: e.clientX, y: e.clientY };
    longPressOriginRef.current = origin;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      const latestRaw = sheetRef.current.days[dayIndex]?.[field] ?? rawValue;
      if (!latestRaw.trim()) {
        longPressOriginRef.current = null;
        sheetWrapperRef.current?.classList.remove('paper-dragging');
        return;
      }
      beginDragFill(dayIndex, field, latestRaw);
      if (isClearHoldField(field)) {
        const label = `${PAPER_DAYS[dayIndex]} · ${DAY_FIELD_LABELS[field]}`;
        startHoldClearCountdown(label, () => {
          const currentRaw = sheetRef.current.days[dayIndex]?.[field] ?? '';
          if (!currentRaw.trim()) return null;
          const cellEl = rootRef.current?.querySelector(
            `[data-paper-cell="${dayIndex}:${field}"]`
          ) as HTMLElement | null;
          const rect = cellEl?.getBoundingClientRect();
          return {
            kind: 'day',
            dayIndex,
            field,
            label,
            anchorRect: rect
              ? {
                  left: rect.left,
                  top: rect.top,
                  width: rect.width,
                  height: rect.height,
                  bottom: rect.bottom,
                }
              : undefined,
          };
        });
      }
    }, DRAG_HOLD_MS);
  };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (longPressOriginRef.current && longPressTimerRef.current !== null) {
        const dx = e.clientX - longPressOriginRef.current.x;
        const dy = e.clientY - longPressOriginRef.current.y;
        if (Math.hypot(dx, dy) > 14) {
          cancelPendingLongPress();
          return;
        }
      }

      if (clearHoldArmingRef.current && longPressOriginRef.current) {
        const dx = e.clientX - longPressOriginRef.current.x;
        const dy = e.clientY - longPressOriginRef.current.y;
        if (Math.hypot(dx, dy) > 22) {
          cancelHoldClearOnly();
          if (!dragFillRef.current) {
            longPressOriginRef.current = null;
            sheetWrapperRef.current?.classList.remove('paper-dragging');
          }
        }
      }

      const active = dragFillRef.current;
      if (!active) return;

      const hit = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest('[data-paper-cell]') as HTMLElement | null;
      const cellAttr = hit?.getAttribute('data-paper-cell');
      if (!cellAttr) return;

      if (cellAttr !== active.sourceKey) {
        cancelHoldClearOnly();
      }

      const [dayStr, targetFieldRaw] = cellAttr.split(':');
      const dayIdx = Number(dayStr);
      const targetField = targetFieldRaw as keyof PaperDayRow;
      if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx > 6) return;
      if (!canDragCopyTo(active.sourceField, targetField)) return;

      if (!active.visitedKeys.includes(cellAttr)) {
        const nextState: DragFillState = {
          ...active,
          visitedKeys: [...active.visitedKeys, cellAttr],
        };
        dragFillRef.current = nextState;
        setDragFill(nextState);
      }
    };

    const finishDrag = () => {
      cancelPendingLongPress();
      const active = dragFillRef.current;

      if (!active) {
        sheetWrapperRef.current?.classList.remove('paper-dragging');
        return;
      }

      dragFillRef.current = null;
      sheetWrapperRef.current?.classList.remove('paper-dragging');
      setDragFill(null);

      const targets = active.visitedKeys.filter((k) => k !== active.sourceKey);
      if (!targets.length) {
        return;
      }

      const [sourceDayStr] = active.sourceKey.split(':');
      const sourceDayIdx = Number(sourceDayStr);

      const copyValue = normalizeCellValue(active.sourceField, active.sourceValue);
      const currentSheet = sheetRef.current;
      const days = currentSheet.days.map((row) => ({ ...row }));
      if (Number.isInteger(sourceDayIdx) && sourceDayIdx >= 0 && sourceDayIdx <= 6) {
        if (active.sourceField !== 'offLabel') {
          (days[sourceDayIdx] as unknown as Record<string, unknown>)[active.sourceField] = copyValue;
          if (copyValue.trim()) delete days[sourceDayIdx].offLabel;
        }
        if (
          (active.sourceField === 'start' || active.sourceField === 'finish') &&
          timeToMinutes(days[sourceDayIdx].start) !== null &&
          timeToMinutes(days[sourceDayIdx].finish) !== null
        ) {
          days[sourceDayIdx].hours = calculatePaperDayHours(
            days[sourceDayIdx].start,
            days[sourceDayIdx].finish
          );
        }
      }

      for (const key of targets) {
        const [dayStr, fieldRaw] = key.split(':');
        const idx = Number(dayStr);
        const targetField = fieldRaw as keyof PaperDayRow;
        if (!Number.isInteger(idx) || idx < 0 || idx > 6) continue;
        if (targetField !== 'offLabel') {
          (days[idx] as unknown as Record<string, unknown>)[targetField] = copyValue;
          if (copyValue.trim()) delete days[idx].offLabel;
        }
        if (
          (targetField === 'start' || targetField === 'finish') &&
          timeToMinutes(days[idx].start) !== null &&
          timeToMinutes(days[idx].finish) !== null
        ) {
          days[idx].hours = calculatePaperDayHours(days[idx].start, days[idx].finish);
        }
      }

      commitSheetWithHistory({ ...currentSheet, days });
    };

    const cancelDrag = () => {
      cancelPendingLongPress();
      sheetWrapperRef.current?.classList.remove('paper-dragging');
      if (dragFillRef.current) {
        dragFillRef.current = null;
        setDragFill(null);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', cancelDrag);
    return () => {
      cancelPendingLongPress();
      sheetWrapperRef.current?.classList.remove('paper-dragging');
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', cancelDrag);
    };
  }, [cancelHoldClearOnly, cancelPendingLongPress, commitSheetWithHistory]);

  useEffect(() => {
    if (!dragFill && !clearHoldArming) return;
    const bodyStyle = document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string };
    const prevUserSelect = bodyStyle.userSelect;
    const prevWebkitUserSelect = bodyStyle.webkitUserSelect ?? '';
    bodyStyle.userSelect = 'none';
    bodyStyle.webkitUserSelect = 'none';
    window.getSelection()?.removeAllRanges();
    const preventTouchScroll = (e: TouchEvent) => {
      if (dragFillRef.current || clearHoldArmingRef.current) e.preventDefault();
    };
    window.addEventListener('touchmove', preventTouchScroll, { passive: false });
    return () => {
      bodyStyle.userSelect = prevUserSelect;
      bodyStyle.webkitUserSelect = prevWebkitUserSelect;
      window.removeEventListener('touchmove', preventTouchScroll);
    };
  }, [Boolean(dragFill), Boolean(clearHoldArming)]);

  useEffect(() => {
    if (!pendingClearTarget && !weekPickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingClearTarget(null);
        setWeekPickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingClearTarget, weekPickerOpen]);

  // Smooth 2-finger pinch-to-zoom ONLY on the paper sheet (bottom bar stays completely steady)
  useEffect(() => {
    const desk = deskRef.current;
    if (!desk) return;

    const finishPinch = () => {
      const p = pinchStateRef.current;
      if (!p || !p.active) return;
      pinchStateRef.current = null;
      const sheetEl = sheetWrapperRef.current;
      if (sheetEl) {
        sheetEl.style.transform = '';
        sheetEl.style.transformOrigin = '';
        sheetEl.style.willChange = '';
      }
      const finalPercent = p.lastPercent < 108 ? 100 : Math.round(p.lastPercent);
      if (finalPercent === 100) {
        setIsFullScreen(false);
        pendingScrollAnchorRef.current = { reset: true };
      } else {
        pendingScrollAnchorRef.current = {
          normX: p.normX,
          normY: p.normY,
          screenOffsetX: p.lastMidDeskX,
          screenOffsetY: p.lastMidDeskY,
        };
      }
      suppressClickUntilRef.current = Date.now() + 280;
      setZoomPercent(finalPercent);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const sheetEl = sheetWrapperRef.current;
      if (!sheetEl) return;
      e.preventDefault();

      cancelPendingLongPress();
      dragFillRef.current = null;
      setDragFill(null);
      tapCandidateRef.current = null;
      lastTapRef.current = null;
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      window.getSelection()?.removeAllRanges();

      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const deskRect = desk.getBoundingClientRect();
      const sheetRect = sheetEl.getBoundingClientRect();
      const anchorSheetX = midX - sheetRect.left;
      const anchorSheetY = midY - sheetRect.top;
      const startPercent = zoomPercentRef.current;

      pinchStateRef.current = {
        active: true,
        startDist: dist,
        startPercent,
        deskLeft: deskRect.left,
        deskTop: deskRect.top,
        anchorSheetX,
        anchorSheetY,
        normX: Math.min(1, Math.max(0, anchorSheetX / Math.max(1, sheetRect.width))),
        normY: Math.min(1, Math.max(0, anchorSheetY / Math.max(1, sheetRect.height))),
        baseOffsetX: sheetRect.left - deskRect.left,
        baseOffsetY: sheetRect.top - deskRect.top,
        lastMidDeskX: midX - deskRect.left,
        lastMidDeskY: midY - deskRect.top,
        lastPercent: startPercent,
      };
      sheetEl.style.willChange = 'transform';
      sheetEl.style.transformOrigin = '0 0';
    };

    const onTouchMove = (e: TouchEvent) => {
      const p = pinchStateRef.current;
      if (!p || !p.active || e.touches.length < 2) return;
      const sheetEl = sheetWrapperRef.current;
      if (!sheetEl) return;
      e.preventDefault();

      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const curMidDeskX = (t0.clientX + t1.clientX) / 2 - p.deskLeft;
      const curMidDeskY = (t0.clientY + t1.clientY) / 2 - p.deskTop;
      const clampedPercent = Math.min(400, Math.max(100, p.startPercent * (dist / p.startDist)));
      const ratio = clampedPercent / p.startPercent;
      const tx = curMidDeskX - p.baseOffsetX - p.anchorSheetX * ratio;
      const ty = curMidDeskY - p.baseOffsetY - p.anchorSheetY * ratio;

      sheetEl.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${ratio})`;
      p.lastMidDeskX = curMidDeskX;
      p.lastMidDeskY = curMidDeskY;
      p.lastPercent = clampedPercent;
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (pinchStateRef.current?.active && e.touches.length < 2) {
        finishPinch();
      }
    };

    desk.addEventListener('touchstart', onTouchStart, { passive: false });
    desk.addEventListener('touchmove', onTouchMove, { passive: false });
    desk.addEventListener('touchend', onTouchEnd);
    desk.addEventListener('touchcancel', finishPinch);
    return () => {
      desk.removeEventListener('touchstart', onTouchStart);
      desk.removeEventListener('touchmove', onTouchMove);
      desk.removeEventListener('touchend', onTouchEnd);
      desk.removeEventListener('touchcancel', finishPinch);
    };
  }, [cancelPendingLongPress, viewMode]);

  const handleToggleZoom = useCallback(() => {
    const desk = deskRef.current;
    resetDocZoom();
    if (zoomPercentRef.current > 105) {
      setIsFullScreen(false);
      pendingScrollAnchorRef.current = { reset: true };
      setZoomPercent(100);
      return;
    }
    pendingScrollAnchorRef.current = {
      normX: 0.36,
      normY: 0.34,
      screenOffsetX: (desk?.clientWidth ?? 360) / 2,
      screenOffsetY: (desk?.clientHeight ?? 520) / 2,
    };
    setZoomPercent(220);
  }, []);

  const handleMaxZoom = useCallback(() => {
    const desk = deskRef.current;
    resetDocZoom();
    if (isFullScreen && zoomPercentRef.current >= 280) {
      setIsFullScreen(false);
      pendingScrollAnchorRef.current = { reset: true };
      setZoomPercent(100);
      return;
    }
    setIsFullScreen(true);
    pendingScrollAnchorRef.current = {
      normX: 0.36,
      normY: 0.34,
      screenOffsetX: (desk?.clientWidth ?? 360) / 2,
      screenOffsetY: (desk?.clientHeight ?? 520) / 2,
    };
    setZoomPercent(300);
  }, [isFullScreen]);

  const handleDeskPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pinchStateRef.current?.active || e.button !== 0) {
      tapCandidateRef.current = null;
      return;
    }
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[data-no-doubletap="true"]')) {
      tapCandidateRef.current = null;
      return;
    }
    const isTextInput =
      targetEl instanceof HTMLInputElement || targetEl instanceof HTMLTextAreaElement;
    tapCandidateRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      wasFocusedText: Boolean(isTextInput && document.activeElement === targetEl),
    };
  };

  const handleDeskPointerMoveCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const cand = tapCandidateRef.current;
    if (!cand || cand.pointerId !== e.pointerId) return;
    if (Math.hypot(e.clientX - cand.x, e.clientY - cand.y) > 12) {
      tapCandidateRef.current = null;
    }
  };

  const handleDeskPointerUpCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const cand = tapCandidateRef.current;
    tapCandidateRef.current = null;
    if (!cand || cand.pointerId !== e.pointerId) return;
    const now = Date.now();
    if (
      now - cand.time > 260 ||
      dragFillRef.current ||
      pinchStateRef.current?.active
    ) {
      return;
    }

    if (cand.wasFocusedText) {
      return;
    }

    const prevTap = lastTapRef.current;
    const isDoubleTap = Boolean(
      prevTap &&
        now - prevTap.time <= 340 &&
        Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) <= 36
    );

    if (isDoubleTap) {
      lastTapRef.current = null;
      suppressClickUntilRef.current = now + 380;
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      window.getSelection()?.removeAllRanges();
      resetDocZoom();

      const sheetEl = sheetWrapperRef.current;
      const desk = deskRef.current;
      if (!sheetEl || !desk) return;
      if (zoomPercentRef.current > 105) {
        setIsFullScreen(false);
        pendingScrollAnchorRef.current = { reset: true };
        setZoomPercent(100);
      } else {
        const rect = sheetEl.getBoundingClientRect();
        const normX = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
        const normY = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)));
        pendingScrollAnchorRef.current = {
          normX,
          normY,
          screenOffsetX: desk.clientWidth / 2,
          screenOffsetY: desk.clientHeight / 2,
        };
        setZoomPercent(220);
      }
    } else {
      lastTapRef.current = {
        x: e.clientX,
        y: e.clientY,
        time: now,
      };
    }
  };

  const handlePdfAction = useCallback(
    async (action: 'send' | 'save' | 'print' | 'preview') => {
      if (pdfBusyRef.current) return;
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      pdfBusyRef.current = true;
      setPdfBusy(true);
      try {
        const normalizedDays = sheetRef.current.days.map((row) => {
          const start = row.start ? formatTimeOnBlur(row.start) : '';
          const finish = row.finish ? formatTimeOnBlur(row.finish) : '';
          const lodge = row.lodge ? formatLodgeOnBlur(row.lodge) || row.lodge : '';
          const bothValid = timeToMinutes(start) !== null && timeToMinutes(finish) !== null;
          const hours = !row.hours && bothValid ? calculatePaperDayHours(start, finish) : row.hours;
          return { ...row, start, finish, lodge, hours };
        });
        const exportTotalLodge = sheetRef.current.totalLodge
          ? formatLodgeOnBlur(sheetRef.current.totalLodge) || sheetRef.current.totalLodge
          : '';
        const exportSheet = {
          ...sheetRef.current,
          totalLodge: exportTotalLodge,
          days: normalizedDays,
        };
        const {
          createPaperSheetPdf,
          downloadPaperPdf,
          printPaperPdf,
          sharePaperPdfOnDevice,
        } = await import('./pdfExport');
        const { blob, filename } = await createPaperSheetPdf(exportSheet);
        setPreviewBlob(blob);
        setPreviewFilename(filename);

        if (action === 'send' || action === 'save' || action === 'print') {
          setWeeksHistory(savePaperWeekSnapshot(exportSheet));
        }

        if (action === 'preview') {
          setActiveMenu(null);
          setPreviewOpen(true);
        } else if (action === 'save') {
          downloadPaperPdf(blob, filename);
          setActiveMenu(null);
        } else if (action === 'send') {
          const shareResult = await sharePaperPdfOnDevice(blob, filename, sheetRef.current);
          if (shareResult !== 'cancelled') {
            const learnedTemplate = recordConfirmedWeeklyTemplate(exportSheet);
            if (learnedTemplate) {
              showLearnedNoticeToast(
                learnedTemplate.isNew
                  ? `Denzel learned ${learnedTemplate.template.name}`
                  : `Denzel strengthened ${learnedTemplate.template.name}`
              );
            }
          }
          setActiveMenu(null);
        } else if (action === 'print') {
          const printed = await printPaperPdf(blob);
          setActiveMenu(null);
          if (!printed) {
            downloadPaperPdf(blob, filename);
          }
        }
      } finally {
        pdfBusyRef.current = false;
        setPdfBusy(false);
      }
    },
    [showLearnedNoticeToast]
  );

  const handleSaveCurrentWeekSnapshot = useCallback(() => {
    setWeeksHistory(savePaperWeekSnapshot(sheetRef.current));
  }, []);

  const handleLoadSavedWeek = useCallback(
    (saved: PaperSavedWeek) => {
      savePaperWeekSnapshot(sheetRef.current);
      commitSheetWithHistory(clonePaperSheet(saved.sheet));
      setWeeksHistory(loadPaperWeeksHistory());
    },
    [commitSheetWithHistory]
  );

  const handleCopySavedWeekToCurrent = useCallback(
    (saved: PaperSavedWeek) => {
      const cur = sheetRef.current;
      const next: PaperSheetData = {
        ...cur,
        employee: cur.employee.trim() || saved.sheet.employee,
        foreman: cur.foreman.trim() || saved.sheet.foreman,
        totalLodge: '',
        totalHours: '',
        days: saved.sheet.days.map((d) => ({ ...d })),
      };
      commitSheetWithHistory(next);
    },
    [commitSheetWithHistory]
  );

  const handleCopyLastWeekToCurrent = useCallback(() => {
    const latest = weeksHistory[0];
    if (!latest) return;
    handleCopySavedWeekToCurrent(latest);
  }, [weeksHistory, handleCopySavedWeekToCurrent]);

  const handleDeleteSavedWeek = useCallback((id: string) => {
    setWeeksHistory(deletePaperWeekFromHistory(id));
  }, []);

  const totals = useMemo(() => computePaperAppTotals(sheet), [sheet]);
  const missingItems = useMemo(() => getPaperMissingItems(sheet), [sheet]);
  const missingKeys = useMemo(() => new Set(missingItems.map((m) => m.key)), [missingItems]);
  const completion = useMemo(() => getPaperCompletionProgress(sheet), [sheet]);
  const isSorted = missingItems.length === 0;
  const headerHoursDisplay = formatHoursDisplay(
    sheet.totalHours.trim() || totals.autoHours || '0h'
  );
  const headerLodgeDisplay = formatLodgeDisplay(
    sheet.totalLodge.trim() || totals.autoLodge || '£0'
  );

  const handleJumpToMissing = useCallback(
    (item: PaperMissingItem) => {
      setShowMissingHighlights(true);
      if (item.kind === 'signature') {
        setSignatureOpen(true);
        return;
      }
      if (item.kind === 'basics' && item.target === 'week') {
        setWeekPickerOpen(true);
        return;
      }
      if (viewModeRef.current === 'cards') {
        switchViewMode('sheet');
      }
      let focusKey = item.key;
      if (item.kind === 'day' && typeof item.day === 'number') {
        const targetField =
          item.field === 'hours'
            ? !sheetRef.current.days[item.day]?.start.trim()
              ? 'start'
              : 'finish'
            : (item.field ?? 'start');
        focusKey = `day:${item.day}:${targetField}`;
      }
      window.setTimeout(() => {
        const target = rootRef.current?.querySelector(
          `[data-paper-focus="${focusKey}"]`
        ) as HTMLElement | null;
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        target.focus();
      }, 90);
    },
    [switchViewMode]
  );

  const isCellHighlightedMissing = (key: string) =>
    showMissingHighlights && missingKeys.has(key);

  const missingCellClass =
    'ring-2 ring-inset ring-rose-500/80 bg-rose-500/[0.11]';

  const fittedDimensions = useMemo(() => {
    if (!deskSize || deskSize.width <= 0 || deskSize.height <= 0) return null;
    const width = Math.max(200, Math.floor(Math.min(deskSize.width, deskSize.height * (PDF_W / PDF_H))));
    const height = Math.floor(width * (PDF_H / PDF_W));
    return { width, height };
  }, [deskSize]);

  const activeSheetSize = useMemo(() => {
    const baseW = fittedDimensions?.width ?? 360;
    const baseH = fittedDimensions?.height ?? Math.floor(360 * (PDF_H / PDF_W));
    if (zoomPercent <= 105) {
      return { width: baseW, height: baseH };
    }
    const targetW = Math.max(baseW, Math.round((baseW * zoomPercent) / 100));
    return { width: targetW, height: Math.round(targetW * (PDF_H / PDF_W)) };
  }, [fittedDimensions, zoomPercent]);

  useLayoutEffect(() => {
    const anchor = pendingScrollAnchorRef.current;
    if (!anchor) return;
    pendingScrollAnchorRef.current = null;
    const desk = deskRef.current;
    const sheetEl = sheetWrapperRef.current;
    if (!desk || !sheetEl) return;
    if ('reset' in anchor) {
      desk.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      return;
    }
    const targetSheetX = sheetEl.offsetLeft + anchor.normX * sheetEl.offsetWidth;
    const targetSheetY = sheetEl.offsetTop + anchor.normY * sheetEl.offsetHeight;
    desk.scrollLeft = Math.max(0, Math.round(targetSheetX - anchor.screenOffsetX));
    desk.scrollTop = Math.max(0, Math.round(targetSheetY - anchor.screenOffsetY));
  }, [activeSheetSize.width, activeSheetSize.height, zoomPercent]);

  const activeSheetWidth = activeSheetSize.width;
  const baseFontPx = Math.max(5.5, Number(((activeSheetWidth / PDF_W) * 8.6).toFixed(2)));
  const locationFontPx = Math.max(5.8, Number(((activeSheetWidth / PDF_W) * 9.0).toFixed(2)));
  const workFontPx = Math.max(6.0, Number(((activeSheetWidth / PDF_W) * 9.4).toFixed(2)));
  const paperFontFamily =
    "var(--font-spv-paper), 'SPVPaperFont', 'Nimbus Sans', Arial, Helvetica, sans-serif";

  const inkStyle = useMemo<React.CSSProperties>(
    () => ({
      color: sheet.inkColor === 'blue' ? '#173b8f' : '#18181b',
      fontFamily: paperFontFamily,
      fontSize: `${baseFontPx}px`,
      lineHeight: 1.2,
    }),
    [sheet.inkColor, baseFontPx]
  );

  const assistantSheetStatus = useMemo(
    () => ({
      isSorted,
      missingCount: missingItems.length,
      missingLabels: missingItems.map((m) => m.label),
      hoursDisplay: headerHoursDisplay,
      lodgeDisplay: headerLodgeDisplay,
      hasSignature: Boolean(sheet.signature),
    }),
    [isSorted, missingItems, headerHoursDisplay, headerLodgeDisplay, sheet.signature]
  );

  const handleAssistantUpdateSheet = useCallback(
    (next: PaperSheetData) => commitSheetWithHistory(next, true),
    [commitSheetWithHistory]
  );
  const handleAssistantOpenCheck = useCallback(() => {
    setToolsOpen(false);
    setShowMissingHighlights(true);
    setCheckOpen(true);
  }, []);
  const handleAssistantSharePdf = useCallback(() => {
    void handlePdfAction('send');
  }, [handlePdfAction]);
  const handleAssistantPreviewPdf = useCallback(() => {
    void handlePdfAction('preview');
  }, [handlePdfAction]);
  const handleAssistantOpenSignature = useCallback(() => {
    setToolsOpen(false);
    setCheckOpen(false);
    setSignatureOpen(true);
  }, []);
  const handleAssistantOpenBrain = useCallback(() => {
    setCheckOpen(false);
    setToolsOpenedFrom('tools');
    setToolsInitialTab('brain');
    setToolsInitialFocus(lastFocusedCellRef.current);
    setToolsOpenSeq((s) => s + 1);
    setToolsOpen(true);
  }, []);
  const handleAssistantOpenTools = useCallback(() => {
    setCheckOpen(false);
    setToolsOpenedFrom('tools');
    setToolsInitialTab('pay');
    setToolsInitialFocus(lastFocusedCellRef.current);
    setToolsOpenSeq((s) => s + 1);
    setToolsOpen(true);
  }, []);
  const handleAssistantLoadSavedWeekByIndex = useCallback(
    (index: number) => {
      const target = weeksHistory[index];
      if (target) {
        handleLoadSavedWeek(target);
      }
    },
    [weeksHistory, handleLoadSavedWeek]
  );

  const handleCardOpenWeekPicker = useCallback(() => setWeekPickerOpen(true), []);
  const handleCardOpenSignature = useCallback(() => setSignatureOpen(true), []);
  const handleCardOpenSitesForDay = useCallback((dayIndex: number) => {
    setCheckOpen(false);
    setToolsOpenedFrom('week');
    setToolsInitialTab('sites');
    setToolsInitialFocus({ dayIndex, field: 'location' });
    setToolsOpenSeq((s) => s + 1);
    setToolsOpen(true);
  }, []);
  const handleCardOpenWorksForDay = useCallback((dayIndex: number, slot: 'amWork' | 'pmWork') => {
    setCheckOpen(false);
    setToolsOpenedFrom('tools');
    setToolsInitialTab('works');
    setToolsInitialFocus({ dayIndex, field: slot });
    setToolsOpenSeq((s) => s + 1);
    setToolsOpen(true);
  }, []);

  const handleBottomSetActiveMenu = useCallback((menu: BottomMenuId) => {
    if (menu !== null) {
      setToolsOpen(false);
      setCheckOpen(false);
    }
    setActiveMenu(menu);
  }, []);
  const handleBottomOpenTools = useCallback(() => {
    setCheckOpen(false);
    if (toolsOpen && toolsOpenedFrom === 'tools') {
      setToolsOpen(false);
      return;
    }
    setToolsOpenedFrom('tools');
    setToolsInitialTab('pay');
    setToolsInitialFocus(lastFocusedCellRef.current);
    setToolsOpenSeq((s) => s + 1);
    setToolsOpen(true);
  }, [toolsOpen, toolsOpenedFrom]);
  const handleBottomOpenWorks = useCallback(() => {
    setCheckOpen(false);
    setToolsOpenedFrom('tools');
    setToolsInitialTab('works');
    setToolsInitialFocus(lastFocusedCellRef.current);
    setToolsOpenSeq((s) => s + 1);
    setToolsOpen(true);
  }, []);
  const handleBottomOpenSites = useCallback(() => {
    setCheckOpen(false);
    if (toolsOpen && toolsOpenedFrom === 'week') {
      setToolsOpen(false);
      return;
    }
    setToolsOpenedFrom('week');
    setToolsInitialTab('sites');
    setToolsInitialFocus(lastFocusedCellRef.current);
    setToolsOpenSeq((s) => s + 1);
    setToolsOpen(true);
  }, [toolsOpen, toolsOpenedFrom]);
  const handleBottomToggleZoom = useCallback(() => {
    setCheckOpen(false);
    setToolsOpen(false);
    if (viewModeRef.current === 'cards') {
      switchViewMode('sheet');
      setZoomPercent(100);
      return;
    }
    handleToggleZoom();
  }, [handleToggleZoom, switchViewMode]);
  const handleBottomResetZoom = useCallback(() => {
    setCheckOpen(false);
    setToolsOpen(false);
    if (viewModeRef.current === 'cards') {
      switchViewMode('sheet');
    }
    handleMaxZoom();
  }, [handleMaxZoom, switchViewMode]);
  const handleBottomOpenCheck = useCallback(() => {
    setToolsOpen(false);
    setShowMissingHighlights(true);
    setCheckOpen((v) => !v);
  }, []);

  const placeholderInkClass =
    sheet.inkColor === 'blue' ? 'placeholder:text-[#173b8f]/35' : 'placeholder:text-zinc-900/35';

  const cellHighlightClass =
    'bg-transparent hover:bg-sky-500/[0.06] focus:bg-sky-500/[0.09] focus:outline-none focus:ring-1 focus:ring-inset focus:ring-sky-600/45 transition-colors';

  // Read history lengths when historyTick updates
  void historyTick;
  const undoCount = undoStackRef.current.length;
  const redoCount = redoStackRef.current.length;

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-50 flex flex-col bg-slate-200 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden select-none paper-no-select"
    >
      {/* Top Header (hidden in Full Screen) */}
      {!isFullScreen && (
        <header className="h-12 sm:h-[52px] shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-2.5 sm:px-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <span className="text-[15px] sm:text-lg font-extrabold tracking-tight leading-none text-slate-900 dark:text-white whitespace-nowrap truncate">
              GranSheet
            </span>
            <button
              type="button"
              onClick={() => {
                setToolsOpen(false);
                setActiveMenu(null);
                if (!isSorted) {
                  setShowMissingHighlights(true);
                }
                setCheckOpen(true);
              }}
              aria-label={
                isSorted
                  ? 'Sorted: all required fields are complete, tap for hours and lodge summary'
                  : `In progress: ${completion.percent}% complete, tap to view missing fields`
              }
              className={`relative overflow-hidden shrink-0 min-h-[34px] sm:min-h-[36px] px-2.5 sm:px-3 rounded-lg text-xs sm:text-sm font-extrabold tracking-tight leading-none flex items-center justify-center whitespace-nowrap cursor-pointer active:scale-95 transition-all ${
                isSorted
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-600 shadow-xs'
                  : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:border-amber-400'
              }`}
            >
              {isSorted ? (
                <span className="inline-flex items-center gap-1">
                  <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[3] shrink-0" />
                  <span>SORTED</span>
                </span>
              ) : (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 bg-amber-400 transition-[width] duration-300 ease-out"
                    style={{ width: `${completion.percent}%` }}
                  />
                  <span className="relative z-10 text-slate-700 dark:text-slate-200">
                    in progress
                  </span>
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 z-20 flex items-center justify-center text-slate-950 pointer-events-none transition-[clip-path] duration-300 ease-out"
                    style={{ clipPath: `inset(0 ${100 - completion.percent}% 0 0)` }}
                  >
                    in progress
                  </span>
                </>
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isOnline && (
              <span
                title="Offline mode — sheet edits & PDF export continue working locally"
                className="min-h-[30px] px-2 rounded-lg bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-[11px] font-bold text-amber-900 dark:text-amber-200 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xs:inline">Offline</span>
              </span>
            )}
            <div
              role="group"
              aria-label="Workspace view mode"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/90 p-0.5"
            >
              <button
                type="button"
                onClick={() => switchViewMode('sheet')}
                className={`min-h-[30px] px-2 rounded-md text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  viewMode === 'sheet'
                    ? 'bg-white dark:bg-slate-900 text-[#162d4b] dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span>Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => switchViewMode('cards')}
                className={`min-h-[30px] px-2 rounded-md text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  viewMode === 'cards'
                    ? 'bg-white dark:bg-slate-900 text-[#162d4b] dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <LayoutList className="w-3.5 h-3.5 shrink-0" />
                <span>Cards</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setThemeMode(isDarkTheme ? 'light' : 'dark')}
              aria-label={isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
              className="hidden sm:flex min-h-[34px] sm:min-h-[36px] min-w-[34px] sm:min-w-[36px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 items-center justify-center cursor-pointer shrink-0"
            >
              {isDarkTheme ? (
                <Sun className="w-4 h-4 shrink-0" />
              ) : (
                <Moon className="w-4 h-4 shrink-0" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              aria-label="How to use GranSheet"
              className="hidden sm:flex min-h-[34px] sm:min-h-[36px] px-2 sm:px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Info className="w-4 h-4 shrink-0" />
              <span>How to use</span>
            </button>
          </div>
        </header>
      )}

      {learnedNotice && (
        <div className="pointer-events-none fixed top-14 left-1/2 -translate-x-1/2 z-[64] max-w-[92vw] rounded-xl bg-[#162d4b] dark:bg-amber-500 text-white dark:text-slate-950 px-3 py-1.5 text-[11px] font-extrabold shadow-xl inline-flex items-center gap-1.5 truncate">
          <GraduationCap className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{learnedNotice}</span>
        </div>
      )}

      {/* Workspace: Mobile Thumb Card View OR A4 Paper Sheet */}
      {viewMode === 'cards' ? (
        <PaperCardView
          sheet={sheet}
          onUpdateSheetTyping={commitTypingChange}
          onCommitSheet={commitSheetWithHistory}
          onFieldFocus={handleFieldFocus}
          onDayFieldFocus={handleDayFieldFocus}
          onFieldBlur={handleFieldBlur}
          onOpenWeekPicker={handleCardOpenWeekPicker}
          onOpenSignature={handleCardOpenSignature}
          onOpenSitesForDay={handleCardOpenSitesForDay}
          onOpenWorksForDay={handleCardOpenWorksForDay}
          hasLastWeek={weeksHistory.length > 0}
          onCopyLastWeek={handleCopyLastWeekToCurrent}
        />
      ) : (
      <div
        ref={deskRef}
        onPointerDownCapture={handleDeskPointerDownCapture}
        onPointerMoveCapture={handleDeskPointerMoveCapture}
        onPointerUpCapture={handleDeskPointerUpCapture}
        onContextMenu={(e) => {
          const el = e.target;
          const isFocusedTextField =
            (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
            document.activeElement === el &&
            !dragFillRef.current &&
            !clearHoldArmingRef.current &&
            longPressTimerRef.current === null;
          if (!isFocusedTextField) {
            e.preventDefault();
          }
        }}
        className={`relative flex-1 min-h-0 p-2 sm:p-4 mb-[calc(58px+env(safe-area-inset-bottom,0px))] select-none paper-no-select ${
          zoomPercent <= 105
            ? 'overflow-hidden flex items-center justify-center'
            : 'overflow-auto'
        }`}
      >
        {bgError ? (
          <div className="max-w-lg mx-auto rounded-xl border border-rose-300 bg-white p-4 text-sm text-rose-700 text-center">
            {bgError}
          </div>
        ) : (
          <div
            ref={sheetWrapperRef}
            data-paper-sheet="true"
            className={`relative mx-auto bg-[#fdfcf8] shadow-xl border border-slate-300 rounded-[2px] overflow-hidden shrink-0 select-none paper-no-select ${
              dragFill || clearHoldArming ? 'paper-dragging' : ''
            }`}
            style={{
              width: `${activeSheetSize.width}px`,
              height: `${activeSheetSize.height}px`,
            }}
          >
            {bgImage ? (
              <img
                src={bgImage}
                alt="SPV Paper Timesheet"
                draggable={false}
                className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
              />
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin text-[#162d4b]" />
                <span className="text-xs font-medium">Loading paper sheet…</span>
              </div>
            )}

            {/* Floating Drag-to-Copy / Hold-to-Clear Banner */}
            {(dragFill || clearHoldArming) && (
              <div
                className={`pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-20 overflow-hidden px-3 py-1 rounded-full text-white text-[11px] font-bold shadow-md whitespace-nowrap ${
                  clearHoldArming ? 'bg-slate-900' : 'bg-sky-700'
                }`}
              >
                <span>
                  {dragFill && dragFill.visitedKeys.length > 1
                    ? `Copying to ${dragFill.visitedKeys.length - 1} ${
                        dragFill.visitedKeys.length - 1 === 1 ? 'cell' : 'cells'
                      }…`
                    : dragFill && clearHoldArming
                      ? 'Drag to copy · Hold steady to clear'
                      : dragFill
                        ? 'Drag across days to copy'
                        : `Hold steady to clear ${clearHoldArming?.label ?? ''}…`}
                </span>
                {clearHoldArming && (
                  <span
                    className={`absolute bottom-0 left-0 right-0 h-[3px] bg-rose-500 origin-left transition-transform duration-[820ms] ease-linear ${
                      clearHoldArming.active ? 'scale-x-100' : 'scale-x-0'
                    }`}
                  />
                )}
              </div>
            )}

            {/* Floating Missing-Fields Highlight Banner */}
            {showMissingHighlights && missingItems.length > 0 && (
              <div
                data-no-doubletap="true"
                className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 rounded-full bg-rose-600 text-white px-3 py-1 text-[11px] font-bold shadow-md whitespace-nowrap"
              >
                <button
                  type="button"
                  onClick={() => setCheckOpen(true)}
                  className="flex items-center gap-1 cursor-pointer hover:underline"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{missingItems.length} missing</span>
                </button>
                <span className="opacity-50">·</span>
                <button
                  type="button"
                  onClick={() => setShowMissingHighlights(false)}
                  aria-label="Hide missing highlights"
                  className="inline-flex items-center gap-0.5 cursor-pointer hover:opacity-80"
                >
                  <X className="w-3 h-3" />
                  Hide
                </button>
              </div>
            )}

            {/* Pen Inputs Overlay aligned to SPV-Blank-Timesheet.pdf */}
            <div className="absolute inset-0">
              {/* Employee Name */}
              <input
                type="text"
                data-paper-focus="basics:employee"
                data-paper-sheet-field="employee"
                aria-label="Employee name"
                maxLength={80}
                value={sheet.employee}
                onFocus={(e) => {
                  if (!shouldAllowClickFocus()) {
                    e.currentTarget.blur();
                    return;
                  }
                  handleFieldFocus('employee');
                }}
                onBlur={handleFieldBlur}
                onChange={(e) => commitTypingChange({ ...sheet, employee: e.target.value })}
                placeholder="Full name"
                style={{
                  ...inkStyle,
                  left: pctX(122),
                  top: pctY(787),
                  width: pctW(198),
                  height: pctH(20),
                }}
                className={`absolute px-1.5 font-semibold tracking-tight ${placeholderInkClass} ${cellHighlightClass} ${
                  isCellHighlightedMissing('basics:employee') ? missingCellClass : ''
                }`}
              />

              {/* Week Commencing (Monday-only selector, no manual typing) */}
              <button
                type="button"
                data-paper-focus="basics:week"
                data-no-doubletap="true"
                aria-label="Week commencing"
                title="Choose Monday (up to 3 weeks back)"
                onClick={(e) => {
                  if (!shouldAllowClickFocus()) {
                    e.preventDefault();
                    return;
                  }
                  setWeekPickerOpen(true);
                }}
                style={{
                  ...inkStyle,
                  left: pctX(363),
                  top: pctY(787),
                  width: pctW(186),
                  height: pctH(20),
                }}
                className={`absolute px-1.5 flex items-center text-left font-semibold tracking-tight cursor-pointer select-none ${cellHighlightClass} ${
                  isCellHighlightedMissing('basics:week') ? missingCellClass : ''
                }`}
              >
                <span
                  className={`w-full truncate ${
                    sheet.weekCommencing.trim()
                      ? ''
                      : 'font-medium italic opacity-45'
                  }`}
                >
                  {sheet.weekCommencing.trim() || 'Pick Monday'}
                </span>
              </button>

              {/* Foreman Name */}
              <input
                type="text"
                data-paper-focus="basics:foreman"
                data-paper-sheet-field="foreman"
                aria-label="Foreman name"
                maxLength={80}
                value={sheet.foreman}
                onFocus={(e) => {
                  if (!shouldAllowClickFocus()) {
                    e.currentTarget.blur();
                    return;
                  }
                  handleFieldFocus('foreman');
                }}
                onBlur={handleFieldBlur}
                onChange={(e) => commitTypingChange({ ...sheet, foreman: e.target.value })}
                placeholder="Foreman name"
                style={{
                  ...inkStyle,
                  left: pctX(122),
                  top: pctY(765),
                  width: pctW(180),
                  height: pctH(20),
                }}
                className={`absolute px-1.5 font-semibold tracking-tight ${placeholderInkClass} ${cellHighlightClass} ${
                  isCellHighlightedMissing('basics:foreman') ? missingCellClass : ''
                }`}
              />

              {/* Foreman Signature Box */}
              <button
                type="button"
                data-paper-focus="signature"
                data-no-doubletap="true"
                aria-label="Foreman signature"
                onClick={(e) => {
                  if (!shouldAllowClickFocus()) {
                    e.preventDefault();
                    return;
                  }
                  setSignatureOpen(true);
                }}
                style={{
                  ...inkStyle,
                  left: pctX(382),
                  top: pctY(768),
                  width: pctW(176),
                  height: pctH(25),
                }}
                className={`absolute pl-1.5 pr-1.5 flex items-center justify-start cursor-pointer ${cellHighlightClass} ${
                  isCellHighlightedMissing('signature') ? missingCellClass : ''
                }`}
              >
                {sheet.signature ? (
                  <img
                    src={sheet.signature}
                    alt="Foreman signature"
                    draggable={false}
                    className="w-full h-full object-contain object-left pointer-events-none select-none"
                  />
                ) : (
                  <span className="font-medium italic opacity-45">Tap to sign</span>
                )}
              </button>

              {/* 7 Daily Rows (MON - SUN) */}
              {PAPER_DAYS.map((dayName, i) => {
                const row = sheet.days[i];
                const topPdf = ROW_TOP - i * ROW_HEIGHT;
                const topCss = pctY(topPdf);
                const heightCss = pctH(ROW_HEIGHT - 1);

                const cellHighlight = (field: keyof PaperDayRow) => {
                  const key = `${i}:${field}`;
                  const isSource = dragFill?.sourceKey === key;
                  const isTarget = Boolean(dragFill && dragFill.visitedKeys.includes(key));
                  return { key, isSource, isTarget };
                };

                const startState = cellHighlight('start');
                const finishState = cellHighlight('finish');
                const lodgeState = cellHighlight('lodge');
                const hoursState = cellHighlight('hours');
                const locState = cellHighlight('location');
                const amState = cellHighlight('amWork');
                const pmState = cellHighlight('pmWork');

                const rowMissing = isCellHighlightedMissing(`row:${i}`);
                const bothWeekendOff = Boolean(
                  sheet.days[5]?.offLabel && sheet.days[6]?.offLabel
                );
                const showMergedWeekendWm = bothWeekendOff && i === 5;
                const showSingleRowWm = Boolean(row.offLabel) && !(bothWeekendOff && (i === 5 || i === 6));

                return (
                  <React.Fragment key={dayName}>
                    {/* Merged Sat-Sun WEEKEND OFF Watermark */}
                    {showMergedWeekendWm && (
                      <div
                        style={{
                          left: pctX(COLS[1]),
                          top: topCss,
                          width: pctW(COLS[8] - COLS[1]),
                          height: pctH(ROW_HEIGHT * 2 - 1),
                        }}
                        className="pointer-events-none select-none absolute z-[4] flex items-center justify-center overflow-hidden"
                      >
                        <span
                          style={{
                            fontSize: `${Math.max(12, Math.round(baseFontPx * 2.55))}px`,
                            letterSpacing: '0.2em',
                          }}
                          className="font-black uppercase text-slate-600/25 border-2 border-slate-500/25 px-3 py-0.5 rounded-md -rotate-[4deg] whitespace-nowrap"
                        >
                          WEEKEND OFF
                        </span>
                      </div>
                    )}

                    {/* Single-Day DAY OFF / WEEKEND OFF Watermark */}
                    {showSingleRowWm && (
                      <div
                        style={{
                          left: pctX(COLS[1]),
                          top: topCss,
                          width: pctW(COLS[8] - COLS[1]),
                          height: heightCss,
                        }}
                        className="pointer-events-none select-none absolute z-[4] flex items-center justify-center overflow-hidden"
                      >
                        <span
                          style={{
                            fontSize: `${Math.max(9.5, Math.round(baseFontPx * 1.9))}px`,
                            letterSpacing: '0.2em',
                          }}
                          className="font-black uppercase text-slate-600/25 border-[1.5px] border-slate-500/25 px-2.5 py-0.5 rounded -rotate-[3deg] whitespace-nowrap"
                        >
                          {row.offLabel}
                        </span>
                      </div>
                    )}

                    {/* Empty Weekday Row Highlight */}
                    {rowMissing && (
                      <div
                        style={{
                          left: pctX(COLS[1]),
                          top: topCss,
                          width: pctW(COLS[8] - COLS[1]),
                          height: heightCss,
                        }}
                        className="pointer-events-none absolute border-2 border-dashed border-rose-500/80 bg-rose-500/[0.08] z-[5]"
                      />
                    )}

                    {/* Start */}
                    <TapToFocusPaperInput
                      cellKey={startState.key}
                      focusKey={`day:${i}:start`}
                      inputMode="numeric"
                      ariaLabel={`${dayName} start`}
                      maxLength={5}
                      value={row.start}
                      onFocusEdit={() => handleDayFieldFocus(i, 'start')}
                      onBlurEdit={() => handleTimeBlur(i, 'start')}
                      onChange={(val) => handleTimeChange(i, 'start', val)}
                      boxStyle={{
                        left: pctX(COLS[1]),
                        top: topCss,
                        width: pctW(COLS[2] - COLS[1]),
                        height: heightCss,
                      }}
                      textStyle={inkStyle}
                      boxHighlightClass={
                        startState.isSource
                          ? 'ring-2 ring-inset ring-sky-600 bg-sky-500/15'
                          : startState.isTarget
                            ? 'ring-2 ring-inset ring-sky-500 bg-sky-500/20'
                            : isCellHighlightedMissing(`day:${i}:start`)
                              ? missingCellClass
                              : ''
                      }
                      inputClassName={cellHighlightClass}
                      onCellPointerDown={(e) => handleCellLongPressStart(i, 'start', row.start, e)}
                      shouldAllowClickFocus={shouldAllowClickFocus}
                    />

                    {/* Finish */}
                    <TapToFocusPaperInput
                      cellKey={finishState.key}
                      focusKey={`day:${i}:finish`}
                      inputMode="numeric"
                      ariaLabel={`${dayName} finish`}
                      maxLength={5}
                      value={row.finish}
                      onFocusEdit={() => handleDayFieldFocus(i, 'finish')}
                      onBlurEdit={() => handleTimeBlur(i, 'finish')}
                      onChange={(val) => handleTimeChange(i, 'finish', val)}
                      boxStyle={{
                        left: pctX(COLS[2]),
                        top: topCss,
                        width: pctW(COLS[3] - COLS[2]),
                        height: heightCss,
                      }}
                      textStyle={inkStyle}
                      boxHighlightClass={
                        finishState.isSource
                          ? 'ring-2 ring-inset ring-sky-600 bg-sky-500/15'
                          : finishState.isTarget
                            ? 'ring-2 ring-inset ring-sky-500 bg-sky-500/20'
                            : isCellHighlightedMissing(`day:${i}:finish`)
                              ? missingCellClass
                              : ''
                      }
                      inputClassName={cellHighlightClass}
                      onCellPointerDown={(e) => handleCellLongPressStart(i, 'finish', row.finish, e)}
                      shouldAllowClickFocus={shouldAllowClickFocus}
                    />

                    {/* Lodge */}
                    <TapToFocusPaperInput
                      cellKey={lodgeState.key}
                      focusKey={`day:${i}:lodge`}
                      inputMode="decimal"
                      ariaLabel={`${dayName} lodge`}
                      maxLength={10}
                      value={row.lodge}
                      onFocusEdit={() => handleDayFieldFocus(i, 'lodge')}
                      onBlurEdit={() => {
                        const formatted = formatLodgeOnBlur(row.lodge);
                        if (formatted !== row.lodge) {
                          const days = sheetRef.current.days.map((r, idx) =>
                            idx === i ? { ...r, lodge: formatted } : r
                          );
                          const nextSheet = { ...sheetRef.current, days };
                          sheetRef.current = nextSheet;
                          setSheet(nextSheet);
                          savePaperAppSheet(nextSheet);
                        }
                        handleFieldBlur();
                      }}
                      onChange={(val) => updateDayField(i, 'lodge', sanitizeLodgeTyping(val))}
                      boxStyle={{
                        left: pctX(COLS[3]),
                        top: topCss,
                        width: pctW(COLS[4] - COLS[3]),
                        height: heightCss,
                      }}
                      textStyle={inkStyle}
                      boxHighlightClass={
                        lodgeState.isSource
                          ? 'ring-2 ring-inset ring-sky-600 bg-sky-500/15'
                          : lodgeState.isTarget
                            ? 'ring-2 ring-inset ring-sky-500 bg-sky-500/20'
                            : ''
                      }
                      inputClassName={cellHighlightClass}
                      onCellPointerDown={(e) => handleCellLongPressStart(i, 'lodge', row.lodge, e)}
                      shouldAllowClickFocus={shouldAllowClickFocus}
                    />

                    {/* Hours (auto-calculated from Start & Finish, read-only) */}
                    <div
                      data-paper-cell={hoursState.key}
                      aria-label={`${dayName} hours`}
                      style={{
                        left: pctX(COLS[4]),
                        top: topCss,
                        width: pctW(COLS[5] - COLS[4]),
                        height: heightCss,
                      }}
                      className={`absolute overflow-hidden select-none cursor-default flex items-center justify-center ${
                        isCellHighlightedMissing(`day:${i}:hours`) ? missingCellClass : ''
                      }`}
                    >
                      <span
                        style={{
                          ...inkStyle,
                          fontSize:
                            row.hours.trim().length >= 6
                              ? `${Math.max(4.8, Number((baseFontPx * 0.82).toFixed(2)))}px`
                              : inkStyle.fontSize,
                        }}
                        className={`w-full ${
                          row.hours.trim().length >= 6 ? 'px-0.5' : 'px-1'
                        } text-center tabular-nums font-bold pointer-events-none select-none`}
                      >
                        {row.hours}
                      </span>
                    </div>

                    {/* Job No & Site */}
                    <CenteredPaperTextarea
                      cellKey={locState.key}
                      focusKey={`day:${i}:location`}
                      ariaLabel={`${dayName} job number and site`}
                      maxLength={180}
                      value={row.location}
                      onFocusEdit={() => handleDayFieldFocus(i, 'location')}
                      onBlurEdit={handleFieldBlur}
                      onChange={(val) => updateDayField(i, 'location', val)}
                      boxStyle={{
                        left: pctX(COLS[5] + 0.5),
                        top: topCss,
                        width: pctW(COLS[6] - COLS[5] + 1.5),
                        height: heightCss,
                      }}
                      textStyle={{
                        ...inkStyle,
                        fontSize: `${locationFontPx}px`,
                        lineHeight: 1.22,
                      }}
                      boxClassName="bg-transparent hover:bg-sky-500/[0.06] transition-colors px-[2px] py-0.5"
                      textClassName="font-normal tracking-[-0.015em]"
                      isMissing={
                        isCellHighlightedMissing(`day:${i}:location`) ||
                        (pendingClearTarget?.dayIndex === i &&
                          pendingClearTarget?.field === 'location')
                      }
                      isDragSource={locState.isSource}
                      isDragTarget={locState.isTarget}
                      dragPreviewText={dragFill?.sourceValue ?? null}
                      onCellPointerDown={(e) =>
                        handleCellLongPressStart(i, 'location', row.location, e)
                      }
                      shouldAllowClickFocus={shouldAllowClickFocus}
                      caretAtEndOnFocus
                    />

                    {/* Morning Work (07:00-13:00) */}
                    <CenteredPaperTextarea
                      cellKey={amState.key}
                      focusKey={`day:${i}:amWork`}
                      ariaLabel={`${dayName} morning work`}
                      maxLength={350}
                      value={row.amWork}
                      onFocusEdit={() => handleDayFieldFocus(i, 'amWork')}
                      onBlurEdit={handleFieldBlur}
                      onChange={(val) => updateDayField(i, 'amWork', val)}
                      boxStyle={{
                        left: pctX(COLS[6]),
                        top: topCss,
                        width: pctW(COLS[7] - COLS[6]),
                        height: heightCss,
                      }}
                      textStyle={{
                        ...inkStyle,
                        fontSize: `${workFontPx}px`,
                        lineHeight: 1.22,
                      }}
                      boxClassName="bg-transparent hover:bg-sky-500/[0.06] transition-colors px-1 py-0.5"
                      textClassName="font-normal"
                      isMissing={
                        isCellHighlightedMissing(`day:${i}:amWork`) ||
                        (pendingClearTarget?.dayIndex === i &&
                          pendingClearTarget?.field === 'amWork')
                      }
                      isDragSource={amState.isSource}
                      isDragTarget={amState.isTarget}
                      dragPreviewText={dragFill?.sourceValue ?? null}
                      onCellPointerDown={(e) =>
                        handleCellLongPressStart(i, 'amWork', row.amWork, e)
                      }
                      shouldAllowClickFocus={shouldAllowClickFocus}
                      caretAtEndOnFocus
                    />

                    {/* Afternoon Work (13:00-19:00) */}
                    <CenteredPaperTextarea
                      cellKey={pmState.key}
                      focusKey={`day:${i}:pmWork`}
                      ariaLabel={`${dayName} afternoon work`}
                      maxLength={350}
                      value={row.pmWork}
                      onFocusEdit={() => handleDayFieldFocus(i, 'pmWork')}
                      onBlurEdit={handleFieldBlur}
                      onChange={(val) => updateDayField(i, 'pmWork', val)}
                      boxStyle={{
                        left: pctX(COLS[7]),
                        top: topCss,
                        width: pctW(COLS[8] - COLS[7]),
                        height: heightCss,
                      }}
                      textStyle={{
                        ...inkStyle,
                        fontSize: `${workFontPx}px`,
                        lineHeight: 1.22,
                      }}
                      boxClassName="bg-transparent hover:bg-sky-500/[0.06] transition-colors px-1 py-0.5"
                      textClassName="font-normal"
                      isMissing={
                        isCellHighlightedMissing(`day:${i}:pmWork`) ||
                        (pendingClearTarget?.dayIndex === i &&
                          pendingClearTarget?.field === 'pmWork')
                      }
                      isDragSource={pmState.isSource}
                      isDragTarget={pmState.isTarget}
                      dragPreviewText={dragFill?.sourceValue ?? null}
                      onCellPointerDown={(e) =>
                        handleCellLongPressStart(i, 'pmWork', row.pmWork, e)
                      }
                      shouldAllowClickFocus={shouldAllowClickFocus}
                      caretAtEndOnFocus
                    />
                  </React.Fragment>
                );
              })}

              {/* Totals Row: Total Lodge & Total Hours */}
              <input
                type="text"
                data-paper-sheet-field="totalLodge"
                inputMode="decimal"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Total lodge"
                maxLength={10}
                value={sheet.totalLodge}
                onFocus={(e) => {
                  if (!shouldAllowClickFocus()) {
                    e.currentTarget.blur();
                    return;
                  }
                  moveCaretToEnd(e.currentTarget);
                  handleFieldFocus();
                }}
                onClick={(e) => moveCaretToEnd(e.currentTarget)}
                onBlur={() => {
                  handleFieldBlur();
                  const formatted = formatLodgeOnBlur(sheetRef.current.totalLodge);
                  if (formatted !== sheetRef.current.totalLodge) {
                    const nextSheet = { ...sheetRef.current, totalLodge: formatted };
                    setSheet(nextSheet);
                    savePaperAppSheet(nextSheet);
                  }
                }}
                onChange={(e) =>
                  commitTypingChange({
                    ...sheet,
                    totalLodge: sanitizeLodgeTyping(e.target.value),
                  })
                }
                placeholder={totals.autoLodge}
                style={{
                  ...inkStyle,
                  left: pctX(COLS[3]),
                  top: pctY(123),
                  width: pctW(COLS[4] - COLS[3]),
                  height: pctH(21),
                }}
                className={`absolute px-1 text-center tabular-nums font-bold ${
                  sheet.inkColor === 'blue'
                    ? 'placeholder:text-[#173b8f]/85'
                    : 'placeholder:text-zinc-900/85'
                } ${cellHighlightClass}`}
              />
              <input
                type="text"
                data-paper-sheet-field="totalHours"
                inputMode="text"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Total hours"
                maxLength={12}
                value={sheet.totalHours}
                onFocus={(e) => {
                  if (!shouldAllowClickFocus()) {
                    e.currentTarget.blur();
                    return;
                  }
                  moveCaretToEnd(e.currentTarget);
                  handleFieldFocus();
                }}
                onClick={(e) => moveCaretToEnd(e.currentTarget)}
                onBlur={handleFieldBlur}
                onChange={(e) =>
                  commitTypingChange({
                    ...sheet,
                    totalHours: sanitizeHoursTyping(e.target.value),
                  })
                }
                placeholder={totals.autoHours}
                style={{
                  ...inkStyle,
                  fontSize:
                    (sheet.totalHours.trim() || totals.autoHours).length >= 6
                      ? `${Math.max(4.8, Number((baseFontPx * 0.82).toFixed(2)))}px`
                      : inkStyle.fontSize,
                  left: pctX(COLS[4]),
                  top: pctY(123),
                  width: pctW(COLS[5] - COLS[4]),
                  height: pctH(21),
                }}
                className={`absolute ${
                  (sheet.totalHours.trim() || totals.autoHours).length >= 6 ? 'px-0.5' : 'px-1'
                } text-center tabular-nums font-bold ${
                  sheet.inkColor === 'blue'
                    ? 'placeholder:text-[#173b8f]/85'
                    : 'placeholder:text-zinc-900/85'
                } ${cellHighlightClass}`}
              />
            </div>
          </div>
        )}
      </div>
      )}

      {/* Floating Quick Time Picker above mobile keyboard in Sheet mode */}
      {viewMode === 'sheet' && activeSheetTimeField && (
        <PaperTimeQuickBar
          dayIndex={activeSheetTimeField.dayIndex}
          field={activeSheetTimeField.field}
          currentValue={
            sheet.days[activeSheetTimeField.dayIndex]?.[activeSheetTimeField.field] ?? ''
          }
          onSelectTime={(val) =>
            handleQuickTimePick(activeSheetTimeField.dayIndex, activeSheetTimeField.field, val)
          }
          onClear={() =>
            handleQuickTimePick(activeSheetTimeField.dayIndex, activeSheetTimeField.field, '')
          }
          onDone={() => {
            if (document.activeElement instanceof HTMLElement) {
              document.activeElement.blur();
            }
            setActiveSheetTimeField(null);
          }}
        />
      )}

      {/* 5-Button One-Handed Ergonomic Bottom Bar */}
      <PaperBottomBar
        sheet={sheet}
        activeMenu={activeMenu}
        onSetActiveMenu={handleBottomSetActiveMenu}
        undoCount={undoCount}
        redoCount={redoCount}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onUpdateSheet={commitSheetWithHistory}
        onClearDaysOnly={handleClearDaysOnly}
        onClearJobsOnly={handleClearJobsOnly}
        onClearSignature={handleClearSignature}
        onClearAll={handleClearAll}
        toolsOpen={toolsOpen}
        sitesOpen={toolsOpen && toolsOpenedFrom === 'week'}
        onOpenTools={handleBottomOpenTools}
        onOpenWorks={handleBottomOpenWorks}
        onOpenSites={handleBottomOpenSites}
        zoomPercent={zoomPercent}
        onToggleZoom={handleBottomToggleZoom}
        onResetZoom={handleBottomResetZoom}
        pdfBusy={pdfBusy}
        missingCount={missingItems.length}
        checkOpen={checkOpen}
        onOpenCheck={handleBottomOpenCheck}
        onPdfAction={handlePdfAction}
        weeksHistory={weeksHistory}
        onLoadSavedWeek={handleLoadSavedWeek}
        onCopySavedWeekToCurrent={handleCopySavedWeekToCurrent}
        onSaveCurrentWeekSnapshot={handleSaveCurrentWeekSnapshot}
        onDeleteSavedWeek={handleDeleteSavedWeek}
      />

      {/* Lazy-mounted heavy modals so initial render & cell typing stay fast */}
      <Suspense fallback={null}>
        {toolsOpen && (
          <PaperToolsSheet
            open={toolsOpen}
            sheet={sheet}
            initialTab={toolsInitialTab}
            openSeq={toolsOpenSeq}
            initialFocus={toolsInitialFocus}
            onClose={() => setToolsOpen(false)}
            onUpdateSheet={commitSheetWithHistory}
            isDarkTheme={isDarkTheme}
            onToggleTheme={() => setThemeMode(isDarkTheme ? 'light' : 'dark')}
            onOpenAbout={() => setAboutOpen(true)}
          />
        )}

        {signatureOpen && (
          <PaperSignatureDialog
            open={signatureOpen}
            initialSignature={sheet.signature}
            inkColor={sheet.inkColor}
            onClose={() => setSignatureOpen(false)}
            onSave={(sig) => commitSheetWithHistory({ ...sheet, signature: sig })}
          />
        )}

        {checkOpen && (
          <PaperCheckModal
            open={checkOpen}
            missing={missingItems}
            completionPercent={completion.percent}
            hoursDisplay={headerHoursDisplay}
            lodgeDisplay={headerLodgeDisplay}
            highlightsVisible={showMissingHighlights}
            onClose={() => setCheckOpen(false)}
            onJumpToMissing={handleJumpToMissing}
            onToggleHighlights={() => setShowMissingHighlights((v) => !v)}
            onOpenPreview={() => void handlePdfAction('preview')}
            onShare={() => void handlePdfAction('send')}
          />
        )}

        {previewOpen && (
          <PaperPdfPreviewModal
            open={previewOpen}
            pdfBlob={previewBlob}
            filename={previewFilename}
            missingItems={missingItems}
            onClose={() => setPreviewOpen(false)}
            onOpenCheck={() => {
              setShowMissingHighlights(true);
              setCheckOpen(true);
            }}
            onSend={() => void handlePdfAction('send')}
            onSave={() => void handlePdfAction('save')}
            onPrint={() => void handlePdfAction('print')}
          />
        )}
      </Suspense>

      {/* Minimal Yes / No Clear Popover anchored right next to the target cell */}
      {pendingClearTarget && (() => {
        const popW = 152;
        const popH = 76;
        const vw = typeof window !== 'undefined' ? window.innerWidth : 360;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 640;
        const r = pendingClearTarget.anchorRect;
        const left = r
          ? Math.min(vw - popW - 10, Math.max(10, Math.round(r.left + r.width / 2 - popW / 2)))
          : Math.round((vw - popW) / 2);
        const preferAbove = r ? r.top - popH - 8 >= 12 : false;
        const top = r
          ? preferAbove
            ? Math.round(r.top - popH - 8)
            : Math.min(vh - popH - 68, Math.max(12, Math.round(r.bottom + 8)))
          : Math.round((vh - popH) / 2);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Clear cell?"
            className="fixed inset-0 z-[72] bg-slate-950/20"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPendingClearTarget(null);
            }}
          >
            <div
              style={{ left: `${left}px`, top: `${top}px`, width: `${popW}px` }}
              className="fixed rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-2 space-y-2"
            >
              <div className="flex items-center justify-center gap-1.5">
                <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                <span className="text-xs font-extrabold text-slate-900 dark:text-slate-50">
                  Clear?
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingClearTarget(null)}
                  className="min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  No
                </button>
                <button
                  type="button"
                  onClick={() => executeClearTarget(pendingClearTarget)}
                  className="min-h-[36px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                >
                  Yes
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Monday-only Week Commencing Picker Modal (Safari-safe) */}
      {weekPickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Select Week Commencing Monday"
          className="fixed inset-0 z-[72] flex items-start justify-center pt-[calc(3.25rem+env(safe-area-inset-top,0px))] sm:pt-14 px-3 sm:px-4 pb-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWeekPickerOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-4 space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
                  Week Commencing
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Mondays only · current week or up to 3 weeks back
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWeekPickerOpen(false)}
                aria-label="Close week picker"
                className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <MondayWeekStepper
              weekCommencing={sheet.weekCommencing}
              onSelectMonday={(formatted) =>
                commitSheetWithHistory({ ...sheet, weekCommencing: formatted })
              }
              onConfirmCenter={() => setWeekPickerOpen(false)}
            />

            <div className="flex items-center gap-2">
              {sheet.weekCommencing.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    commitSheetWithHistory({ ...sheet, weekCommencing: '' });
                    setWeekPickerOpen(false);
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-xs font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setWeekPickerOpen(false)}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Guide & Phone Install Info Modal */}
      <Suspense fallback={null}>
        {aboutOpen && (
          <PaperAboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
        )}
      </Suspense>

      {/* Denzel Single-Button Voice & Type Assistant */}
      <PaperDenzelAssistant
        visible={
          !isFullScreen &&
          !aboutOpen &&
          !signatureOpen &&
          !toolsOpen &&
          !checkOpen &&
          !previewOpen &&
          !weekPickerOpen &&
          !activeMenu &&
          !isSheetInputFocused
        }
        sheet={sheet}
        lastSavedWeek={weeksHistory[0]?.sheet ?? null}
        weeksHistory={weeksHistory}
        undoCount={undoCount}
        sheetStatus={assistantSheetStatus}
        onUpdateSheet={handleAssistantUpdateSheet}
        onAiPatchedFields={recordAiPatchedFields}
        onUndo={handleUndo}
        onOpenCheck={handleAssistantOpenCheck}
        onSharePdf={handleAssistantSharePdf}
        onPreviewPdf={handleAssistantPreviewPdf}
        onOpenSignature={handleAssistantOpenSignature}
        onOpenBrain={handleAssistantOpenBrain}
        onOpenTools={handleAssistantOpenTools}
        onSaveWeek={handleSaveCurrentWeekSnapshot}
        onClearDaysOnly={handleClearDaysOnly}
        onClearJobsOnly={handleClearJobsOnly}
        onClearSignature={handleClearSignature}
        onClearAll={handleClearAll}
        onLoadSavedWeekIndex={handleAssistantLoadSavedWeekByIndex}
      />
    </div>
  );
};
