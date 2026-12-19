import React, { useEffect, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  History,
  Loader2,
  MessageSquareOff,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  DENZEL_BRAIN_UPDATED_EVENT,
  type DenzelCommandLogItem,
  applyWeeklyTemplateToSheet,
  clearDenzelChatHistory,
  clearDenzelCommandLog,
  dispatchDenzelTextCommand,
  loadDenzelChatHistory,
  loadDenzelCommandLog,
  loadDenzelCorrections,
  loadDenzelMemoryList,
  loadDenzelWeeklyTemplates,
  recordDenzelCorrection,
  removeDenzelCommandLogItem,
  removeDenzelWeeklyTemplateById,
  saveDenzelCorrections,
  saveDenzelMemoryList,
} from './storage';
import {
  type DenzelPhoneVoiceOption,
  type DenzelSpeechPhase,
  type DenzelVoicePrefs,
  type DenzelVoiceStyle,
  getDenzelSpeechPhase,
  getDenzelVoicePrefs,
  listEnglishPhoneVoices,
  playDenzelSpeech,
  saveDenzelVoicePrefs,
  stopDenzelSpeech,
  subscribeDenzelSpeechPhase,
  unlockDenzelPlaybackAudio,
} from './denzelVoice';
import type { DenzelCorrection, DenzelWeeklyTemplate, PaperSheetData } from './types';

interface PaperDenzelBrainContentProps {
  open: boolean;
  sheet?: PaperSheetData;
  onUpdateSheet?: (next: PaperSheetData) => void;
  onCloseTools?: () => void;
}

export const PaperDenzelBrainContent: React.FC<PaperDenzelBrainContentProps> = ({
  open,
  sheet,
  onUpdateSheet,
  onCloseTools,
}) => {
  const [memory, setMemory] = useState<string[]>(() => loadDenzelMemoryList());
  const [corrections, setCorrections] = useState<DenzelCorrection[]>(() => loadDenzelCorrections());
  const [templates, setTemplates] = useState<DenzelWeeklyTemplate[]>(() =>
    loadDenzelWeeklyTemplates()
  );
  const [chatCount, setChatCount] = useState<number>(() => loadDenzelChatHistory().length);
  const [commandLog, setCommandLog] = useState<DenzelCommandLogItem[]>(() =>
    loadDenzelCommandLog()
  );
  const [historyFilter, setHistoryFilter] = useState('');

  const [newRule, setNewRule] = useState('');
  const [wrongInput, setWrongInput] = useState('');
  const [rightInput, setRightInput] = useState('');
  const [confirmApplyTplId, setConfirmApplyTplId] = useState<string | null>(null);
  const [applyFeedback, setApplyFeedback] = useState('');
  const [voiceHint, setVoiceHint] = useState('');
  const [speechPhase, setSpeechPhase] = useState<DenzelSpeechPhase>(() => getDenzelSpeechPhase());
  const [voicePrefs, setVoicePrefs] = useState<DenzelVoicePrefs>(() => getDenzelVoicePrefs());
  const [phoneVoices, setPhoneVoices] = useState<DenzelPhoneVoiceOption[]>(() =>
    listEnglishPhoneVoices()
  );

  useEffect(() => {
    setSpeechPhase(getDenzelSpeechPhase());
    return subscribeDenzelSpeechPhase(setSpeechPhase);
  }, []);

  useEffect(() => {
    if (!open || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const refresh = () => setPhoneVoices(listEnglishPhoneVoices());
    refresh();
    const synth = window.speechSynthesis;
    synth.addEventListener?.('voiceschanged', refresh);
    return () => {
      synth.removeEventListener?.('voiceschanged', refresh);
    };
  }, [open]);

  const updateVoicePrefs = (patch: Partial<DenzelVoicePrefs>) => {
    setVoicePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveDenzelVoicePrefs(next);
      return next;
    });
  };

  const syncFromStorage = () => {
    setMemory(loadDenzelMemoryList());
    setCorrections(loadDenzelCorrections());
    setTemplates(loadDenzelWeeklyTemplates());
    setChatCount(loadDenzelChatHistory().length);
    setCommandLog(loadDenzelCommandLog());
  };

  useEffect(() => {
    if (!open) return;
    syncFromStorage();
    setConfirmApplyTplId(null);
    setApplyFeedback('');
    window.addEventListener(DENZEL_BRAIN_UPDATED_EVENT, syncFromStorage);
    return () => window.removeEventListener(DENZEL_BRAIN_UPDATED_EVENT, syncFromStorage);
  }, [open]);

  const handleAddRule = () => {
    const clean = newRule.trim().slice(0, 180);
    if (!clean) return;
    const exists = memory.some((m) => m.toLowerCase() === clean.toLowerCase());
    if (!exists) {
      const next = [clean, ...memory].slice(0, 50);
      setMemory(next);
      saveDenzelMemoryList(next);
    }
    setNewRule('');
  };

  const handleDeleteRule = (idx: number) => {
    const next = memory.filter((_, i) => i !== idx);
    setMemory(next);
    saveDenzelMemoryList(next);
  };

  const handleAddCorrection = () => {
    const w = wrongInput.trim().slice(0, 160);
    const r = rightInput.trim().slice(0, 160);
    if (!w || !r) return;
    const next = recordDenzelCorrection(w, r, 'Manual');
    setCorrections(next);
    setWrongInput('');
    setRightInput('');
  };

  const handleDeleteCorrection = (id: string) => {
    const next = corrections.filter((c) => c.id !== id);
    setCorrections(next);
    saveDenzelCorrections(next);
  };

  const handleDeleteTemplate = (id: string) => {
    setTemplates(removeDenzelWeeklyTemplateById(id));
    if (confirmApplyTplId === id) setConfirmApplyTplId(null);
  };

  const executeApplyTemplate = (
    tpl: DenzelWeeklyTemplate,
    mode: 'empty-only' | 'replace'
  ) => {
    if (!sheet || !onUpdateSheet) return;
    const { nextSheet, appliedCount } = applyWeeklyTemplateToSheet(sheet, tpl, mode);
    setConfirmApplyTplId(null);
    if (appliedCount === 0) {
      setApplyFeedback(
        mode === 'empty-only'
          ? `${tpl.name}: all target days already have jobs.`
          : `${tpl.name}: week already matches this template.`
      );
      return;
    }
    onUpdateSheet(nextSheet);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(14);
    }
    onCloseTools?.();
  };

  const handlePressFillWeek = (tpl: DenzelWeeklyTemplate) => {
    if (!sheet || !onUpdateSheet) return;
    setApplyFeedback('');
    const hasExistingJobs = tpl.days.some((d) => {
      const row = sheet.days[d.dayIndex];
      return Boolean(row && (row.amWork.trim() || row.pmWork.trim()));
    });
    if (hasExistingJobs) {
      setConfirmApplyTplId((cur) => (cur === tpl.id ? null : tpl.id));
      return;
    }
    executeApplyTemplate(tpl, 'empty-only');
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3">
      {/* Header status + clear conversation context */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 px-3 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Brain className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
            <span>Denzel Self-Learning Brain</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {commandLog.length} history · {templates.length} templates · {corrections.length} fixes · {memory.length} rules
          </p>
        </div>
        {chatCount > 0 && (
          <button
            type="button"
            onClick={() => {
              clearDenzelChatHistory();
              setChatCount(0);
            }}
            className="min-h-[30px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <MessageSquareOff className="w-3 h-3" />
            <span>Reset chat</span>
          </button>
        )}
      </div>

      {/* Denzel Voice (Phone voice, Listen-only on tap) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/40 px-3 py-2 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white">
              Denzel Voice
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Phone voice · plays only when you tap Listen
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (speechPhase === 'speaking') {
                stopDenzelSpeech();
                return;
              }
              if (speechPhase === 'loading') {
                return;
              }
              setVoiceHint('');
              unlockDenzelPlaybackAudio();
              void playDenzelSpeech("Alright bab! Denzel's on the line, proper sorted!").then(
                (res) => {
                  if (!res.ok) {
                    if (res.reason === 'unsupported') {
                      setVoiceHint('Phone voice is not supported in this browser.');
                    } else if (res.reason === 'blocked_iframe') {
                      setVoiceHint(
                        'Phone voice is blocked inside preview frame — open timesheet.ilgo.fun directly.'
                      );
                    } else if (res.reason === 'tts_error') {
                      setVoiceHint(
                        'Phone voice stayed silent — check phone Silent switch and media volume.'
                      );
                    }
                  }
                }
              );
            }}
            aria-busy={speechPhase === 'loading'}
            className={`min-h-[32px] px-3 rounded-lg text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 active:scale-95 transition-all select-none ${
              speechPhase === 'speaking'
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : speechPhase === 'loading'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-[#162d4b] hover:bg-[#1e3d66] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950'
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
        </div>
        {voiceHint && (
          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            {voiceHint}
          </p>
        )}
        <div className="pt-1.5 border-t border-slate-100 dark:border-slate-700/70 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <label htmlFor="denzel-voice-select" className="text-[10px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
              Voice
            </label>
            <select
              id="denzel-voice-select"
              value={voicePrefs.voiceURI}
              onChange={(e) => updateVoicePrefs({ voiceURI: e.target.value })}
              className="flex-1 min-w-0 min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-base sm:text-[11px] font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="">Auto (Best UK Male)</option>
              {phoneVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'cheerful', label: 'Cheerful' },
                { id: 'normal', label: 'Normal' },
                { id: 'calm', label: 'Calm' },
              ] as Array<{ id: DenzelVoiceStyle; label: string }>
            ).map((opt) => {
              const active = voicePrefs.style === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateVoicePrefs({ style: opt.id })}
                  className={`min-h-[32px] rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#162d4b] dark:bg-amber-500 text-white dark:text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Section 0: Quick Commands & Re-playable Command History */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
            <span>Command History &amp; Quick Run</span>
          </h3>
          {commandLog.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearDenzelCommandLog();
                setCommandLog([]);
                setHistoryFilter('');
              }}
              className="text-[10px] font-bold text-slate-400 hover:text-rose-600 cursor-pointer"
            >
              Clear history
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1">
          {[
            'Standard week',
            'Long week',
            'Weekend off',
            'Check',
            'Preview PDF',
          ].map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => {
                onCloseTools?.();
                dispatchDenzelTextCommand(cmd);
              }}
              className="min-h-[30px] px-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {cmd}
            </button>
          ))}
        </div>

        {commandLog.length > 4 && (
          <input
            type="search"
            value={historyFilter}
            onChange={(e) => setHistoryFilter(e.target.value)}
            placeholder="Filter past commands..."
            aria-label="Filter past commands"
            className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-xs font-medium"
          />
        )}

        {commandLog.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 px-3 py-2">
            Voice and typed Denzel commands are saved here so you can replay any command in one tap.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
            {commandLog
              .filter((item) => {
                const q = historyFilter.trim().toLowerCase();
                if (!q) return true;
                return (
                  item.command.toLowerCase().includes(q) ||
                  item.reply.toLowerCase().includes(q) ||
                  (item.summary?.toLowerCase().includes(q) ?? false)
                );
              })
              .map((item) => {
                const when = new Date(item.timestamp).toLocaleString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const sourceLabel =
                  item.source === 'voice'
                    ? 'Voice'
                    : item.source === 'local'
                      ? 'Instant'
                      : 'Typed';
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 px-2.5 py-2 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400">
                          <span className="uppercase tracking-wider text-[#162d4b] dark:text-amber-400">
                            {sourceLabel}
                          </span>
                          <span>·</span>
                          <span>{when}</span>
                        </div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug break-words">
                          &ldquo;{item.command}&rdquo;
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onCloseTools?.();
                            dispatchDenzelTextCommand(item.command);
                          }}
                          title="Run command again"
                          aria-label={`Run "${item.command}" again`}
                          className="min-h-[30px] px-2 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-2.5 h-2.5 fill-current" />
                          <span>Run</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCommandLog(removeDenzelCommandLogItem(item.id))}
                          aria-label="Delete history item"
                          className="min-h-[30px] min-w-[26px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    {(item.reply || item.summary) && (
                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-500 dark:text-slate-300">
                        <span className="truncate">
                          {item.summary ? `${item.summary} — ` : ''}
                          {item.reply}
                        </span>
                        {item.reply && (
                          <button
                            type="button"
                            onClick={() => {
                              unlockDenzelPlaybackAudio();
                              void playDenzelSpeech(item.reply);
                            }}
                            title="Listen to reply"
                            aria-label="Listen to Denzel reply"
                            className="min-h-[24px] min-w-[24px] rounded flex items-center justify-center text-slate-400 hover:text-[#162d4b] dark:hover:text-amber-400 cursor-pointer shrink-0"
                          >
                            <Volume2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </section>

      {/* Section 1: Confirmed Weekly Work Templates (Saved strictly on Send PDF) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Weekly Work Templates</span>
          </h3>
          <span className="text-[10px] font-semibold text-slate-400">1-tap offline fill</span>
        </div>

        {applyFeedback && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
            {applyFeedback}
          </div>
        )}

        {templates.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 px-3 py-2">
            Full weekly AM &amp; PM work layouts are saved here automatically when you complete a
            week and press Share / Send PDF. Working hours, times, and sites are never stored.
          </p>
        ) : (
          <div className="space-y-1.5">
            {[...templates].reverse().map((tpl) => {
              const isConfirming = confirmApplyTplId === tpl.id;
              return (
                <div
                  key={tpl.id}
                  className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 px-2.5 py-2 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 text-[11px] leading-snug space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-extrabold text-slate-900 dark:text-white">
                          {tpl.name}
                        </span>
                        <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          {tpl.dayCount}d{tpl.confirmedCount > 1 ? ` · ×${tpl.confirmedCount}` : ''}
                        </span>
                      </div>
                      {tpl.recurringWorks.length > 0 && (
                        <div className="text-[10px] font-semibold text-slate-700 dark:text-slate-200 line-clamp-1">
                          Recurring: {tpl.recurringWorks.join(' · ')}
                        </div>
                      )}
                      <div className="text-[10px] text-slate-600 dark:text-slate-300 line-clamp-2">
                        {tpl.summary}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {sheet && onUpdateSheet && (
                        <button
                          type="button"
                          onClick={() => handlePressFillWeek(tpl)}
                          className="min-h-[28px] px-2.5 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>Fill Week</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        aria-label={`Delete ${tpl.name}`}
                        className="min-h-[28px] min-w-[28px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isConfirming && (
                    <div className="pt-1.5 border-t border-emerald-200/70 dark:border-emerald-800/50 flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                        Some days already have jobs:
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => executeApplyTemplate(tpl, 'empty-only')}
                          className="min-h-[28px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          Fill empty
                        </button>
                        <button
                          type="button"
                          onClick={() => executeApplyTemplate(tpl, 'replace')}
                          className="min-h-[28px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold cursor-pointer"
                        >
                          Replace jobs
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Learned Mistake Fixes */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>Learned Mistakes & Fixes</span>
          </h3>
          <span className="text-[10px] font-semibold text-slate-400">Auto + manual</span>
        </div>

        <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
          <input
            type="text"
            maxLength={120}
            value={wrongInput}
            onChange={(e) => setWrongInput(e.target.value)}
            placeholder="Heard / wrong..."
            aria-label="Wrong or misheard phrase"
            className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-xs font-medium"
          />
          <input
            type="text"
            maxLength={120}
            value={rightInput}
            onChange={(e) => setRightInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddCorrection();
            }}
            placeholder="Always mean..."
            aria-label="Correct value"
            className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-xs font-medium"
          />
          <button
            type="button"
            disabled={!wrongInput.trim() || !rightInput.trim()}
            onClick={handleAddCorrection}
            aria-label="Teach correction"
            className="min-h-[36px] px-2.5 rounded-xl bg-[#162d4b] hover:bg-[#1e3d66] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center justify-center cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {corrections.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 px-3 py-2">
            When you fix a cell Denzel just filled, or tell him he got it wrong, it appears here
            automatically.
          </p>
        ) : (
          <div className="space-y-1.5">
            {corrections.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 px-2.5 py-1.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 text-[11px] leading-snug">
                  <span className="line-through text-rose-600 dark:text-rose-400 font-semibold">
                    {c.wrongValue}
                  </span>{' '}
                  <span className="text-slate-400">→</span>{' '}
                  <span className="font-extrabold text-emerald-700 dark:text-emerald-300">
                    {c.rightValue}
                  </span>
                  <span className="ml-1.5 text-[10px] font-semibold text-slate-400">
                    ({c.fieldLabel}
                    {c.hits && c.hits > 1 ? ` ×${c.hits}` : ''})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteCorrection(c.id)}
                  aria-label="Delete correction"
                  className="min-h-[28px] min-w-[28px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Saved Rules / Memory */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
            Saved Rules &amp; Preferences
          </h3>
          <span className="text-[10px] font-semibold text-slate-400">{memory.length}/50</span>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            maxLength={180}
            value={newRule}
            onChange={(e) => setNewRule(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddRule();
            }}
            placeholder="e.g. Foreman at Hull is always Tomas"
            aria-label="Add rule to Denzel memory"
            className="flex-1 min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-xs font-medium"
          />
          <button
            type="button"
            disabled={!newRule.trim()}
            onClick={handleAddRule}
            aria-label="Save rule"
            className="min-h-[36px] px-3 rounded-xl bg-[#162d4b] hover:bg-[#1e3d66] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>

        {memory.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 px-3 py-2">
            No custom rules yet. Say &ldquo;Atsimink / Remember...&rdquo; or add one above.
          </p>
        ) : (
          <div className="space-y-1.5">
            {memory.map((rule, idx) => (
              <div
                key={`${idx}-${rule.slice(0, 12)}`}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 px-2.5 py-1.5 flex items-center justify-between gap-2"
              >
                <span className="text-xs font-medium text-slate-800 dark:text-slate-100 leading-snug">
                  {rule}
                </span>
                <button
                  type="button"
                  onClick={() => handleDeleteRule(idx)}
                  aria-label="Delete rule"
                  className="min-h-[28px] min-w-[28px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
