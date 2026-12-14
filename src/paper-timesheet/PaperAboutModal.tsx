import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  Mic,
  Smartphone,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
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
              One-handed A4 timesheets, Denzel AI &amp; offline PDFs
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
          {/* Top Bar & Views */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-1.5">
            <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
              <span>Top Bar &amp; Views</span>
            </h3>
            <ul className="space-y-1 list-disc pl-4">
              <li>
                <strong>in progress / SORTED:</strong> Live progress meter. Tap anytime to check
                hours &amp; lodge totals or jump straight to any missing box.
              </li>
              <li>
                <strong>Sheet &amp; Cards view:</strong> Switch between the full A4{' '}
                <strong>Sheet</strong> and thumb-friendly <strong>Cards</strong> view (with day
                tabs, quick time &amp; <strong>£50</strong> lodge chips, <strong>→ Next day</strong>
                , <strong>Copy to...</strong>, <strong>Same as AM</strong>, and 1-tap{' '}
                <strong>Pick Site</strong> / <strong>Pick Work</strong>).
              </li>
              <li>
                <strong>Light / Dark &amp; Offline:</strong> Toggle Light/Dark mode top-right.
                Editing, saved templates, and A4 PDF export keep working even with{' '}
                <strong>Offline</strong> signal.
              </li>
            </ul>
          </section>

          {/* Denzel AI Assistant */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-1.5">
            <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
              <span>Denzel AI (Voice &amp; Type)</span>
            </h3>
            <ul className="space-y-1 list-disc pl-4">
              <li>
                <strong>Tap, Hold, or Drag:</strong> <strong>Tap</strong> the floating{' '}
                <strong>Denzel</strong> button for hands-free (auto-sends on silence, or tap the
                dark capsule to send now), <strong>Hold</strong> while speaking and release to
                send, or <strong>Drag</strong> it anywhere on screen.
              </li>
              <li>
                <strong>Speak naturally:</strong> Tell Denzel your name, foreman/boss,{' '}
                <em>&ldquo;last week / last Monday&rdquo;</em>, sites, jobs, or{' '}
                <em>&ldquo;standard week&rdquo;</em> (Mon–Thu 07:00–19:00 + £50 lodge, Fri
                07:00–16:30) and <em>&ldquo;long week&rdquo;</em> (7 days × 11h + £50 lodge).
              </li>
              <li>
                <strong>Voice shortcuts:</strong> Say <em>&ldquo;signature please&rdquo;</em>,{' '}
                <em>&ldquo;check&rdquo;</em>, <em>&ldquo;preview&rdquo;</em>, or{' '}
                <em>&ldquo;share&rdquo;</em> to open those screens straight away.
              </li>
              <li>
                <strong>Reply, Fix &amp; Brain:</strong> Tap <strong>Reply</strong> on a Denzel card
                to type quietly, or <strong>Fix &amp; Learn</strong> to correct spellings/names.
                Manual edits to what Denzel just wrote also teach him automatically. Every PDF you
                share saves a reusable <strong>Weekly Work Template</strong> in{' '}
                <strong>Brain</strong>.
              </li>
              <li>
                <strong>Tea-break guard:</strong> Three unclear commands in a row give Denzel a short
                10-second brew break before you try again.
              </li>
            </ul>
          </section>

          {/* Sheet Gestures & Editing */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-1.5">
            <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
              <span>Quick Sheet Editing</span>
            </h3>
            <ul className="space-y-1 list-disc pl-4">
              <li>
                <strong>Smart times &amp; hours:</strong> Tap any Start/Finish box for the quick
                time bar above your keyboard. Typing <strong>730</strong> turns into{' '}
                <strong>07:30</strong>, and hours auto-calculate (minus 1h break).
              </li>
              <li>
                <strong>Drag to copy / Hold to clear:</strong> On the A4 sheet, hold a filled box
                briefly and slide over other days to copy, or hold steady (~1.1s) to clear a site
                or work cell.
              </li>
              <li>
                <strong>Week &amp; Signature:</strong> Tap <strong>W/c</strong> to pick any Monday
                (up to 3 weeks back), and tap <strong>Signature</strong> for the Foreman finger
                sign-off.
              </li>
            </ul>
          </section>

          {/* Bottom Bar (Tap & Hold) */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-1.5">
            <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-[#162d4b] dark:text-amber-400 shrink-0" />
              <span>Bottom Bar (Tap &amp; Hold)</span>
            </h3>
            <ul className="space-y-1.5">
              <li>
                <strong>Week:</strong> Tap for Monday presets, names,{' '}
                <strong>History</strong> (last 24 saved weeks),{' '}
                <strong>Standard week Mon–Fri</strong> or <strong>Long week Mon–Sun</strong>;{' '}
                <strong>hold</strong> to open saved <strong>Sites</strong>.
              </li>
              <li>
                <strong>Undo / Clear:</strong> Tap to undo the last change; <strong>hold</strong> to
                redo or clear days, jobs only, signature, or the entire sheet.
              </li>
              <li>
                <strong>Check / Share:</strong> Tap <strong>Check</strong> (amber) to inspect
                missing boxes, tap <strong>Share</strong> (green) when complete to send your A4 PDF,
                or <strong>hold</strong> for Check, Share, Save PDF, Print &amp; Preview.
              </li>
              <li>
                <strong>Zoom:</strong> Pinch with two fingers, double-tap the sheet, tap{' '}
                <strong>Zoom</strong> (220% ↔ 100%), or <strong>hold</strong> for 300% full-screen
                view.
              </li>
              <li>
                <strong>Tools:</strong> Tap for <strong>Pay</strong> (hourly rate, 20% CIS net
                estimate, <strong>Monthly Summary</strong> &amp; Blue/Black ink),{' '}
                <strong>Works</strong> (9 trade categories + custom tasks), <strong>Sites</strong>{' '}
                (with UK cities &amp; Job No builder) &amp; <strong>Brain</strong>;{' '}
                <strong>hold</strong> to open <strong>Works</strong> directly.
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
