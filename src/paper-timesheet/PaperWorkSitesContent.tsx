import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_PAPER_SITE_PRESETS,
  DEFAULT_PAPER_WORK_CATEGORIES,
  DEFAULT_PAPER_WORK_PRESETS,
  PAPER_MAIN_CLIENTS,
  PAPER_SHORT_DAYS,
  UK_CITY_SUGGESTIONS,
  buildFormattedSiteValue,
  findNextMissingPaperWorkSlot,
  loadPaperSitePresets,
  loadPaperWeeksHistory,
  loadPaperWorkCategories,
  normalizeSiteLocation,
  parseSiteValue,
  savePaperSitePresets,
  savePaperWorkCategories,
} from './storage';
import type { PaperSheetData, PaperWorkCategory } from './types';

export type WorkSitesTab = 'work' | 'sites';
export type WorkSlot = 'amWork' | 'pmWork';

interface PaperWorkSitesContentProps {
  open: boolean;
  tab: WorkSitesTab;
  sheet: PaperSheetData;
  selectedDay: number;
  onSelectDay: (dayIndex: number) => void;
  workSlot: WorkSlot;
  onSelectWorkSlot: (slot: WorkSlot) => void;
  onUpdateSheet: (next: PaperSheetData) => void;
  onClose: () => void;
}

export const PaperWorkSitesContent: React.FC<PaperWorkSitesContentProps> = ({
  open,
  tab,
  sheet,
  selectedDay,
  onSelectDay,
  workSlot,
  onSelectWorkSlot,
  onUpdateSheet,
  onClose,
}) => {
  const [workCategories, setWorkCategories] = useState<PaperWorkCategory[]>(() =>
    loadPaperWorkCategories()
  );
  const [expandedCategoryId, setExpandedCategoryId] = useState<string | null>(null);
  const [sitePresets, setSitePresets] = useState<string[]>(() => loadPaperSitePresets());
  const [newText, setNewText] = useState('');
  const [siteStore, setSiteStore] = useState('');
  const [siteCity, setSiteCity] = useState('');
  const [siteJobNo, setSiteJobNo] = useState('');
  const [filterText, setFilterText] = useState('');
  const [pendingSiteOverwrite, setPendingSiteOverwrite] = useState<{
    site: string;
    monToFri: boolean;
    conflicts: Array<{ dayLabel: string; existing: string }>;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setPendingSiteOverwrite(null);
      return;
    }
    setWorkCategories(loadPaperWorkCategories());
    setExpandedCategoryId(null);
    setSitePresets(loadPaperSitePresets());
    setNewText('');
    setSiteStore('');
    setSiteCity('');
    setSiteJobNo('');
    setFilterText('');
    setPendingSiteOverwrite(null);
  }, [open]);

  useEffect(() => {
    setFilterText('');
    setPendingSiteOverwrite(null);
  }, [tab]);

  const builtSiteText = useMemo(
    () => buildFormattedSiteValue(siteStore, siteCity, siteJobNo),
    [siteStore, siteCity, siteJobNo]
  );

  const allWorkItems = useMemo(
    () => workCategories.flatMap((c) => c.items),
    [workCategories]
  );

  const sheetSuggestions = useMemo(() => {
    if (!open) return [];
    const existing = new Set(
      (tab === 'work' ? allWorkItems : sitePresets).map((x) => x.toLowerCase())
    );
    const seen = new Set<string>();
    const out: string[] = [];

    const pushCandidate = (val: string) => {
      const trimmed = val.trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (existing.has(key) || seen.has(key)) return;
      seen.add(key);
      out.push(trimmed);
    };

    sheet.days.forEach((row) => {
      if (tab === 'work') {
        pushCandidate(row.amWork);
        pushCandidate(row.pmWork);
      } else {
        pushCandidate(row.location);
      }
    });

    if (out.length < 4 && tab === 'sites') {
      const history = loadPaperWeeksHistory();
      for (const w of history.slice(0, 6)) {
        for (const row of w.sheet.days) {
          pushCandidate(row.location);
          if (out.length >= 6) break;
        }
        if (out.length >= 6) break;
      }
    }

    return out.slice(0, 6);
  }, [open, tab, sheet, allWorkItems, sitePresets]);

  const filteredSites = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return sitePresets;
    return sitePresets.filter((item) => item.toLowerCase().includes(q));
  }, [sitePresets, filterText]);

  const saveCategories = (next: PaperWorkCategory[]) => {
    const cleaned = next.filter((c) => c.items.length > 0);
    setWorkCategories(cleaned);
    savePaperWorkCategories(cleaned);
  };

  const saveSiteList = (next: string[]) => {
    setSitePresets(next);
    savePaperSitePresets(next);
  };

  const handleAddPreset = (rawValue: string) => {
    const trimmed =
      tab === 'work'
        ? rawValue.trim().slice(0, 350)
        : normalizeSiteLocation(rawValue).slice(0, 180);
    if (!trimmed) return;
    const list = tab === 'work' ? allWorkItems : sitePresets;
    const exists = list.some((x) => x.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      return;
    }
    if (tab === 'work') {
      const customIdx = workCategories.findIndex((c) => c.id === 'saved-custom');
      let next: PaperWorkCategory[];
      if (customIdx >= 0) {
        next = workCategories.map((c, idx) =>
          idx === customIdx ? { ...c, items: [trimmed, ...c.items] } : c
        );
      } else {
        next = [
          { id: 'saved-custom', title: 'Saved custom work', items: [trimmed] },
          ...workCategories,
        ];
      }
      saveCategories(next);
      setExpandedCategoryId('saved-custom');
      setNewText('');
    } else {
      saveSiteList([trimmed, ...sitePresets]);
      setSiteStore('');
      setSiteCity('');
      setSiteJobNo('');
    }
  };

  const handleDeleteWorkItem = (categoryId: string, item: string) => {
    const next = workCategories.map((cat) =>
      cat.id === categoryId ? { ...cat, items: cat.items.filter((x) => x !== item) } : cat
    );
    saveCategories(next);
  };

  const handleDeleteSite = (item: string) => {
    saveSiteList(sitePresets.filter((x) => x !== item));
  };

  const handleRestoreDefaults = () => {
    if (tab === 'work') {
      const existingById = new Map(workCategories.map((c) => [c.id, c]));
      const customCategory = existingById.get('saved-custom');
      const restoredDefaults = DEFAULT_PAPER_WORK_CATEGORIES.map((def) => {
        const current = existingById.get(def.id);
        if (!current) return { ...def, items: [...def.items] };
        const seen = new Set(current.items.map((x) => x.toLowerCase()));
        const mergedItems = [...current.items];
        for (const item of def.items) {
          if (!seen.has(item.toLowerCase())) mergedItems.push(item);
        }
        return { ...def, items: mergedItems };
      });
      const next = customCategory ? [customCategory, ...restoredDefaults] : restoredDefaults;
      saveCategories(next);
    } else {
      const merged = [...sitePresets];
      const existing = new Set(merged.map((x) => x.toLowerCase()));
      for (const def of DEFAULT_PAPER_SITE_PRESETS) {
        if (!existing.has(def.toLowerCase())) merged.push(def);
      }
      saveSiteList(merged);
    }
  };

  const handleApplyWork = (text: string) => {
    const days = sheet.days.map((row, idx) =>
      idx === selectedDay ? { ...row, [workSlot]: text } : row
    );
    onUpdateSheet({ ...sheet, days });

    const nextMissing = findNextMissingPaperWorkSlot(days, {
      dayIndex: selectedDay,
      workSlot,
    });
    if (nextMissing) {
      onSelectDay(nextMissing.dayIndex);
      onSelectWorkSlot(nextMissing.workSlot);
    } else {
      onClose();
    }
  };

  const commitApplySite = (text: string, monToFri: boolean) => {
    const days = sheet.days.map((row, idx) => {
      if (monToFri) {
        return idx < 5 ? { ...row, location: text } : row;
      }
      return idx === selectedDay ? { ...row, location: text } : row;
    });
    setPendingSiteOverwrite(null);
    onUpdateSheet({ ...sheet, days });
    onClose();
  };

  const handleApplySite = (text: string, monToFri = false) => {
    const targetIndices = monToFri ? [0, 1, 2, 3, 4] : [selectedDay];
    const targetValue = text.trim();
    const conflicts: Array<{ dayLabel: string; existing: string }> = [];

    for (const idx of targetIndices) {
      const existing = sheet.days[idx]?.location.trim() ?? '';
      if (existing && existing !== targetValue) {
        conflicts.push({
          dayLabel: PAPER_SHORT_DAYS[idx] ?? `Day ${idx + 1}`,
          existing,
        });
      }
    }

    if (conflicts.length > 0) {
      setPendingSiteOverwrite({ site: text, monToFri, conflicts });
      return;
    }

    commitApplySite(text, monToFri);
  };

  const isSearching = filterText.trim().length > 0;

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Target Day + AM/PM Strip */}
      <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/35 space-y-1.5 shrink-0">
        <div className="grid grid-cols-7 gap-1">
          {PAPER_SHORT_DAYS.map((shortDay, idx) => {
            const active = selectedDay === idx;
            const row = sheet.days[idx];
            const hasActivity = Boolean(
              row &&
                (row.start.trim() ||
                  row.finish.trim() ||
                  row.lodge.trim() ||
                  row.hours.trim() ||
                  row.location.trim() ||
                  row.amWork.trim() ||
                  row.pmWork.trim())
            );
            const dayNeedsWork =
              tab === 'work' &&
              (idx < 5 || hasActivity) &&
              Boolean(!row?.amWork.trim() || !row?.pmWork.trim());
            const dayWorkDone =
              tab === 'work' &&
              (idx < 5 || hasActivity) &&
              Boolean(row?.amWork.trim() && row?.pmWork.trim());

            return (
              <button
                key={shortDay}
                type="button"
                onClick={() => onSelectDay(idx)}
                className={`min-h-[30px] px-1 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#162d4b] text-white dark:bg-amber-500 dark:text-slate-950 shadow-xs'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <span>{shortDay}</span>
                {dayNeedsWork ? (
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      active ? 'bg-amber-300 dark:bg-slate-950' : 'bg-amber-500'
                    }`}
                  />
                ) : dayWorkDone ? (
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      active ? 'bg-emerald-300 dark:bg-emerald-900' : 'bg-emerald-500'
                    }`}
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        {tab === 'work' && (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onSelectWorkSlot('amWork')}
              className={`min-h-[30px] px-2 rounded-lg text-[11px] font-bold cursor-pointer transition-colors truncate flex items-center justify-center gap-1.5 ${
                workSlot === 'amWork'
                  ? 'bg-sky-600 text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  sheet.days[selectedDay]?.amWork.trim()
                    ? workSlot === 'amWork'
                      ? 'bg-emerald-300'
                      : 'bg-emerald-500'
                    : workSlot === 'amWork'
                      ? 'bg-amber-300'
                      : 'bg-amber-500'
                }`}
              />
              <span className="truncate">
                Morning (AM){sheet.days[selectedDay]?.amWork.trim() ? ' · filled' : ' · empty'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectWorkSlot('pmWork')}
              className={`min-h-[30px] px-2 rounded-lg text-[11px] font-bold cursor-pointer transition-colors truncate flex items-center justify-center gap-1.5 ${
                workSlot === 'pmWork'
                  ? 'bg-sky-600 text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  sheet.days[selectedDay]?.pmWork.trim()
                    ? workSlot === 'pmWork'
                      ? 'bg-emerald-300'
                      : 'bg-emerald-500'
                    : workSlot === 'pmWork'
                      ? 'bg-amber-300'
                      : 'bg-amber-500'
                }`}
              />
              <span className="truncate">
                Afternoon (PM){sheet.days[selectedDay]?.pmWork.trim() ? ' · filled' : ' · empty'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Add / Save new + Filter */}
      <div className="px-3.5 pt-2 pb-2 border-b border-slate-100 dark:border-slate-800 space-y-1.5 shrink-0">
        {tab === 'work' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAddPreset(newText);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              maxLength={350}
              placeholder="Type new work task to save…"
              aria-label="New work task"
              className="flex-1 min-w-0 min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={!newText.trim()}
              className="min-h-[36px] px-3 rounded-xl bg-[#162d4b] hover:bg-[#1e3d66] disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
          </form>
        ) : (
          <div className="space-y-1.5">
            <div className="grid grid-cols-3 gap-1.5">
              {PAPER_MAIN_CLIENTS.map((client) => {
                const active = siteStore.trim().toLowerCase() === client.toLowerCase();
                return (
                  <button
                    key={client}
                    type="button"
                    onClick={() => setSiteStore(active ? '' : client)}
                    className={`min-h-[30px] px-2 rounded-lg border text-xs font-extrabold cursor-pointer transition-colors ${
                      active
                        ? 'border-[#162d4b] bg-[#162d4b] text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {client}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-12 gap-1.5">
              <input
                type="text"
                value={siteStore}
                onChange={(e) => setSiteStore(e.target.value)}
                maxLength={60}
                placeholder="Store"
                aria-label="Store or client name"
                className="col-span-4 min-w-0 min-h-[34px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                list="paper-uk-cities"
                value={siteCity}
                onChange={(e) => setSiteCity(e.target.value)}
                maxLength={60}
                placeholder="UK city (Hull…)"
                aria-label="UK city or town"
                className="col-span-5 min-w-0 min-h-[34px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                inputMode="numeric"
                value={siteJobNo}
                onChange={(e) => setSiteJobNo(e.target.value.replace(/\D/g, '').slice(0, 6))}
                maxLength={6}
                placeholder="Job 5620"
                aria-label="4-digit job number"
                className="col-span-3 min-w-0 min-h-[34px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100"
              />
              <datalist id="paper-uk-cities">
                {UK_CITY_SUGGESTIONS.map((city) => (
                  <option key={city} value={city} />
                ))}
              </datalist>
            </div>

            {builtSiteText && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/85 dark:bg-slate-800/60 p-1.5 flex items-center justify-between gap-1.5">
                <div className="min-w-0 flex-1 px-1 text-[11px] font-bold leading-tight text-slate-900 dark:text-slate-100 whitespace-pre-line break-words">
                  {builtSiteText}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleAddPreset(builtSiteText)}
                    className="min-h-[30px] px-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplySite(builtSiteText, false)}
                    className="min-h-[30px] px-2 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] text-white text-[11px] font-bold cursor-pointer"
                  >
                    {PAPER_SHORT_DAYS[selectedDay]}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplySite(builtSiteText, true)}
                    className="min-h-[30px] px-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Mon–Fri
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {sheetSuggestions.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide shrink-0">
              Save from sheet:
            </span>
            {sheetSuggestions.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => handleAddPreset(item)}
                className="min-h-[26px] max-w-[180px] px-2 rounded-lg border border-dashed border-sky-400/70 dark:border-sky-600/70 bg-sky-50/70 dark:bg-sky-950/30 hover:bg-sky-100 dark:hover:bg-sky-900/40 text-[11px] font-semibold text-sky-900 dark:text-sky-200 flex items-center gap-1 truncate cursor-pointer shrink-0"
              >
                <Plus className="w-3 h-3 shrink-0" />
                <span className="truncate">{item.replace(/\r?\n+/g, ' · ')}</span>
              </button>
            ))}
          </div>
        )}

        {tab === 'sites' && sitePresets.length > 6 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Search saved sites…"
              aria-label="Filter saved sites"
              className="w-full min-h-[32px] pl-8 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-800 dark:text-slate-100"
            />
            {filterText && (
              <button
                type="button"
                onClick={() => setFilterText('')}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        {tab === 'work' ? (
          workCategories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-5 text-center space-y-2">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Work list is empty.
              </p>
              <button
                type="button"
                onClick={handleRestoreDefaults}
                className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Load default work list</span>
              </button>
            </div>
          ) : (
            workCategories.map((cat) => {
              const isOpen = expandedCategoryId === cat.id;
              return (
                <div
                  key={cat.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCategoryId((prev) => (prev === cat.id ? null : cat.id))
                    }
                    aria-expanded={isOpen}
                    className="w-full min-h-[42px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                  >
                    <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                      {cat.title}
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        {cat.items.length}
                      </span>
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      )}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="border-t border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 p-1.5 space-y-1">
                      {cat.items.map((item) => (
                        <div
                          key={item}
                          className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/50 flex items-center gap-1 p-0.5"
                        >
                          <button
                            type="button"
                            onClick={() => handleApplyWork(item)}
                            className="flex-1 min-w-0 min-h-[36px] px-2.5 py-1.5 rounded-md text-left text-xs font-semibold text-slate-900 dark:text-slate-100 hover:bg-sky-50 dark:hover:bg-sky-950/40 active:bg-sky-100 transition-colors cursor-pointer"
                          >
                            {item}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWorkItem(cat.id, item)}
                            aria-label={`Delete ${item}`}
                            className="min-h-[34px] min-w-[34px] rounded-md flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : filteredSites.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-5 text-center space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isSearching
                ? 'No matching saved sites.'
                : 'No saved sites yet. Add a Job No & Site above.'}
            </p>
            {!isSearching && (
              <button
                type="button"
                onClick={handleRestoreDefaults}
                className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Load default sites</span>
              </button>
            )}
          </div>
        ) : (
          filteredSites.map((item) => (
            <div
              key={item}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/45 p-2 space-y-2"
            >
              <div className="flex items-start justify-between gap-2 pl-1">
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseSiteValue(item);
                    setSiteStore(parsed.store);
                    setSiteCity(parsed.city);
                    setSiteJobNo(parsed.jobNo);
                  }}
                  title="Tap to edit city or job number above"
                  className="flex-1 min-w-0 text-left text-xs sm:text-[13px] font-extrabold text-slate-900 dark:text-slate-100 leading-snug whitespace-pre-line break-words hover:text-[#162d4b] dark:hover:text-amber-400 cursor-pointer"
                >
                  {item}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSite(item)}
                  aria-label={`Delete ${item}`}
                  className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleApplySite(item, false)}
                  title={`Fill site for ${PAPER_SHORT_DAYS[selectedDay]}`}
                  className="min-h-[38px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-sky-50 hover:border-sky-300 dark:hover:bg-sky-950/40 dark:hover:border-sky-700 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1 cursor-pointer active:scale-[0.98] transition-all whitespace-nowrap"
                >
                  <span>Weekday</span>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    ({PAPER_SHORT_DAYS[selectedDay]})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleApplySite(item, true)}
                  title="Fill site across Monday to Friday"
                  className="min-h-[38px] px-2 rounded-lg border border-sky-200 dark:border-sky-800/80 bg-sky-50/90 dark:bg-sky-950/35 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-xs font-bold text-sky-900 dark:text-sky-200 flex items-center justify-center cursor-pointer active:scale-[0.98] transition-all whitespace-nowrap"
                >
                  Monday to Friday
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer */}
      <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0">
        {tab === 'work' ? (
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Restore all ({DEFAULT_PAPER_WORK_PRESETS.length})</span>
          </button>
        ) : (
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Choose Weekday ({PAPER_SHORT_DAYS[selectedDay]}) or Monday to Friday
          </span>
        )}
        <button
          type="button"
          onClick={onClose}
          className="min-h-[34px] px-4 rounded-xl bg-[#162d4b] hover:bg-[#1e3d66] text-white text-xs font-bold cursor-pointer ml-auto"
        >
          Done
        </button>
      </div>

      {/* Site Overwrite Confirmation Overlay */}
      {pendingSiteOverwrite && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Overwrite existing site"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingSiteOverwrite(null);
          }}
          className="absolute inset-0 z-20 bg-slate-950/45 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/70 shadow-2xl p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50 leading-tight">
                  Overwrite existing site?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                  Replace with{' '}
                  <span className="font-bold text-slate-900 dark:text-white whitespace-pre-line">
                    “{pendingSiteOverwrite.site}”
                  </span>
                  ?
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/75 dark:bg-amber-950/25 px-2.5 py-2 space-y-1 max-h-28 overflow-y-auto">
              {pendingSiteOverwrite.conflicts.map((c) => (
                <div
                  key={c.dayLabel}
                  className="text-xs flex items-baseline justify-between gap-2 text-amber-950 dark:text-amber-100"
                >
                  <span className="font-extrabold shrink-0">{c.dayLabel}:</span>
                  <span className="truncate font-medium opacity-90">
                    {c.existing.replace(/\r?\n+/g, ' · ')}
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingSiteOverwrite(null)}
                className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  commitApplySite(pendingSiteOverwrite.site, pendingSiteOverwrite.monToFri)
                }
                className="min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold cursor-pointer shadow-xs"
              >
                Overwrite
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
