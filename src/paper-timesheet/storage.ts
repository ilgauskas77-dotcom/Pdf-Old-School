import type {
  DenzelChatTurn,
  DenzelCorrection,
  DenzelWeeklyTemplate,
  DenzelWeeklyTemplateDay,
  PaperDayRow,
  PaperExpenseCategory,
  PaperExpenseItem,
  PaperMissingItem,
  PaperSavedWeek,
  PaperSheetData,
  PaperThemeMode,
  PaperViewMode,
  PaperWorkCategory,
  PenInkColor,
  QueuedDenzelCommand,
} from './types';

export const PAPER_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const PAPER_SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const PAPER_SHEET_KEY = 'spv-paper-app-sheet-v1';
const PAPER_HISTORY_KEY = 'spv-paper-app-history-v1';
const PAPER_THEME_KEY = 'spv-paper-app-theme-v1';
const PAPER_RATE_KEY = 'spv-paper-app-rate-v1';
const PAPER_CIS_RATE_KEY = 'spv-paper-app-cis-rate-v1';
const PAPER_WORK_PRESETS_KEY = 'spv-paper-app-work-presets-v3';
const LEGACY_PAPER_WORK_PRESETS_V2_KEY = 'spv-paper-app-work-presets-v2';
const PAPER_SITE_PRESETS_KEY = 'spv-paper-app-site-presets-v3';
const LEGACY_PAPER_SITE_PRESETS_KEYS = [
  'spv-paper-app-site-presets-v2',
  'spv-paper-app-site-presets-v1',
];

let cachedWorkCategories: PaperWorkCategory[] | null = null;
let cachedSitePresets: string[] | null = null;
let cachedWeeksHistory: PaperSavedWeek[] | null = null;
let cachedDenzelMemory: string[] | null = null;
let cachedDenzelCorrections: DenzelCorrection[] | null = null;
let cachedDenzelChat: DenzelChatTurn[] | null = null;
let cachedWeeklyTemplates: DenzelWeeklyTemplate[] | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('storage', () => {
    cachedWorkCategories = null;
    cachedSitePresets = null;
    cachedWeeksHistory = null;
    cachedDenzelMemory = null;
    cachedDenzelCorrections = null;
    cachedDenzelChat = null;
    cachedWeeklyTemplates = null;
  });
}

export const DEFAULT_PAPER_WORK_CATEGORIES: PaperWorkCategory[] = [
  {
    id: 'doors-frames-ironmongery',
    title: '1. Doors, frames & ironmongery',
    items: [
      'Fitted door frames.',
      'Fitted doors and ironmongery.',
      'Fitted door handles, locks and hinges.',
      'Adjusted doors and checked operation.',
      'Fitted Enviro doors.',
    ],
  },
  {
    id: 'tages-wall-bulkheads',
    title: '2. TAGES wall system & timber bulkheads',
    items: [
      'Set out and level TAGES wall uprights.',
      'Install metal pans between TAGES uprights.',
      'Fix TAGES uprights to wall.',
      'Insert and align support bulkhead arms in TAGES uprights.',
      'Check TAGES wall layout and alignment.',
      'Install timber bulkhead framing above refrigeration units.',
      'Fix laminated boards to timber bulkhead frames.',
    ],
  },
  {
    id: 'shopfronts-bulkheads',
    title: '3. Shopfronts & bulkheads',
    items: [
      'Fixed framing to the shopfront.',
      'Fixed plywood to the shopfront.',
      'Fixed postforms to the shopfront.',
      'Removed existing bulkheads.',
      'Installed new bulkhead framing.',
      'Fixed laminated boards to the bulkhead.',
      'Completed bulkhead finishing works.',
      'Removed pelmets.',
    ],
  },
  {
    id: 'boards-panels-ceilings',
    title: '4. Boards, panels & ceilings',
    items: [
      'Fixed plywood panels.',
      'Removed existing plywood panels.',
      'Replaced damaged plywood panels.',
      'Fixed cement boards.',
      'Fixed laminated boards.',
      'Installed ceiling tiles.',
      'Removed damaged ceiling tiles.',
      'Fixed boards to wall framing.',
      'Fixed TAGES wall uprights and metal pans.',
    ],
  },
  {
    id: 'trims-protection-steel',
    title: '5. Trims, protection & stainless steel',
    items: [
      'Installed skirting boards.',
      'Installed bumper rails.',
      'Fitted plastic angle trims.',
      'Applied silicone sealant to joints.',
      'Installed corner protection.',
      'Fixed stainless steel panels.',
    ],
  },
  {
    id: 'snagging-cleaning-travel',
    title: '6. Snagging, cleaning & travel',
    items: [
      'Completed snagging and adjustments.',
      'Cleaned and tidied the work area.',
      'Travelling to work.',
      'Travelled between sites.',
      'Travelling home.',
    ],
  },
  {
    id: 'general-site-works',
    title: '7. General site works',
    items: [
      'Installed partition framing.',
      'Fixed plasterboard to partition framing.',
      'Prepared work areas and materials.',
      'Installed fixtures and fittings.',
      'Carried out shop refit works.',
    ],
  },
  {
    id: 'kitchen-units-enclosures',
    title: '8. Kitchen units, cupboards & enclosures',
    items: [
      'Fitted kitchen cupboards.',
      'Fitted kitchen worktops.',
      'Fitted kitchen sinks.',
      'Fitted cupboard panels and doors.',
      'Installed the electrical cupboard enclosure.',
      'Fitted plastic splashbacks.',
      'Fitted toilet cupboards.',
      'Laid tiles.',
    ],
  },
  {
    id: 'continuing-work',
    title: '9. Continuing work',
    items: [
      'Continued with the morning’s work.',
      'Continued with the previous day’s work.',
    ],
  },
];

export const DEFAULT_PAPER_WORK_PRESETS: string[] = DEFAULT_PAPER_WORK_CATEGORIES.flatMap(
  (c) => c.items
);

export const PAPER_MAIN_CLIENTS = ['Spar', 'Iceland', 'Cognita'] as const;

export const DEFAULT_PAPER_SITE_PRESETS: string[] = [
  'Spar',
  'Iceland',
  'Cognita',
];

export const UK_CITY_SUGGESTIONS: string[] = [
  'Hull',
  'Leeds',
  'York',
  'London',
  'Manchester',
  'Birmingham',
  'Sheffield',
  'Liverpool',
  'Bristol',
  'Bradford',
  'Doncaster',
  'Wakefield',
  'Newcastle',
  'Sunderland',
  'Middlesbrough',
  'Nottingham',
  'Leicester',
  'Derby',
  'Coventry',
  'Wolverhampton',
  'Stoke-on-Trent',
  'Milton Keynes',
  'Bedford',
  'Peterborough',
  'Cambridge',
  'Oxford',
  'Norwich',
  'Ipswich',
  'Colchester',
  'Chelmsford',
  'Luton',
  'Northampton',
  'Lincoln',
  'Grimsby',
  'Scunthorpe',
  'Scarborough',
  'Harrogate',
  'Halifax',
  'Huddersfield',
  'Barnsley',
  'Rotherham',
  'Chesterfield',
  'Preston',
  'Blackpool',
  'Lancaster',
  'Carlisle',
  'Chester',
  'Gloucester',
  'Cheltenham',
  'Swindon',
  'Reading',
  'Slough',
  'Guildford',
  'Brighton',
  'Portsmouth',
  'Southampton',
  'Bournemouth',
  'Exeter',
  'Plymouth',
  'Canterbury',
  'Maidstone',
  'Cardiff',
  'Swansea',
  'Newport',
  'Edinburgh',
  'Glasgow',
  'Aberdeen',
  'Dundee',
  'Belfast',
];

function formatCityName(rawCity: string): string {
  const clean = rawCity.trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  if (/[A-Z]/.test(clean) && /[a-z]/.test(clean)) {
    return clean;
  }
  const smallWords = new Set(['on', 'upon', 'under', 'in', 'by', 'of', 'the', 'and', 'de']);
  return clean
    .split(' ')
    .map((word, idx) => {
      if (!word) return word;
      return word
        .split('-')
        .map((part, pIdx) => {
          const lower = part.toLowerCase();
          if (idx > 0 && pIdx === 0 && smallWords.has(lower)) return lower;
          return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join('-');
    })
    .join(' ');
}

function normalizeStoreCasing(line: string): string {
  return line
    .trim()
    .replace(/\.+$/, '')
    .replace(/\bspar\b/gi, 'Spar')
    .replace(/\biceland\b/gi, 'Iceland')
    .replace(/\bcognita\b/gi, 'Cognita')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildFormattedSiteValue(store: string, city: string, jobNo: string): string {
  const cleanStore = normalizeStoreCasing(store);
  const cleanCity = formatCityName(city);
  const cleanDigits = jobNo.replace(/\D/g, '').slice(0, 6);
  const line1 = [cleanStore, cleanCity].filter(Boolean).join(' ').trim();
  if (!line1 && !cleanDigits) return '';
  if (!cleanDigits) return line1;
  return line1 ? `${line1}\nJob No: ${cleanDigits}` : `Job No: ${cleanDigits}`;
}

export function parseSiteValue(raw: string): { store: string; city: string; jobNo: string } {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let line1 = lines[0] ?? '';
  let jobNo = '';

  if (lines.length >= 2) {
    const jobLineMatch = lines[1].match(
      /^(?:(?:job\s*(?:number|no\.?|nr\.?|#)?|nr\.?|no\.?)\s*[:#-]?\s*)?(\d{3,6})\.?$/i
    );
    if (jobLineMatch) {
      jobNo = jobLineMatch[1];
    }
  } else if (line1) {
    const inlineJobMatch = line1.match(
      /^(.+?)[,\s;-]+(?:job\s*(?:number|no\.?|nr\.?|#)?|nr\.?|no\.?)\s*[:#-]?\s*(\d{3,6})\.?$/i
    );
    if (inlineJobMatch) {
      line1 = inlineJobMatch[1].trim();
      jobNo = inlineJobMatch[2];
    } else {
      const bareDigitsMatch = line1.match(/^([a-zA-Z][a-zA-Z\s.'/-]+?)[,\s-]+#?(\d{4})\.?$/);
      if (bareDigitsMatch) {
        line1 = bareDigitsMatch[1].trim();
        jobNo = bareDigitsMatch[2];
      }
    }
  }

  let store = '';
  let city = '';
  const trimmedLine1 = normalizeStoreCasing(line1);
  const knownStore = PAPER_MAIN_CLIENTS.find((c) =>
    new RegExp(`^${c}(?:\\s+(.*))?$`, 'i').test(trimmedLine1)
  );
  if (knownStore) {
    store = knownStore;
    city = trimmedLine1.slice(knownStore.length).trim();
  } else {
    store = trimmedLine1;
  }

  return { store, city, jobNo };
}

export function normalizeSiteLocation(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length >= 2) {
    const line1 = normalizeStoreCasing(lines[0]);
    const rest = lines.slice(1).map((l, idx) => {
      if (idx === 0) {
        const m = l.match(
          /^(?:(?:job\s*(?:number|no\.?|nr\.?|#)?|nr\.?|no\.?)\s*[:#-]?\s*)?(\d{3,6})\.?$/i
        );
        if (m) return `Job No: ${m[1]}`;
      }
      return l.replace(/\.+$/, '').trim();
    });
    return [line1, ...rest].filter(Boolean).join('\n').slice(0, 180);
  }

  const single = lines[0] ?? trimmed;
  const inlineJobMatch = single.match(
    /^(.+?)[,\s;-]+(?:job\s*(?:number|no\.?|nr\.?|#)?|nr\.?|no\.?)\s*[:#-]?\s*(\d{3,6})\.?$/i
  );
  if (inlineJobMatch) {
    const line1 = normalizeStoreCasing(inlineJobMatch[1]);
    return `${line1}\nJob No: ${inlineJobMatch[2]}`.slice(0, 180);
  }

  const bareDigitsMatch = single.match(/^([a-zA-Z][a-zA-Z\s.'/-]+?)[,\s-]+#?(\d{4})\.?$/);
  if (bareDigitsMatch) {
    const line1 = normalizeStoreCasing(bareDigitsMatch[1]);
    return `${line1}\nJob No: ${bareDigitsMatch[2]}`.slice(0, 180);
  }

  return normalizeStoreCasing(single).slice(0, 180);
}

function normalisePresetList(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 100) break;
  }
  return out;
}

const LEGACY_V2_SHOPFITTING_DEFAULTS = new Set([
  'setting out & laser lines',
  'shop strip-out & demolition',
  'fitting plywood hoarding',
  'timber stud partitioning',
  'metal stud partitioning',
  'fixing ply pattressing & nogging',
  'plasterboarding & dry lining',
  'suspended ceiling grid & tiles',
  'timber flooring & subfloor prep',
  'boxing in pipes & services',
  'installing door frames & linings',
  'hanging doors & ironmongery',
  'fitting fire doors & seals',
  'fitting skirting & architraves',
  'fitting window boards & cills',
  'assembling & fitting shop counters',
  'fitting till points & cash desks',
  'installing wall panelling & slatwall',
  'fitting timber feature walls',
  'installing bespoke joinery units',
  'fitting shelving & display bays',
  'fitting perimeter bays & gondolas',
  'installing changing rooms & cubicles',
  'fitting worktops & laminates',
  'fitting trims, fillets & edge strips',
  'fitting mirrors & glazed screens',
  'installing handrails & balustrades',
  'scribing & making good joinery',
  'unloading & moving joinery materials',
  'snagging, adjustments & site tidy',
]);

function cloneDefaultWorkCategories(): PaperWorkCategory[] {
  return DEFAULT_PAPER_WORK_CATEGORIES.map((c) => ({
    id: c.id,
    title: c.title,
    items: [...c.items],
  }));
}

function normaliseWorkCategories(raw: unknown): PaperWorkCategory[] {
  if (!Array.isArray(raw)) return cloneDefaultWorkCategories();
  const out: PaperWorkCategory[] = [];
  const seenIds = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 64) : '';
    const title =
      typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim().slice(0, 100) : '';
    if (!id || !title || seenIds.has(id)) continue;
    seenIds.add(id);
    const items = normalisePresetList(rec.items, 350);
    if (items.length === 0) continue;
    out.push({ id, title, items });
  }
  return out;
}

export function loadPaperWorkCategories(): PaperWorkCategory[] {
  if (cachedWorkCategories) {
    return cachedWorkCategories.map((c) => ({ ...c, items: [...c.items] }));
  }
  try {
    const raw = localStorage.getItem(PAPER_WORK_PRESETS_KEY);
    if (raw) {
      const cats = normaliseWorkCategories(JSON.parse(raw));
      const travelCat = cats.find((c) => c.id === 'snagging-cleaning-travel');
      if (
        travelCat &&
        !travelCat.items.some((item) => /^travell?ing to (?:work|site)\.?$/i.test(item.trim()))
      ) {
        const betweenIdx = travelCat.items.findIndex((item) =>
          /^travell?ed between sites\.?$/i.test(item.trim())
        );
        if (betweenIdx >= 0) {
          travelCat.items.splice(betweenIdx, 0, 'Travelling to work.');
        } else {
          travelCat.items.push('Travelling to work.');
        }
        localStorage.setItem(PAPER_WORK_PRESETS_KEY, JSON.stringify(cats));
      }
      cachedWorkCategories = cats;
      return cats.map((c) => ({ ...c, items: [...c.items] }));
    }
    const defaults = cloneDefaultWorkCategories();
    const defaultItemSet = new Set(DEFAULT_PAPER_WORK_PRESETS.map((i) => i.toLowerCase()));
    const legacyV2Raw = localStorage.getItem(LEGACY_PAPER_WORK_PRESETS_V2_KEY);
    if (legacyV2Raw) {
      const customFromV2 = normalisePresetList(JSON.parse(legacyV2Raw), 350).filter(
        (item) =>
          !LEGACY_V2_SHOPFITTING_DEFAULTS.has(item.toLowerCase()) &&
          !defaultItemSet.has(item.toLowerCase())
      );
      if (customFromV2.length > 0) {
        const merged: PaperWorkCategory[] = [
          { id: 'saved-custom', title: 'Saved custom work', items: customFromV2 },
          ...defaults,
        ];
        localStorage.setItem(PAPER_WORK_PRESETS_KEY, JSON.stringify(merged));
        cachedWorkCategories = merged;
        return merged.map((c) => ({ ...c, items: [...c.items] }));
      }
    }
    cachedWorkCategories = defaults;
    return cloneDefaultWorkCategories();
  } catch {
    return cloneDefaultWorkCategories();
  }
}

export function savePaperWorkCategories(categories: PaperWorkCategory[]): void {
  try {
    const normalized = normaliseWorkCategories(categories);
    cachedWorkCategories = normalized;
    localStorage.setItem(PAPER_WORK_PRESETS_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
}

const LEGACY_DEFAULT_SITES = new Set([
  'yard / depot',
  'workshop',
  'iceland leeds job 0001',
  'spar bedford job 0002',
  'cognita m.keynes job 0003',
]);

export function loadPaperSitePresets(): string[] {
  if (cachedSitePresets) {
    return [...cachedSitePresets];
  }
  try {
    const raw = localStorage.getItem(PAPER_SITE_PRESETS_KEY);
    if (raw) {
      const normalized = normalisePresetList(JSON.parse(raw), 180);
      cachedSitePresets = normalized;
      return [...normalized];
    }
    for (const legacyKey of LEGACY_PAPER_SITE_PRESETS_KEYS) {
      const legacyRaw = localStorage.getItem(legacyKey);
      if (legacyRaw) {
        const legacyItems = normalisePresetList(JSON.parse(legacyRaw), 180).filter(
          (item) => !LEGACY_DEFAULT_SITES.has(item.toLowerCase())
        );
        const merged = normalisePresetList(
          [...legacyItems, ...DEFAULT_PAPER_SITE_PRESETS],
          180
        );
        localStorage.setItem(PAPER_SITE_PRESETS_KEY, JSON.stringify(merged));
        cachedSitePresets = merged;
        return [...merged];
      }
    }
    cachedSitePresets = [...DEFAULT_PAPER_SITE_PRESETS];
    return [...DEFAULT_PAPER_SITE_PRESETS];
  } catch {
    return [...DEFAULT_PAPER_SITE_PRESETS];
  }
}

export function savePaperSitePresets(items: string[]): void {
  try {
    const normalized = normalisePresetList(items, 180);
    cachedSitePresets = normalized;
    localStorage.setItem(PAPER_SITE_PRESETS_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
}

export function blankPaperRow(): PaperDayRow {
  return {
    start: '',
    finish: '',
    lodge: '',
    hours: '',
    location: '',
    amWork: '',
    pmWork: '',
  };
}

export function blankPaperAppSheet(inkColor: PenInkColor = 'blue'): PaperSheetData {
  return {
    employee: '',
    weekCommencing: '',
    foreman: '',
    signature: null,
    inkColor,
    totalLodge: '',
    totalHours: '',
    days: Array.from({ length: 7 }, blankPaperRow),
    extras: [],
  };
}

function trimStr(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function normalisePaperAppSheet(raw: unknown): PaperSheetData {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const inkColor: PenInkColor = obj.inkColor === 'black' ? 'black' : 'blue';
  const rawDays = Array.isArray(obj.days) ? obj.days : [];

  const days: PaperDayRow[] = Array.from({ length: 7 }, (_, i) => {
    const r =
      rawDays[i] && typeof rawDays[i] === 'object'
        ? (rawDays[i] as Record<string, unknown>)
        : {};
    const start = trimStr(r.start, 16);
    const finish = trimStr(r.finish, 16);
    let hours = trimStr(r.hours, 16);
    const sMin = timeToMinutes(start);
    const fMin = timeToMinutes(finish);
    if (sMin !== null && fMin !== null && sMin !== fMin) {
      const span = (fMin - sMin + 1440) % 1440;
      if (span >= 60) {
        const net = span - 60;
        const legacyDecimal = String(Math.round((net / 60) * 100) / 100);
        const colonForm = `${Math.floor(net / 60)}:${String(net % 60).padStart(2, '0')}`;
        const halfNoUnit = net % 60 === 30 ? `${Math.floor(net / 60)}.5` : '';
        if (hours === legacyDecimal || hours === colonForm || (halfNoUnit && hours === halfNoUnit)) {
          hours = formatPaperDuration(net);
        }
      }
    }
    const rawLodge = trimStr(r.lodge, 16);
    const lodge =
      rawLodge && !rawLodge.includes('£') && /^\d+(?:\.\d+)?$/.test(rawLodge.trim())
        ? `£${rawLodge.trim()}`
        : rawLodge;
    const rawOff = typeof r.offLabel === 'string' ? r.offLabel.trim().toUpperCase() : '';
    const offLabel: PaperDayRow['offLabel'] =
      rawOff === 'WEEKEND OFF' ? 'WEEKEND OFF' : rawOff === 'DAY OFF' ? 'DAY OFF' : undefined;
    const location = trimStr(r.location, 180);
    const amWork = trimStr(r.amWork, 350);
    const pmWork = trimStr(r.pmWork, 350);
    const hasActiveContent = Boolean(
      start.trim() || finish.trim() || lodge.trim() || hours.trim() || location.trim() || amWork.trim() || pmWork.trim()
    );
    return {
      start,
      finish,
      lodge,
      hours,
      location,
      amWork,
      pmWork,
      ...(offLabel && !hasActiveContent ? { offLabel } : {}),
    };
  });

  const sig =
    typeof obj.signature === 'string' &&
    /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(obj.signature) &&
    obj.signature.length < 1_200_000
      ? obj.signature
      : null;

  const rawTotalLodge = trimStr(obj.totalLodge, 20);
  const totalLodge =
    rawTotalLodge && !rawTotalLodge.includes('£') && /^\d+(?:\.\d+)?$/.test(rawTotalLodge.trim())
      ? `£${rawTotalLodge.trim()}`
      : rawTotalLodge;

  const rawExtras = Array.isArray(obj.extras) ? obj.extras : [];
  const extras: PaperExpenseItem[] = rawExtras
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x, idx): PaperExpenseItem => {
      const catRaw = typeof x.category === 'string' ? x.category.trim().toLowerCase() : 'other';
      const category: PaperExpenseCategory =
        catRaw === 'travel' || catRaw === 'parking' || catRaw === 'materials' ? catRaw : 'other';
      const amountNum = typeof x.amount === 'number' && Number.isFinite(x.amount) && x.amount >= 0
        ? Math.round(x.amount * 100) / 100
        : 0;
      const hoursNum = typeof x.hours === 'number' && Number.isFinite(x.hours) && x.hours > 0
        ? Math.round(x.hours * 100) / 100
        : undefined;
      const dayIdx =
        typeof x.dayIndex === 'number' && Number.isInteger(x.dayIndex) && x.dayIndex >= 0 && x.dayIndex <= 6
          ? x.dayIndex
          : undefined;
      return {
        id: typeof x.id === 'string' && x.id.trim() ? x.id.trim() : `exp-${idx}-${Date.now()}`,
        category,
        ...(dayIdx !== undefined ? { dayIndex: dayIdx } : {}),
        description: trimStr(x.description, 120).trim() || category.charAt(0).toUpperCase() + category.slice(1),
        amount: amountNum,
        ...(hoursNum !== undefined ? { hours: hoursNum } : {}),
        createdAt: typeof x.createdAt === 'string' && x.createdAt ? x.createdAt : new Date().toISOString(),
      };
    })
    .filter((x) => x.amount > 0 || (x.hours !== undefined && x.hours > 0) || Boolean(x.description))
    .slice(0, 40);

  return {
    employee: trimStr(obj.employee, 80),
    weekCommencing: trimStr(obj.weekCommencing, 40),
    foreman: trimStr(obj.foreman, 80),
    signature: sig,
    inkColor,
    totalLodge,
    totalHours: trimStr(obj.totalHours, 20),
    days,
    extras,
  };
}

export function clonePaperSheet(sheet: PaperSheetData): PaperSheetData {
  return {
    ...sheet,
    days: sheet.days.map((row) => ({ ...row })),
    extras: Array.isArray(sheet.extras) ? sheet.extras.map((e) => ({ ...e })) : [],
  };
}

export function loadPaperAppSheet(): PaperSheetData {
  try {
    const raw = localStorage.getItem(PAPER_SHEET_KEY);
    if (raw) return normalisePaperAppSheet(JSON.parse(raw));
    // First run: gracefully seed from existing paper draft if present so no work is lost
    const legacyRaw = localStorage.getItem('spv-paper-sheet-v1');
    if (legacyRaw) return normalisePaperAppSheet(JSON.parse(legacyRaw));
    return blankPaperAppSheet();
  } catch {
    return blankPaperAppSheet();
  }
}

export function savePaperAppSheet(sheet: PaperSheetData): boolean {
  try {
    localStorage.setItem(PAPER_SHEET_KEY, JSON.stringify(sheet));
    return true;
  } catch {
    return false;
  }
}

export function loadPaperWeeksHistory(): PaperSavedWeek[] {
  if (cachedWeeksHistory) {
    return cachedWeeksHistory;
  }
  try {
    const raw = localStorage.getItem(PAPER_HISTORY_KEY);
    if (!raw) {
      cachedWeeksHistory = [];
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedWeeksHistory = [];
      return [];
    }
    const normalized = parsed
      .filter(
        (x): x is PaperSavedWeek =>
          Boolean(
            x &&
              typeof x === 'object' &&
              typeof (x as PaperSavedWeek).id === 'string' &&
              (x as PaperSavedWeek).sheet &&
              typeof (x as PaperSavedWeek).sheet === 'object'
          )
      )
      .map((item) => ({
        id: item.id,
        savedAt: typeof item.savedAt === 'string' ? item.savedAt : new Date().toISOString(),
        weekCommencing: typeof item.weekCommencing === 'string' ? item.weekCommencing : '',
        employee: typeof item.employee === 'string' ? item.employee : '',
        totalHours: typeof item.totalHours === 'string' ? item.totalHours : '0h',
        totalLodge: typeof item.totalLodge === 'string' ? item.totalLodge : '£0',
        sheet: normalisePaperAppSheet(item.sheet),
      }))
      .slice(0, 24);
    cachedWeeksHistory = normalized;
    return normalized;
  } catch {
    return [];
  }
}

export function savePaperWeekSnapshot(sheet: PaperSheetData): PaperSavedWeek[] {
  const hasWork = sheet.days.some((d) =>
    Boolean(
      d.start.trim() ||
        d.finish.trim() ||
        d.hours.trim() ||
        d.location.trim() ||
        d.amWork.trim() ||
        d.pmWork.trim()
    )
  );
  const currentList = loadPaperWeeksHistory();
  if (!hasWork) return currentList;

  const totals = computePaperAppTotals(sheet);
  const totalHours = formatHoursDisplay(sheet.totalHours.trim() || totals.autoHours || '0h');
  const totalLodge = formatLodgeDisplay(sheet.totalLodge.trim() || totals.autoLodge || '£0');
  const weekKey = sheet.weekCommencing.trim().toLowerCase();
  const existingIdx = weekKey
    ? currentList.findIndex((item) => item.weekCommencing.trim().toLowerCase() === weekKey)
    : -1;

  const entry: PaperSavedWeek = {
    id:
      existingIdx >= 0
        ? currentList[existingIdx].id
        : `wk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    savedAt: new Date().toISOString(),
    weekCommencing: sheet.weekCommencing.trim() || 'Unspecified week',
    employee: sheet.employee.trim(),
    totalHours,
    totalLodge,
    sheet: clonePaperSheet(sheet),
  };

  const filtered = currentList.filter((item) => item.id !== entry.id);
  const next = [entry, ...filtered].slice(0, 24);
  cachedWeeksHistory = next;
  try {
    localStorage.setItem(PAPER_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function deletePaperWeekFromHistory(id: string): PaperSavedWeek[] {
  const next = loadPaperWeeksHistory().filter((item) => item.id !== id);
  cachedWeeksHistory = next;
  try {
    localStorage.setItem(PAPER_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

const PAPER_BLANK_BG_CACHE_KEY = 'spv-paper-app-blank-bg-v2';

export function loadCachedBlankBgImage(): string | null {
  try {
    const val = localStorage.getItem(PAPER_BLANK_BG_CACHE_KEY);
    return val && val.startsWith('data:image/') ? val : null;
  } catch {
    return null;
  }
}

export function saveCachedBlankBgImage(dataUrl: string): void {
  try {
    if (dataUrl.startsWith('data:image/') && dataUrl.length < 2_500_000) {
      localStorage.setItem(PAPER_BLANK_BG_CACHE_KEY, dataUrl);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadPaperThemeMode(): PaperThemeMode {
  try {
    const raw = localStorage.getItem(PAPER_THEME_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw;
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function savePaperThemeMode(mode: PaperThemeMode): void {
  try {
    localStorage.setItem(PAPER_THEME_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function applyPaperThemeMode(mode: PaperThemeMode): void {
  try {
    const isDark =
      mode === 'dark' ||
      (mode !== 'light' &&
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', isDark);
  } catch {
    // ignore DOM errors
  }
}

export function loadPaperHourlyRate(): number {
  try {
    const raw = localStorage.getItem(PAPER_RATE_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 22;
  } catch {
    return 22;
  }
}

export function savePaperHourlyRate(rate: number): void {
  try {
    if (Number.isFinite(rate) && rate > 0) {
      localStorage.setItem(PAPER_RATE_KEY, String(rate));
    }
  } catch {
    // ignore storage errors
  }
}

export function loadPaperCisRate(): number {
  try {
    const raw = localStorage.getItem(PAPER_CIS_RATE_KEY);
    if (raw === null) return 20;
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 && num <= 50 ? num : 20;
  } catch {
    return 20;
  }
}

export function savePaperCisRate(rate: number): void {
  try {
    if (Number.isFinite(rate) && rate >= 0 && rate <= 50) {
      localStorage.setItem(PAPER_CIS_RATE_KEY, String(rate));
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAllPaperStorageCaches(): void {
  cachedWorkCategories = null;
  cachedSitePresets = null;
  cachedWeeksHistory = null;
  cachedDenzelMemory = null;
  cachedDenzelCorrections = null;
  cachedDenzelChat = null;
  cachedWeeklyTemplates = null;
}

export function timeToMinutes(value: string | undefined): number | null {
  if (!value || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function sanitizeTimeTyping(raw: string): string {
  const clean = raw.replace(/[^0-9:]/g, '');
  if (!clean) return '';
  if (clean.includes(':')) {
    const [h, ...rest] = clean.split(':');
    return `${h.slice(0, 2)}:${rest.join('').slice(0, 2)}`;
  }
  if (clean.length >= 4) {
    const d = clean.slice(0, 4);
    const h = Math.min(23, Number(d.slice(0, 2)));
    const m = Math.min(59, Number(d.slice(2, 4)));
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  return clean.slice(0, 3);
}

export function formatTimeOnBlur(raw: string): string {
  const clean = raw.replace(/[^0-9:]/g, '');
  if (!clean) return '';
  if (clean.includes(':')) {
    const [hp, ...rest] = clean.split(':');
    const mp = rest.join('');
    if (!hp && !mp) return '';
    const h = Math.min(23, Number(hp || '0'));
    const m = mp.length === 1 ? Math.min(59, Number(mp) * 10) : Math.min(59, Number(mp || '0'));
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const d = clean.slice(0, 4);
  if (!d) return '';
  if (d.length === 1) return `0${d}:00`;
  if (d.length === 2) {
    const num = Number(d);
    if (num <= 23) return `${d}:00`;
    return `0${d[0]}:${String(Math.min(59, Number(d[1]) * 10)).padStart(2, '0')}`;
  }
  if (d.length === 3) {
    if (Number(d[0]) >= 3 || Number(d.slice(0, 2)) > 23) {
      return `0${d[0]}:${String(Math.min(59, Number(d.slice(1)))).padStart(2, '0')}`;
    }
    return `${d.slice(0, 2)}:${String(Math.min(59, Number(d[2]) * 10)).padStart(2, '0')}`;
  }
  const h = Math.min(23, Number(d.slice(0, 2)));
  const m = Math.min(59, Number(d.slice(2, 4)));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function sanitizeDecimal(raw: string): string {
  const normalized = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const parts = normalized.split('.');
  if (parts.length === 1) return parts[0].slice(0, 5);
  return `${parts[0].slice(0, 5)}.${parts.slice(1).join('').slice(0, 2)}`;
}

export function sanitizeLodgeTyping(raw: string): string {
  const hasPound = raw.includes('£');
  const numeric = sanitizeDecimal(raw);
  if (!numeric) return hasPound ? '£' : '';
  return hasPound ? `£${numeric}` : numeric;
}

export function formatLodgeOnBlur(raw: string): string {
  const numeric = sanitizeDecimal(raw);
  if (!numeric) return '';
  return `£${numeric}`;
}

export function formatLodgeDisplay(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '£0';
  if (trimmed.startsWith('£')) return trimmed;
  const numeric = sanitizeDecimal(trimmed);
  return numeric ? `£${numeric}` : trimmed;
}

export function sanitizeHoursTyping(raw: string): string {
  return raw
    .replace(/,/g, '.')
    .replace(/[^0-9.:hminHMIN\s]/g, '')
    .slice(0, 12);
}

export function formatPaperDuration(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (m === 0) return `${h}h`;
  if (m === 30) return `${h}.5h`;
  return `${h}h ${m}m`;
}

export function formatHoursDisplay(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '0h';
  if (/[hm]/i.test(trimmed)) return trimmed;
  const mins = parseHoursToMinutes(trimmed);
  if (mins !== null) return formatPaperDuration(mins);
  return trimmed;
}

export function parseHoursToMinutes(value: string): number | null {
  const cleaned = value.trim().replace(/,/g, '.');
  if (!cleaned) return null;

  const hmMatch = /^(\d+(?:\.\d+)?)\s*h\s*(\d{1,2})\s*(?:min|m)?$/i.exec(cleaned);
  if (hmMatch) {
    const h = Number(hmMatch[1]);
    const m = Number(hmMatch[2]);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || m < 0 || m > 59) return null;
    return Math.round(h * 60) + m;
  }

  const hOnlyMatch = /^(\d+(?:\.\d+)?)\s*h$/i.exec(cleaned);
  if (hOnlyMatch) {
    const h = Number(hOnlyMatch[1]);
    if (!Number.isFinite(h) || h < 0) return null;
    return Math.round(h * 60);
  }

  const mOnlyMatch = /^(\d{1,4})\s*(?:min|m)$/i.exec(cleaned);
  if (mOnlyMatch) {
    const m = Number(mOnlyMatch[1]);
    if (!Number.isFinite(m) || m < 0) return null;
    return m;
  }

  if (cleaned.includes(':')) {
    const match = /^(\d{1,3}):(\d{1,2})$/.exec(cleaned);
    if (!match) return null;
    const h = Number(match[1]);
    const rawM = match[2];
    const m = rawM.length === 1 ? Number(rawM) * 10 : Number(rawM);
    if (!Number.isFinite(h) || !Number.isFinite(m) || m > 59) return null;
    return h * 60 + m;
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 60);
}

export function calculatePaperDayHours(start: string, finish: string): string {
  const s = timeToMinutes(start);
  const f = timeToMinutes(finish);
  if (s === null || f === null || s === f) return '';
  const minutes = (f - s + 1440) % 1440;
  if (minutes < 60) return '';
  return formatPaperDuration(minutes - 60);
}

export function parseNumericCell(value: string): number {
  const cleaned = value.replace(/[£,\s]/g, '').trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function computePaperAppTotals(sheet: PaperSheetData): {
  autoLodge: string;
  autoHours: string;
  lodgeTotal: number;
  hoursTotal: number;
  weekdayHours: number;
  saturdayHours: number;
  sundayHours: number;
  workedDays: number;
  expensesTotal: number;
  travelHoursTotal: number;
} {
  let lodgeSum = 0;
  let hasLodge = false;
  let totalMinutes = 0;
  let hasHours = false;
  let weekdayMinutes = 0;
  let saturdayMinutes = 0;
  let sundayMinutes = 0;
  let workedDays = 0;

  sheet.days.forEach((row, idx) => {
    const hasRowActivity = Boolean(
      row.start.trim() ||
        row.finish.trim() ||
        row.hours.trim() ||
        row.location.trim() ||
        row.amWork.trim() ||
        row.pmWork.trim()
    );
    if (hasRowActivity) workedDays++;

    if (row.lodge.trim()) {
      const n = parseNumericCell(row.lodge);
      if (n !== 0 || /^0+(?:\.0+)?$/.test(row.lodge.replace(/[£,\s]/g, ''))) {
        hasLodge = true;
        lodgeSum += n;
      }
    }

    if (row.hours.trim()) {
      const mins = parseHoursToMinutes(row.hours);
      if (mins !== null) {
        hasHours = true;
        totalMinutes += mins;
        if (idx < 5) weekdayMinutes += mins;
        else if (idx === 5) saturdayMinutes += mins;
        else sundayMinutes += mins;
      }
    }
  });

  const extrasList = Array.isArray(sheet.extras) ? sheet.extras : [];
  let expensesTotal = 0;
  let travelHoursTotal = 0;
  for (const item of extrasList) {
    if (typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0) {
      expensesTotal += item.amount;
    }
    if (typeof item.hours === 'number' && Number.isFinite(item.hours) && item.hours > 0) {
      travelHoursTotal += item.hours;
    }
  }

  return {
    autoLodge: hasLodge ? `£${Math.round(lodgeSum)}` : '',
    autoHours: hasHours ? formatPaperDuration(totalMinutes) : '',
    lodgeTotal: lodgeSum,
    hoursTotal: totalMinutes / 60,
    weekdayHours: weekdayMinutes / 60,
    saturdayHours: saturdayMinutes / 60,
    sundayHours: sundayMinutes / 60,
    workedDays,
    expensesTotal: Math.round(expensesTotal * 100) / 100,
    travelHoursTotal: Math.round(travelHoursTotal * 100) / 100,
  };
}

export const MONDAY_MIN_OFFSET = -3;
export const MONDAY_MAX_OFFSET = 0;

export function getMondayIso(offsetWeeks = 0): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offsetWeeks * 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function formatLongDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function getMatchedMondayOffset(weekCommencing: string): number | null {
  const trimmed = weekCommencing.trim();
  if (!trimmed) return null;

  let normalizedIso: string | null = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    normalizedIso = trimmed;
  } else {
    const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
    if (slashMatch) {
      const [, d, m, y] = slashMatch;
      normalizedIso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }

  const lower = trimmed.toLowerCase();
  for (let offset = MONDAY_MAX_OFFSET; offset >= MONDAY_MIN_OFFSET; offset--) {
    const iso = getMondayIso(offset);
    if (normalizedIso && normalizedIso === iso) return offset;
    if (formatLongDate(iso).toLowerCase() === lower) return offset;
  }
  return null;
}

export function getPaperMissingItems(sheet: PaperSheetData): PaperMissingItem[] {
  const missing: PaperMissingItem[] = [];

  if (!sheet.employee.trim()) {
    missing.push({
      key: 'basics:employee',
      label: 'Employee name',
      kind: 'basics',
      target: 'employee',
    });
  }
  if (!sheet.weekCommencing.trim()) {
    missing.push({
      key: 'basics:week',
      label: 'Week commencing',
      kind: 'basics',
      target: 'week',
    });
  }
  if (!sheet.foreman.trim()) {
    missing.push({
      key: 'basics:foreman',
      label: 'Foreman name',
      kind: 'basics',
      target: 'foreman',
    });
  }

  sheet.days.forEach((row, i) => {
    if (row.offLabel) {
      return;
    }

    const hasAnyCell = Boolean(
      row.start.trim() ||
        row.finish.trim() ||
        row.lodge.trim() ||
        row.hours.trim() ||
        row.location.trim() ||
        row.amWork.trim() ||
        row.pmWork.trim()
    );

    if (!hasAnyCell) {
      if (i < 5) {
        missing.push({
          key: `row:${i}`,
          label: `${PAPER_DAYS[i]}: Unfilled day row`,
          kind: 'day',
          day: i,
          field: 'start',
          isEmptyRow: true,
        });
      }
      return;
    }

    const add = (field: keyof PaperDayRow, title: string) => {
      missing.push({
        key: `day:${i}:${field}`,
        label: `${PAPER_DAYS[i]}: ${title}`,
        kind: 'day',
        day: i,
        field,
      });
    };

    if (!row.start.trim()) add('start', 'Start time');
    if (!row.finish.trim()) add('finish', 'Finish time');
    if (!row.hours.trim()) add('hours', 'Hours');
    if (!row.location.trim()) add('location', 'Job No & Site');
    if (!row.amWork.trim()) add('amWork', 'Morning work (07:00-13:00)');
    if (!row.pmWork.trim()) add('pmWork', 'Afternoon work (13:00-19:00)');
  });

  if (!sheet.signature) {
    missing.push({
      key: 'signature',
      label: 'Foreman signature',
      kind: 'signature',
    });
  }

  return missing;
}

export function getPaperCompletionProgress(sheet: PaperSheetData): {
  filled: number;
  total: number;
  percent: number;
} {
  let total = 4; // employee, weekCommencing, foreman, signature
  let filled = 0;

  if (sheet.employee.trim()) filled++;
  if (sheet.weekCommencing.trim()) filled++;
  if (sheet.foreman.trim()) filled++;
  if (sheet.signature) filled++;

  const requiredFields: (keyof PaperDayRow)[] = [
    'start',
    'finish',
    'hours',
    'location',
    'amWork',
    'pmWork',
  ];

  sheet.days.forEach((row, i) => {
    if (row.offLabel) {
      if (i < 5) {
        total += requiredFields.length;
        filled += requiredFields.length;
      }
      return;
    }

    const hasAnyCell = Boolean(
      row.start.trim() ||
        row.finish.trim() ||
        row.lodge.trim() ||
        row.hours.trim() ||
        row.location.trim() ||
        row.amWork.trim() ||
        row.pmWork.trim()
    );

    if (i >= 5 && !hasAnyCell) {
      return;
    }

    total += requiredFields.length;
    for (const field of requiredFields) {
      const val = row[field];
      if (typeof val === 'string' && val.trim()) filled++;
    }
  });

  if (filled <= 0) {
    return { filled: 0, total, percent: 0 };
  }
  if (filled >= total) {
    return { filled: total, total, percent: 100 };
  }
  return {
    filled,
    total,
    percent: Math.max(1, Math.min(99, Math.round((filled / total) * 100))),
  };
}

interface PaperMissingOverlayRect {
  key: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

const PAPER_PDF_W = 595.2756;
const PAPER_PDF_H = 841.8898;
const PAPER_COLS = [36, 54, 108, 156, 192, 228, 292, 426, 560] as const;
const PAPER_ROW_TOP = 672;
const PAPER_ROW_HEIGHT = 78;

export function getPaperMissingRegions(
  missingItems: PaperMissingItem[]
): PaperMissingOverlayRect[] {
  const rects: PaperMissingOverlayRect[] = [];
  const toRect = (key: string, label: string, x: number, pdfTop: number, w: number, h: number) => {
    rects.push({
      key,
      label,
      left: (x / PAPER_PDF_W) * 100,
      top: ((PAPER_PDF_H - pdfTop) / PAPER_PDF_H) * 100,
      width: (w / PAPER_PDF_W) * 100,
      height: (h / PAPER_PDF_H) * 100,
    });
  };

  for (const item of missingItems) {
    if (item.kind === 'basics') {
      if (item.target === 'employee') toRect(item.key, item.label, 122, 787, 198, 20);
      else if (item.target === 'week') toRect(item.key, item.label, 363, 787, 186, 20);
      else if (item.target === 'foreman') toRect(item.key, item.label, 122, 765, 180, 20);
    } else if (item.kind === 'signature') {
      toRect(item.key, item.label, 382, 768, 176, 25);
    } else if (item.kind === 'day' && typeof item.day === 'number') {
      const topPdf = PAPER_ROW_TOP - item.day * PAPER_ROW_HEIGHT;
      const h = PAPER_ROW_HEIGHT - 1;
      if (item.isEmptyRow) {
        toRect(item.key, item.label, PAPER_COLS[1], topPdf, PAPER_COLS[8] - PAPER_COLS[1], h);
      } else if (item.field) {
        const colIdxMap: Partial<Record<keyof PaperDayRow, number>> = {
          start: 1,
          finish: 2,
          lodge: 3,
          hours: 4,
          location: 5,
          amWork: 6,
          pmWork: 7,
        };
        const col = colIdxMap[item.field];
        if (col !== undefined) {
          toRect(
            item.key,
            item.label,
            PAPER_COLS[col],
            topPdf,
            PAPER_COLS[col + 1] - PAPER_COLS[col],
            h
          );
        }
      }
    }
  }

  return rects;
}

interface PaperWorkSlotTarget {
  dayIndex: number;
  workSlot: 'amWork' | 'pmWork';
}

function getPaperRequiredWorkSlots(days: PaperDayRow[]): PaperWorkSlotTarget[] {
  const slots: PaperWorkSlotTarget[] = [];
  days.forEach((row, dayIndex) => {
    const hasAnyCell = Boolean(
      row.start.trim() ||
        row.finish.trim() ||
        row.lodge.trim() ||
        row.hours.trim() ||
        row.location.trim() ||
        row.amWork.trim() ||
        row.pmWork.trim()
    );
    if (dayIndex >= 5 && !hasAnyCell) return;
    slots.push({ dayIndex, workSlot: 'amWork' });
    slots.push({ dayIndex, workSlot: 'pmWork' });
  });
  return slots;
}

export function findNextMissingPaperWorkSlot(
  days: PaperDayRow[],
  after?: PaperWorkSlotTarget
): PaperWorkSlotTarget | null {
  const slots = getPaperRequiredWorkSlots(days);
  if (slots.length === 0) return null;

  const isMissing = (slot: PaperWorkSlotTarget) =>
    !(days[slot.dayIndex]?.[slot.workSlot]?.trim() ?? '');

  if (!after) {
    return slots.find(isMissing) ?? null;
  }

  const afterOrder = after.dayIndex * 2 + (after.workSlot === 'pmWork' ? 1 : 0);
  const forward = slots.find((slot) => {
    const order = slot.dayIndex * 2 + (slot.workSlot === 'pmWork' ? 1 : 0);
    return order > afterOrder && isMissing(slot);
  });
  if (forward) return forward;

  return (
    slots.find((slot) => {
      const order = slot.dayIndex * 2 + (slot.workSlot === 'pmWork' ? 1 : 0);
      return order < afterOrder && isMissing(slot);
    }) ?? null
  );
}

const PAPER_VIEW_MODE_KEY = 'spv-paper-app-view-mode-v1';
const DENZEL_MEMORY_STORAGE_KEY = 'spv-paper-app-denzel-memory-v1';
const DENZEL_CORRECTIONS_STORAGE_KEY = 'spv-paper-app-denzel-corrections-v1';
const DENZEL_CHAT_STORAGE_KEY = 'spv-paper-app-denzel-chat-v1';
const DENZEL_OFFLINE_QUEUE_STORAGE_KEY = 'spv-paper-app-denzel-offline-queue-v1';
export const DENZEL_BRAIN_UPDATED_EVENT = 'spv-denzel-brain-updated';

export function emitDenzelBrainUpdated(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(DENZEL_BRAIN_UPDATED_EVENT));
  } catch {
    // ignore
  }
}

export function loadDenzelOfflineQueue(): QueuedDenzelCommand[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DENZEL_OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is QueuedDenzelCommand =>
          Boolean(
            x &&
              typeof x === 'object' &&
              typeof (x as QueuedDenzelCommand).id === 'string' &&
              (typeof (x as QueuedDenzelCommand).text === 'string' ||
                typeof (x as QueuedDenzelCommand).audioBase64 === 'string')
          )
      )
      .slice(0, 10);
  } catch {
    return [];
  }
}

function saveDenzelOfflineQueue(items: QueuedDenzelCommand[]): void {
  if (typeof window === 'undefined') return;
  const trimmed = items.slice(-10);
  for (let start = 0; start <= trimmed.length; start++) {
    try {
      localStorage.setItem(DENZEL_OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(trimmed.slice(start)));
      emitDenzelBrainUpdated();
      return;
    } catch {
      // If quota exceeded by large base64 clips, drop oldest item and retry
    }
  }
}

export function enqueueDenzelOfflineCommand(cmd: {
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
}): QueuedDenzelCommand[] {
  const existing = loadDenzelOfflineQueue();
  const label = cmd.text?.trim()
    ? cmd.text.trim().slice(0, 60)
    : `Voice clip (${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`;
  const item: QueuedDenzelCommand = {
    id: `oq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    label,
    ...(cmd.text ? { text: cmd.text } : {}),
    ...(cmd.audioBase64 ? { audioBase64: cmd.audioBase64 } : {}),
    ...(cmd.audioMimeType ? { audioMimeType: cmd.audioMimeType } : {}),
  };
  const next = [...existing, item].slice(-10);
  saveDenzelOfflineQueue(next);
  return loadDenzelOfflineQueue();
}

export function removeDenzelOfflineCommand(id: string): QueuedDenzelCommand[] {
  const next = loadDenzelOfflineQueue().filter((x) => x.id !== id);
  saveDenzelOfflineQueue(next);
  return next;
}

export function clearDenzelOfflineQueue(): void {
  saveDenzelOfflineQueue([]);
}

export function loadPaperViewMode(): PaperViewMode {
  try {
    const raw = localStorage.getItem(PAPER_VIEW_MODE_KEY);
    return raw === 'cards' ? 'cards' : 'sheet';
  } catch {
    return 'sheet';
  }
}

export function savePaperViewMode(mode: PaperViewMode): void {
  try {
    localStorage.setItem(PAPER_VIEW_MODE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function loadDenzelMemoryList(): string[] {
  if (typeof window === 'undefined') return [];
  if (cachedDenzelMemory) return [...cachedDenzelMemory];
  try {
    const raw = localStorage.getItem(DENZEL_MEMORY_STORAGE_KEY);
    if (!raw) {
      cachedDenzelMemory = [];
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedDenzelMemory = [];
      return [];
    }
    const list = parsed
      .filter((x): x is string => typeof x === 'string')
      .map((x) => x.trim().slice(0, 180))
      .filter(Boolean)
      .slice(0, 50);
    cachedDenzelMemory = list;
    return [...list];
  } catch {
    return [];
  }
}

export function saveDenzelMemoryList(items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = items.slice(0, 50);
    cachedDenzelMemory = [...trimmed];
    localStorage.setItem(DENZEL_MEMORY_STORAGE_KEY, JSON.stringify(trimmed));
    emitDenzelBrainUpdated();
  } catch {
    // ignore storage errors
  }
}

export function loadDenzelCorrections(): DenzelCorrection[] {
  if (typeof window === 'undefined') return [];
  if (cachedDenzelCorrections) return cachedDenzelCorrections;
  try {
    const raw = localStorage.getItem(DENZEL_CORRECTIONS_STORAGE_KEY);
    if (!raw) {
      cachedDenzelCorrections = [];
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedDenzelCorrections = [];
      return [];
    }
    const normalized = parsed
      .filter(
        (x): x is DenzelCorrection =>
          Boolean(
            x &&
              typeof x === 'object' &&
              typeof (x as DenzelCorrection).wrongValue === 'string' &&
              typeof (x as DenzelCorrection).rightValue === 'string'
          )
      )
      .map((x) => ({
        id: typeof x.id === 'string' && x.id ? x.id : `cor-${Date.now()}`,
        wrongValue: x.wrongValue.trim().slice(0, 160),
        rightValue: x.rightValue.trim().slice(0, 160),
        fieldLabel: typeof x.fieldLabel === 'string' ? x.fieldLabel.trim().slice(0, 32) : 'Field',
        createdAt: typeof x.createdAt === 'string' ? x.createdAt : new Date().toISOString(),
        hits: typeof x.hits === 'number' && x.hits > 0 ? x.hits : 1,
      }))
      .filter((x) => x.wrongValue && x.rightValue)
      .slice(0, 30);
    cachedDenzelCorrections = normalized;
    return normalized;
  } catch {
    return [];
  }
}

export function saveDenzelCorrections(items: DenzelCorrection[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = items.slice(0, 30);
    cachedDenzelCorrections = trimmed;
    localStorage.setItem(DENZEL_CORRECTIONS_STORAGE_KEY, JSON.stringify(trimmed));
    emitDenzelBrainUpdated();
  } catch {
    // ignore storage errors
  }
}

export function recordDenzelCorrection(
  wrongValue: string,
  rightValue: string,
  fieldLabel: string
): DenzelCorrection[] {
  const wrongClean = wrongValue.trim().slice(0, 160);
  const rightClean = rightValue.trim().slice(0, 160);
  if (!wrongClean || !rightClean) return loadDenzelCorrections();
  if (wrongClean.toLowerCase() === rightClean.toLowerCase()) return loadDenzelCorrections();

  const current = loadDenzelCorrections();
  const wrongLower = wrongClean.toLowerCase();
  const existingIdx = current.findIndex(
    (c) =>
      c.wrongValue.toLowerCase() === wrongLower &&
      c.fieldLabel.toLowerCase() === fieldLabel.trim().toLowerCase()
  );

  const entry: DenzelCorrection = {
    id:
      existingIdx >= 0
        ? current[existingIdx].id
        : `cor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    wrongValue: wrongClean,
    rightValue: rightClean,
    fieldLabel: fieldLabel.trim().slice(0, 32) || 'Field',
    createdAt: new Date().toISOString(),
    hits: existingIdx >= 0 ? (current[existingIdx].hits ?? 1) + 1 : 1,
  };

  const next = [entry, ...current.filter((c) => c.id !== entry.id)].slice(0, 30);
  saveDenzelCorrections(next);
  return next;
}

export function loadDenzelChatHistory(): DenzelChatTurn[] {
  if (typeof window === 'undefined') return [];
  const cutoff = Date.now() - 45 * 60 * 1000;
  if (cachedDenzelChat) {
    const fresh = cachedDenzelChat.filter((x) => x.timestamp >= cutoff).slice(-8);
    cachedDenzelChat = fresh;
    return fresh;
  }
  try {
    const raw = localStorage.getItem(DENZEL_CHAT_STORAGE_KEY);
    if (!raw) {
      cachedDenzelChat = [];
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedDenzelChat = [];
      return [];
    }
    const filtered = parsed
      .filter(
        (x): x is DenzelChatTurn =>
          Boolean(
            x &&
              typeof x === 'object' &&
              ((x as DenzelChatTurn).role === 'user' || (x as DenzelChatTurn).role === 'denzel') &&
              typeof (x as DenzelChatTurn).text === 'string' &&
              typeof (x as DenzelChatTurn).timestamp === 'number' &&
              (x as DenzelChatTurn).timestamp >= cutoff
          )
      )
      .slice(-8);
    cachedDenzelChat = filtered;
    return filtered;
  } catch {
    return [];
  }
}

export function appendDenzelChatTurns(turns: DenzelChatTurn[]): DenzelChatTurn[] {
  if (typeof window === 'undefined') return [];
  const existing = loadDenzelChatHistory();
  const next = [...existing, ...turns].slice(-8);
  cachedDenzelChat = next;
  try {
    localStorage.setItem(DENZEL_CHAT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function clearDenzelChatHistory(): void {
  if (typeof window === 'undefined') return;
  cachedDenzelChat = [];
  try {
    localStorage.removeItem(DENZEL_CHAT_STORAGE_KEY);
    emitDenzelBrainUpdated();
  } catch {
    // ignore
  }
}

export const DENZEL_COMMAND_LOG_KEY = 'spv-paper-app-denzel-command-log-v1';
export const DENZEL_RUN_TEXT_COMMAND_EVENT = 'spv-denzel-run-text-command';
const MAX_COMMAND_LOG_ITEMS = 40;

export interface DenzelCommandLogItem {
  id: string;
  timestamp: number;
  command: string;
  reply: string;
  summary?: string;
  source: 'voice' | 'text' | 'local';
}

export function loadDenzelCommandLog(): DenzelCommandLogItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DENZEL_COMMAND_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is DenzelCommandLogItem =>
          Boolean(
            x &&
              typeof x === 'object' &&
              typeof (x as DenzelCommandLogItem).id === 'string' &&
              typeof (x as DenzelCommandLogItem).command === 'string' &&
              typeof (x as DenzelCommandLogItem).timestamp === 'number'
          )
      )
      .slice(0, MAX_COMMAND_LOG_ITEMS);
  } catch {
    return [];
  }
}

export function appendDenzelCommandLog(entry: {
  command: string;
  reply: string;
  summary?: string;
  source: 'voice' | 'text' | 'local';
}): DenzelCommandLogItem[] {
  if (typeof window === 'undefined') return [];
  const cleanCmd = entry.command.trim().slice(0, 260);
  if (!cleanCmd) return loadDenzelCommandLog();
  const item: DenzelCommandLogItem = {
    id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    command: cleanCmd,
    reply: entry.reply.trim().slice(0, 280),
    summary: entry.summary ? entry.summary.trim().slice(0, 200) : undefined,
    source: entry.source,
  };
  const current = loadDenzelCommandLog();
  const next = [item, ...current].slice(0, MAX_COMMAND_LOG_ITEMS);
  try {
    localStorage.setItem(DENZEL_COMMAND_LOG_KEY, JSON.stringify(next));
    emitDenzelBrainUpdated();
  } catch {
    // ignore storage errors
  }
  return next;
}

export function removeDenzelCommandLogItem(id: string): DenzelCommandLogItem[] {
  if (typeof window === 'undefined') return [];
  const next = loadDenzelCommandLog().filter((item) => item.id !== id);
  try {
    localStorage.setItem(DENZEL_COMMAND_LOG_KEY, JSON.stringify(next));
    emitDenzelBrainUpdated();
  } catch {
    // ignore storage errors
  }
  return next;
}

export function clearDenzelCommandLog(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(DENZEL_COMMAND_LOG_KEY);
    emitDenzelBrainUpdated();
  } catch {
    // ignore storage errors
  }
}

export function dispatchDenzelTextCommand(text: string): void {
  if (typeof window === 'undefined') return;
  const clean = text.trim();
  if (!clean) return;
  window.dispatchEvent(new CustomEvent(DENZEL_RUN_TEXT_COMMAND_EVENT, { detail: { text: clean } }));
}

export function buildLearnedPatternsFromHistory(
  history: PaperSavedWeek[],
  currentSheet: PaperSheetData
): {
  knownForemen: string[];
  knownEmployee: string;
} {
  const foremenSet = new Set<string>();
  let knownEmployee = currentSheet.employee.trim();

  const inspectSheet = (s: PaperSheetData) => {
    if (!knownEmployee && s.employee.trim()) knownEmployee = s.employee.trim();
    if (s.foreman.trim()) foremenSet.add(s.foreman.trim());
  };

  inspectSheet(currentSheet);
  for (const wk of history.slice(0, 6)) {
    inspectSheet(wk.sheet);
  }

  return {
    knownForemen: Array.from(foremenSet).slice(0, 6),
    knownEmployee,
  };
}

const DENZEL_WEEKLY_TEMPLATES_KEY = 'spv-paper-app-denzel-weekly-templates-v1';
const MAX_WEEKLY_TEMPLATES = 200;

function stripLinksAndSanitizeWork(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 350);
}

function hasDayActivityForTemplate(row: PaperDayRow | undefined): boolean {
  if (!row) return false;
  return Boolean(
    row.start.trim() ||
      row.finish.trim() ||
      row.hours.trim() ||
      row.lodge.trim() ||
      row.location.trim() ||
      row.amWork.trim() ||
      row.pmWork.trim()
  );
}

function isContinuedMorningPhrase(text: string): boolean {
  return /^continued\s+with\s+(?:the\s+)?morning['’]?s?\s+work\.?$/i.test(text.trim());
}

function normalizeWorkSignatureToken(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function extractRecurringWorks(days: DenzelWeeklyTemplateDay[]): string[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const day of days) {
    const candidates = [day.amWork, day.pmWork];
    for (const raw of candidates) {
      const clean = raw.trim();
      if (!clean || isContinuedMorningPhrase(clean)) continue;
      const key = normalizeWorkSignatureToken(clean);
      const prev = counts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(key, { label: clean, count: 1 });
      }
    }
  }
  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((x) => x.label);
}

function buildWeeklyTemplateSummary(days: DenzelWeeklyTemplateDay[]): string {
  return days
    .map((d) => {
      const am = d.amWork.trim();
      const pm = d.pmWork.trim();
      if (isContinuedMorningPhrase(pm)) {
        return `${d.dayName}: ${am}`;
      }
      return `${d.dayName}: AM ${am} / PM ${pm}`;
    })
    .join(' · ')
    .slice(0, 420);
}

function getNextTemplateName(existing: DenzelWeeklyTemplate[]): string {
  let maxNum = 0;
  for (const tpl of existing) {
    const m = /^Template\s+(\d+)$/i.exec(tpl.name.trim());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `Template ${String(maxNum + 1).padStart(3, '0')}`;
}

export function loadDenzelWeeklyTemplates(): DenzelWeeklyTemplate[] {
  if (typeof window === 'undefined') return [];
  if (cachedWeeklyTemplates) return cachedWeeklyTemplates;
  try {
    const raw = localStorage.getItem(DENZEL_WEEKLY_TEMPLATES_KEY);
    if (!raw) {
      cachedWeeklyTemplates = [];
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedWeeklyTemplates = [];
      return [];
    }
    const normalized = parsed
      .filter(
        (x): x is DenzelWeeklyTemplate =>
          Boolean(
            x &&
              typeof x === 'object' &&
              typeof (x as DenzelWeeklyTemplate).name === 'string' &&
              Array.isArray((x as DenzelWeeklyTemplate).days)
          )
      )
      .map((x, idx) => {
        const cleanDays: DenzelWeeklyTemplateDay[] = x.days
          .filter(
            (d): d is DenzelWeeklyTemplateDay =>
              Boolean(
                d &&
                  typeof d === 'object' &&
                  typeof d.dayIndex === 'number' &&
                  typeof d.amWork === 'string' &&
                  typeof d.pmWork === 'string'
              )
          )
          .map((d) => ({
            dayIndex: Math.trunc(d.dayIndex),
            dayName:
              typeof d.dayName === 'string' && d.dayName.trim()
                ? d.dayName.trim()
                : PAPER_SHORT_DAYS[Math.trunc(d.dayIndex)] ?? `D${Math.trunc(d.dayIndex) + 1}`,
            amWork: stripLinksAndSanitizeWork(d.amWork),
            pmWork: stripLinksAndSanitizeWork(d.pmWork),
          }))
          .filter((d) => d.dayIndex >= 0 && d.dayIndex <= 6 && d.amWork && d.pmWork);

        const signature =
          typeof x.signature === 'string' && x.signature.trim()
            ? x.signature.trim()
            : cleanDays
                .map(
                  (d) =>
                    `${d.dayIndex}:${normalizeWorkSignatureToken(d.amWork)}|${normalizeWorkSignatureToken(d.pmWork)}`
                )
                .join('||');

        const recurringWorks = Array.isArray(x.recurringWorks)
          ? x.recurringWorks
              .filter((r): r is string => typeof r === 'string' && Boolean(r.trim()))
              .map((r) => stripLinksAndSanitizeWork(r))
              .filter(Boolean)
              .slice(0, 6)
          : extractRecurringWorks(cleanDays);

        return {
          id: typeof x.id === 'string' && x.id ? x.id : `wtpl-${idx}-${Date.now()}`,
          name: x.name.trim() || `Template ${String(idx + 1).padStart(3, '0')}`,
          signature,
          dayCount: cleanDays.length,
          days: cleanDays,
          recurringWorks,
          summary:
            typeof x.summary === 'string' && x.summary.trim()
              ? x.summary.trim()
              : buildWeeklyTemplateSummary(cleanDays),
          confirmedCount:
            typeof x.confirmedCount === 'number' && x.confirmedCount > 0 ? x.confirmedCount : 1,
          createdAt: typeof x.createdAt === 'string' ? x.createdAt : new Date().toISOString(),
          lastConfirmedAt:
            typeof x.lastConfirmedAt === 'string'
              ? x.lastConfirmedAt
              : typeof x.createdAt === 'string'
                ? x.createdAt
                : new Date().toISOString(),
        };
      })
      .filter((x) => x.days.length >= 5)
      .slice(0, MAX_WEEKLY_TEMPLATES);
    cachedWeeklyTemplates = normalized;
    return normalized;
  } catch {
    return [];
  }
}

function saveDenzelWeeklyTemplates(items: DenzelWeeklyTemplate[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = items.slice(0, MAX_WEEKLY_TEMPLATES);
    cachedWeeklyTemplates = trimmed;
    localStorage.setItem(DENZEL_WEEKLY_TEMPLATES_KEY, JSON.stringify(trimmed));
    emitDenzelBrainUpdated();
  } catch {
    // ignore storage errors
  }
}

export function recordConfirmedWeeklyTemplate(
  sheet: PaperSheetData
): { template: DenzelWeeklyTemplate; isNew: boolean } | null {
  if (!sheet || !Array.isArray(sheet.days) || sheet.days.length < 5) return null;

  const collectedDays: DenzelWeeklyTemplateDay[] = [];
  for (let i = 0; i < 7; i++) {
    const row = sheet.days[i];
    const isWeekday = i <= 4;
    const activeWeekend = i >= 5 && hasDayActivityForTemplate(row);

    if (!isWeekday && !activeWeekend) continue;

    const amWork = stripLinksAndSanitizeWork(row?.amWork ?? '');
    const pmWork = stripLinksAndSanitizeWork(row?.pmWork ?? '');

    // Must be a full, verified week: every worked day (all Mon-Fri + any active Sat/Sun) needs both AM and PM work.
    if (!amWork || !pmWork) {
      return null;
    }

    collectedDays.push({
      dayIndex: i,
      dayName: PAPER_SHORT_DAYS[i] ?? `D${i + 1}`,
      amWork,
      pmWork,
    });
  }

  if (collectedDays.length < 5) return null;

  const signature = collectedDays
    .map(
      (d) =>
        `${d.dayIndex}:${normalizeWorkSignatureToken(d.amWork)}|${normalizeWorkSignatureToken(d.pmWork)}`
    )
    .join('||');

  const nowIso = new Date().toISOString();
  const existing = loadDenzelWeeklyTemplates();
  const matchIdx = existing.findIndex((t) => t.signature === signature);

  if (matchIdx >= 0) {
    const updated: DenzelWeeklyTemplate = {
      ...existing[matchIdx],
      confirmedCount: (existing[matchIdx].confirmedCount ?? 1) + 1,
      lastConfirmedAt: nowIso,
    };
    const next = existing.map((t, i) => (i === matchIdx ? updated : t));
    saveDenzelWeeklyTemplates(next);
    return { template: updated, isNew: false };
  }

  const created: DenzelWeeklyTemplate = {
    id: `wtpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: getNextTemplateName(existing),
    signature,
    dayCount: collectedDays.length,
    days: collectedDays,
    recurringWorks: extractRecurringWorks(collectedDays),
    summary: buildWeeklyTemplateSummary(collectedDays),
    confirmedCount: 1,
    createdAt: nowIso,
    lastConfirmedAt: nowIso,
  };

  // Preserve all existing older templates; append new template without evicting earlier patterns.
  const next = [...existing, created].slice(-MAX_WEEKLY_TEMPLATES);
  saveDenzelWeeklyTemplates(next);
  return { template: created, isNew: true };
}

export function removeDenzelWeeklyTemplateById(id: string): DenzelWeeklyTemplate[] {
  if (!id) return loadDenzelWeeklyTemplates();
  const current = loadDenzelWeeklyTemplates();
  const next = current.filter((t) => t.id !== id);
  if (next.length !== current.length) {
    saveDenzelWeeklyTemplates(next);
  }
  return next;
}

export function applyWeeklyTemplateToSheet(
  sheet: PaperSheetData,
  template: DenzelWeeklyTemplate,
  mode: 'empty-only' | 'replace' = 'empty-only'
): { nextSheet: PaperSheetData; appliedCount: number } {
  const next = clonePaperSheet(sheet);
  let appliedCount = 0;

  for (const tplDay of template.days) {
    const row = next.days[tplDay.dayIndex];
    if (!row) continue;

    const nextAm = stripLinksAndSanitizeWork(tplDay.amWork);
    const nextPm = stripLinksAndSanitizeWork(tplDay.pmWork);
    let touched = false;

    if (nextAm && (mode === 'replace' || !row.amWork.trim())) {
      if (row.amWork.trim() !== nextAm) {
        row.amWork = nextAm;
        touched = true;
      }
    }

    if (nextPm && (mode === 'replace' || !row.pmWork.trim())) {
      if (row.pmWork.trim() !== nextPm) {
        row.pmWork = nextPm;
        touched = true;
      }
    }

    if (touched) appliedCount += 1;
  }

  return { nextSheet: next, appliedCount };
}

export function parseWeekCommencingMonthKey(
  weekCommencing: string,
  fallbackSavedAt?: string
): { monthKey: string; monthLabel: string; sortDateMs: number } {
  const trimmed = weekCommencing.trim();
  let parsed: Date | null = null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = new Date(`${trimmed}T12:00:00`);
    if (!Number.isNaN(d.getTime())) parsed = d;
  } else {
    const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(trimmed);
    if (slash) {
      const day = Number.parseInt(slash[1], 10);
      const month = Number.parseInt(slash[2], 10);
      const yearRaw = Number.parseInt(slash[3], 10);
      const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
      const d = new Date(year, month - 1, day, 12, 0, 0);
      if (!Number.isNaN(d.getTime())) parsed = d;
    } else if (trimmed) {
      const d = new Date(trimmed);
      if (!Number.isNaN(d.getTime())) parsed = d;
    }
  }

  if (!parsed && fallbackSavedAt) {
    const fb = new Date(fallbackSavedAt);
    if (!Number.isNaN(fb.getTime())) parsed = fb;
  }

  const finalDate = parsed ?? new Date();
  const y = finalDate.getFullYear();
  const m = finalDate.getMonth() + 1;
  const monthKey = `${y}-${String(m).padStart(2, '0')}`;
  const monthLabel = finalDate.toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
  });
  return { monthKey, monthLabel, sortDateMs: finalDate.getTime() };
}



