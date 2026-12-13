import React, { useEffect, useState } from 'react';
import { BookOpen, Download, Smartphone, Wrench, X } from 'lucide-react';
import { usePWAInstall } from './usePWAInstall';

interface PaperAboutModalProps {
  open: boolean;
  onClose: () => void;
}

export const PaperAboutModal: React.FC<PaperAboutModalProps> = ({ open, onClose }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [iosTipOpen, setIosTipOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="How to use GranSheet"
      className="fixed inset-0 z-[68] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md max-h-[88dvh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden pb-safe">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50 truncate">
              How to use · GranSheet
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Offline-ready app, voice assistant & past-week archive
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close how to use dialog"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
          {/* How to use */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-1.5">
            <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
              <span>How to use</span>
            </h3>
            <ul className="space-y-1 list-disc pl-4">
              <li>
                <strong>Fill boxes:</strong> Tap any box to type times, site or work (e.g.{' '}
                <span className="font-semibold">730</span> becomes{' '}
                <span className="font-semibold">07:30</span>; hours auto-calculate after 1h break as{' '}
                <span className="font-semibold">8.5h</span>,{' '}
                <span className="font-semibold">8h</span> or{' '}
                <span className="font-semibold">8h 45m</span>), or insert tasks and sites directly
                from your saved lists.
              </li>
              <li>
                <strong>Sheet &amp; Cards view:</strong> Switch between the full{' '}
                <strong>Sheet</strong> and thumb-friendly <strong>Cards</strong> view anytime at the
                top. Tapping any start/finish time opens a quick time bar above your keyboard.
              </li>
              <li>
                <strong>Copy across days:</strong> Hold a filled box briefly and slide over other days
                to copy (or use 1-tap copy inside Cards view).
              </li>
              <li>
                <strong>Clear a box:</strong> Hold a filled site, morning or afternoon work box
                steady (~1.1s) and confirm <strong>Yes</strong> to clear. Tapping time or lodge
                boxes places the cursor at the end for quick Backspace clearing.
              </li>
              <li>
                <strong>Date & signature:</strong> Tap <strong>Week commencing</strong> to pick any
                Monday (up to 3 weeks back), and tap the signature box for the{' '}
                <strong>Foreman signature</strong>.
              </li>
              <li>
                <strong>Denzel (AI Voice &amp; Type):</strong> Drag the floating{' '}
                <strong>Denzel</strong> button anywhere on screen. Tap <strong>Denzel</strong> to
                record, tap <strong>Stop record</strong> or the button again to apply, or{' '}
                <strong>hold briefly</strong> without dragging to type silently. Tap{' '}
                <strong>Fix &amp; Learn</strong> (or edit any field) to teach Denzel your names,
                sites, and corrections permanently.
              </li>
            </ul>
          </section>

          {/* Buttons (Tap & Hold) */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-1.5">
            <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
              <span>Bottom Bar (Tap & Hold)</span>
            </h3>
            <ul className="space-y-1.5">
              <li>
                <strong>Week:</strong> Tap for Monday presets, names, <strong>Past weeks</strong>{' '}
                archive, <strong>Standard week Mon–Fri</strong> or{' '}
                <strong>Long week Mon–Sun</strong>; <strong>hold</strong> to open saved{' '}
                <strong>Sites</strong>.
              </li>
              <li>
                <strong>Undo / Clear:</strong> Tap to undo the last change; <strong>hold</strong> to
                redo or clear days, signature, or the entire sheet.
              </li>
              <li>
                <strong>Check / Share:</strong> Tap <strong>Check</strong> (yellow) to view or jump
                to missing boxes, tap <strong>Share</strong> (green) when complete to send the A4
                PDF, or <strong>hold</strong> for Check, Share, Save PDF, Print & Preview.
              </li>
              <li>
                <strong>Zoom:</strong> Pinch with two fingers, double-tap the sheet, tap{' '}
                <strong>Zoom</strong> (220% ↔ 100%), or <strong>hold</strong> for 300% full-screen
                view.
              </li>
              <li>
                <strong>Tools:</strong> Tap for <strong>Pay</strong> (hours, lodge & 20% CIS net
                estimate), <strong>Theme</strong> (Light / Auto / Dark & Blue / Black pen),{' '}
                <strong>Works</strong> (9 collapsed shopfitting categories + custom saved tasks),{' '}
                <strong>Sites</strong> &amp; <strong>Brain</strong> (manage Denzel&apos;s saved rules
                and learned fixes); <strong>hold</strong> to open <strong>Works</strong> directly.
              </li>
            </ul>
          </section>

          {/* Add to Home Screen & Offline Install */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
                <span>Add to Phone Home Screen (Offline Ready)</span>
              </h3>
              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="min-h-[30px] px-2.5 rounded-lg bg-[#162d4b] hover:bg-[#1e3d66] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Download className="w-3 h-3" />
                  <span>Install App</span>
                </button>
              )}
              {!isInstalled && !isInstallable && isIOS && (
                <button
                  type="button"
                  onClick={() => setIosTipOpen((v) => !v)}
                  className="min-h-[30px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                >
                  Install on iOS
                </button>
              )}
            </div>
            {(iosTipOpen || !isInstalled) && (
              <ul className="space-y-1">
                <li>
                  <strong>iPhone (Safari):</strong> Tap <strong>Share</strong> (square with up
                  arrow) → <strong>Add to Home Screen</strong> → <strong>Add</strong>.
                </li>
                <li>
                  <strong>Android (Chrome):</strong> Tap <strong>⋮ menu</strong> →{' '}
                  <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </li>
              </ul>
            )}
          </section>
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[42px] rounded-xl bg-[#162d4b] hover:bg-[#1e3d66] text-white text-sm font-bold cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
