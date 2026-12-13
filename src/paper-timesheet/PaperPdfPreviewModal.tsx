import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2, Printer, Share2, X } from 'lucide-react';
import { getPaperMissingRegions } from './storage';
import type { PaperMissingItem, RenderedPaperPdfPage } from './types';

interface PaperPdfPreviewModalProps {
  open: boolean;
  pdfBlob: Blob | null;
  filename: string;
  missingItems?: PaperMissingItem[];
  onClose: () => void;
  onOpenCheck?: () => void;
  onSend: () => void;
  onSave: () => void;
  onPrint: () => void;
}

export const PaperPdfPreviewModal: React.FC<PaperPdfPreviewModalProps> = ({
  open,
  pdfBlob,
  filename,
  missingItems = [],
  onClose,
  onOpenCheck,
  onSend,
  onSave,
  onPrint,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pages, setPages] = useState<RenderedPaperPdfPage[]>([]);

  const missingRects = useMemo(() => getPaperMissingRegions(missingItems), [missingItems]);

  useEffect(() => {
    if (!open || !pdfBlob) {
      setPages([]);
      setError('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    import('./pdfExport')
      .then(({ renderPdfBlobToPages }) => renderPdfBlobToPages(pdfBlob))
      .then((rendered) => {
        if (!cancelled) {
          setPages(rendered);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not render PDF preview.');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, pdfBlob]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paper Timesheet PDF Preview"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/70 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-2xl max-h-[90dvh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden pb-safe">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50 truncate">
              PDF Preview
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{filename}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 bg-slate-100 dark:bg-slate-950/60 space-y-3">
          {missingItems.length > 0 ? (
            <div className="max-w-[680px] mx-auto rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {missingItems.length} missing {missingItems.length === 1 ? 'field' : 'fields'} highlighted in red
                </span>
              </div>
              {onOpenCheck && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCheck();
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  Check
                </button>
              )}
            </div>
          ) : (
            <div className="max-w-[680px] mx-auto rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 flex items-center gap-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>All checked fields & rows complete</span>
            </div>
          )}

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-[#162d4b] dark:text-amber-400" />
              <span className="text-sm font-medium">Rendering official A4 PDF…</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800">
              {error}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              {pages.map((p, idx) => (
                <div
                  key={idx}
                  className="relative w-full max-w-[680px] rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 shadow-lg bg-white"
                >
                  <img
                    src={p.dataUrl}
                    alt={`SPV Timesheet PDF page ${idx + 1}`}
                    className="w-full h-auto block select-none"
                  />
                  {idx === 0 &&
                    missingRects.map((rect) => (
                      <div
                        key={rect.key}
                        title={rect.label}
                        style={{
                          left: `${rect.left}%`,
                          top: `${rect.top}%`,
                          width: `${rect.width}%`,
                          height: `${rect.height}%`,
                        }}
                        className="pointer-events-none absolute border-2 border-dashed border-rose-500 bg-rose-500/12 rounded-[2px]"
                      />
                    ))}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-3 gap-2 shrink-0">
          <button
            type="button"
            onClick={onSave}
            disabled={!pdfBlob}
            className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Save
          </button>
          <button
            type="button"
            onClick={onPrint}
            disabled={!pdfBlob}
            className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print
          </button>
          <button
            type="button"
            onClick={onSend}
            disabled={!pdfBlob}
            className="min-h-[44px] px-3 rounded-xl bg-[#162d4b] hover:bg-[#1e3d66] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            Share
          </button>
        </div>
      </div>
    </div>
  );
};
