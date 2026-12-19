import {
  clearAllPaperStorageCaches,
  emitDenzelBrainUpdated,
  formatPaperDuration,
} from './storage';
import type { PaperSavedWeek } from './types';

const BACKUP_FORMAT = 'gransheet-backup';
const BACKUP_VERSION = 1;

const BACKUP_KEYS = [
  'spv-paper-app-sheet-v1',
  'spv-paper-app-history-v1',
  'spv-paper-app-theme-v1',
  'spv-paper-app-rate-v1',
  'spv-paper-app-cis-rate-v1',
  'spv-paper-app-work-presets-v3',
  'spv-paper-app-site-presets-v3',
  'spv-paper-app-view-mode-v1',
  'spv-paper-app-denzel-memory-v1',
  'spv-paper-app-denzel-corrections-v1',
  'spv-paper-app-denzel-weekly-templates-v1',
  'spv-paper-app-denzel-command-log-v1',
  'spv-paper-app-denzel-voice-prefs-v1',
] as const;

const ALLOWED_KEYS_SET = new Set<string>(BACKUP_KEYS);

export interface AppBackupPayload {
  format: string;
  version: number;
  exportedAt: string;
  data: Record<string, string>;
}

export function buildFullBackupJson(): string {
  const data: Record<string, string> = {};
  if (typeof window !== 'undefined') {
    for (const key of BACKUP_KEYS) {
      try {
        const val = localStorage.getItem(key);
        if (val !== null) {
          data[key] = val;
        }
      } catch {
        // ignore storage errors
      }
    }
  }
  const payload: AppBackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
  return JSON.stringify(payload, null, 2);
}

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadAppBackupFile(): { keyCount: number; filename: string } {
  const json = buildFullBackupJson();
  const parsed = JSON.parse(json) as AppBackupPayload;
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename = `gransheet-backup-${dateTag}.json`;
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  triggerFileDownload(blob, filename);
  return { keyCount: Object.keys(parsed.data).length, filename };
}

export function restoreAppBackupFromJson(
  rawText: string
): { ok: true; restoredCount: number } | { ok: false; error: string } {
  if (rawText.length > 5_000_000) {
    return { ok: false, error: 'Backup file is too large.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Invalid JSON backup file.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Invalid backup format.' };
  }

  const obj = parsed as Partial<AppBackupPayload>;
  if (obj.format !== BACKUP_FORMAT || typeof obj.data !== 'object' || !obj.data) {
    return { ok: false, error: 'This file is not a GranSheet backup.' };
  }

  let restoredCount = 0;
  for (const [key, val] of Object.entries(obj.data)) {
    if (!ALLOWED_KEYS_SET.has(key) || typeof val !== 'string') continue;
    try {
      localStorage.setItem(key, val);
      restoredCount += 1;
    } catch {
      return { ok: false, error: 'Storage quota exceeded while restoring backup.' };
    }
  }

  if (restoredCount === 0) {
    return { ok: false, error: 'Backup file contained no valid data.' };
  }

  clearAllPaperStorageCaches();
  emitDenzelBrainUpdated();
  return { ok: true, restoredCount };
}

function escapeCsvCell(value: string | number): string {
  let str = String(value);
  // Prevent spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface CsvExportWeekRow {
  weekCommencing: string;
  employee: string;
  foreman: string;
  minutes: number;
  travelHours: number;
  lodge: number;
  expenses: number;
}

export function downloadMonthlyPayCsv(params: {
  rows: CsvExportWeekRow[];
  label: string;
  hourlyRate: number;
  cisRate: number;
  weeksHistory?: PaperSavedWeek[];
}): number {
  const { rows, label, hourlyRate, cisRate } = params;
  const header = [
    'Week Commencing',
    'Employee',
    'Foreman',
    'Hours',
    'Travel Hours',
    'Hourly Rate (£)',
    'Gross Pay (£)',
    `CIS Deduction ${cisRate}% (£)`,
    'Lodge (£)',
    'Expenses (£)',
    'Estimated Net (£)',
  ];

  const lines: string[] = [header.map(escapeCsvCell).join(',')];

  for (const row of rows) {
    const hrs = row.minutes / 60;
    const gross = (hrs + row.travelHours) * hourlyRate;
    const cis = gross * (cisRate / 100);
    const net = gross - cis + row.lodge + row.expenses;

    lines.push(
      [
        row.weekCommencing,
        row.employee,
        row.foreman,
        formatPaperDuration(row.minutes),
        row.travelHours > 0 ? row.travelHours.toFixed(2) : '0',
        hourlyRate.toFixed(2),
        gross.toFixed(2),
        cis.toFixed(2),
        row.lodge.toFixed(2),
        row.expenses.toFixed(2),
        net.toFixed(2),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const csvContent = lines.join('\r\n');
  const safeLabel = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'summary';
  const dateTag = new Date().toISOString().slice(0, 10);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  triggerFileDownload(blob, `gransheet-pay-${safeLabel}-${dateTag}.csv`);
  return rows.length;
}
