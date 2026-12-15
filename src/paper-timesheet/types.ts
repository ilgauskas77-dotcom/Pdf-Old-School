export type PenInkColor = 'blue' | 'black';

export type PaperThemeMode = 'light' | 'auto' | 'dark';

export interface PaperDayRow {
  start: string;
  finish: string;
  lodge: string;
  hours: string;
  location: string;
  amWork: string;
  pmWork: string;
  offLabel?: 'DAY OFF' | 'WEEKEND OFF';
}

export type PaperExpenseCategory = 'travel' | 'parking' | 'materials' | 'other';

export interface PaperExpenseItem {
  id: string;
  category: PaperExpenseCategory;
  dayIndex?: number;
  description: string;
  amount: number;
  hours?: number;
  createdAt: string;
}

export interface PaperSheetData {
  employee: string;
  weekCommencing: string;
  foreman: string;
  signature: string | null;
  inkColor: PenInkColor;
  totalLodge: string;
  totalHours: string;
  days: PaperDayRow[];
  extras?: PaperExpenseItem[];
}

export interface QueuedDenzelCommand {
  id: string;
  createdAt: string;
  label: string;
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
}

export interface PaperSavedWeek {
  id: string;
  savedAt: string;
  weekCommencing: string;
  employee: string;
  totalHours: string;
  totalLodge: string;
  sheet: PaperSheetData;
}

export interface PaperWorkCategory {
  id: string;
  title: string;
  items: string[];
}

export interface PaperPdfLayout {
  width: number;
  height: number;
  columns: number[];
  rowTop: number;
  rowHeight: number;
  totalsY: number;
  header: {
    employee: [number, number];
    week: [number, number];
    foreman: [number, number];
    signature: [number, number];
  };
}

export interface RenderedPaperPdfPage {
  dataUrl: string;
  width: number;
  height: number;
}

export interface PaperMissingItem {
  key: string;
  label: string;
  kind: 'basics' | 'day' | 'signature';
  target?: 'employee' | 'week' | 'foreman';
  day?: number;
  field?: keyof PaperDayRow;
  isEmptyRow?: boolean;
}

export type PaperViewMode = 'sheet' | 'cards';

export interface DenzelCorrection {
  id: string;
  wrongValue: string;
  rightValue: string;
  fieldLabel: string;
  createdAt: string;
  hits?: number;
}

export interface DenzelChatTurn {
  role: 'user' | 'denzel';
  text: string;
  summary?: string;
  timestamp: number;
}

export interface DenzelWeeklyTemplateDay {
  dayIndex: number;
  dayName: string;
  amWork: string;
  pmWork: string;
}

export interface DenzelWeeklyTemplate {
  id: string;
  name: string;
  signature: string;
  dayCount: number;
  days: DenzelWeeklyTemplateDay[];
  recurringWorks: string[];
  summary: string;
  confirmedCount: number;
  createdAt: string;
  lastConfirmedAt: string;
}

