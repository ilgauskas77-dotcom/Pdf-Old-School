interface CfEnv {
  GEMINI_API_KEY?: string;
}

interface CfPagesContext {
  request: Request;
  env: CfEnv;
}

interface IncomingDayRow {
  start?: string;
  finish?: string;
  lodge?: string;
  hours?: string;
  location?: string;
  amWork?: string;
  pmWork?: string;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiCandidate {
  content?: {
    parts?: GeminiPart[];
  };
}

interface GeminiGenerateResponse {
  candidates?: GeminiCandidate[];
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function sanitizeShortString(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function normalizeAudioMimeType(raw: string): string | null {
  const cleaned = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!cleaned.startsWith('audio/')) return null;
  const allowed = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/m4a',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/ogg',
    'audio/aac',
    'audio/flac',
    'audio/x-m4a',
  ]);
  return allowed.has(cleaned) ? cleaned : null;
}

function formatCompactSheetSummary(label: string, sheetRaw: unknown): string {
  const sheet =
    sheetRaw && typeof sheetRaw === 'object' ? (sheetRaw as Record<string, unknown>) : {};
  const employee = sanitizeShortString(sheet.employee, 80) || '(empty)';
  const foreman = sanitizeShortString(sheet.foreman, 80) || '(empty)';
  const weekCommencing = sanitizeShortString(sheet.weekCommencing, 40) || '(empty)';
  const rawDays = Array.isArray(sheet.days) ? sheet.days : [];

  const dayLines = DAY_NAMES.map((dayName, idx) => {
    const r = (rawDays[idx] && typeof rawDays[idx] === 'object'
      ? rawDays[idx]
      : {}) as IncomingDayRow;
    const parts: string[] = [];
    const s = sanitizeShortString(r.start, 16);
    const f = sanitizeShortString(r.finish, 16);
    if (s || f) parts.push(`t=${s || '?'}-${f || '?'}`);
    const hrs = sanitizeShortString(r.hours, 16);
    if (hrs) parts.push(`h=${hrs}`);
    const lodge = sanitizeShortString(r.lodge, 16);
    if (lodge) parts.push(`lodge=${lodge}`);
    const siteVal = sanitizeShortString(r.location, 180).replace(/\r?\n+/g, ' \\n ');
    const amVal = sanitizeShortString(r.amWork, 350);
    const pmVal = sanitizeShortString(r.pmWork, 350);
    parts.push(`site=${siteVal ? `"${siteVal}"` : '(blank)'}`);
    parts.push(`AM=${amVal ? `"${amVal}"` : '(blank)'}`);
    parts.push(`PM=${pmVal ? `"${pmVal}"` : '(blank)'}`);
    return `  ${idx}(${dayName}): ${parts.join(', ')}`;
  });

  return [
    `${label}: employee="${employee}", week="${weekCommencing}", foreman="${foreman}"`,
    ...dayLines,
  ].join('\n');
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

function normalizeSiteLocation(raw: string): string {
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

function normalizeDayUpdates(
  dayUpdates: unknown[],
  sheetRaw: unknown
): Record<string, unknown>[] {
  const sheetObj =
    sheetRaw && typeof sheetRaw === 'object' ? (sheetRaw as Record<string, unknown>) : {};
  const existingDays = Array.isArray(sheetObj.days) ? sheetObj.days : [];

  return dayUpdates
    .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === 'object'))
    .map((item) => {
      const nextItem = { ...item };
      if (typeof nextItem.location === 'string' && nextItem.location.trim()) {
        nextItem.location = normalizeSiteLocation(nextItem.location);
      }

      const idx = typeof nextItem.dayIndex === 'number' ? Math.trunc(nextItem.dayIndex) : -1;
      if (idx < 0 || idx > 6) return nextItem;
      const existingRow = (existingDays[idx] && typeof existingDays[idx] === 'object'
        ? existingDays[idx]
        : {}) as IncomingDayRow;
      const hasExistingAm = Boolean(sanitizeShortString(existingRow.amWork, 350));
      const hasNewAm = Boolean(sanitizeShortString(nextItem.amWork, 350));
      const pmStr = sanitizeShortString(nextItem.pmWork, 350);
      if (/continued with the morning/i.test(pmStr) && !hasNewAm && !hasExistingAm) {
        return {
          ...nextItem,
          amWork: 'Continued with the scheduled site works.',
        };
      }
      return nextItem;
    });
}

class GeminiHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function callGeminiRest(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
  maxAttempts = 2
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
      });

      const data = (await resp.json().catch(() => ({}))) as GeminiGenerateResponse;
      if (!resp.ok) {
        const msg = data.error?.message || `Gemini API error (${resp.status})`;
        if (attempt < maxAttempts && (resp.status === 429 || resp.status >= 500)) {
          await new Promise((r) => setTimeout(r, 300 * attempt));
          continue;
        }
        throw new GeminiHttpError(resp.status, msg);
      }

      const parts = data.candidates?.[0]?.content?.parts ?? [];
      return parts
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text as string)
        .join('')
        .trim();
    } catch (err) {
      lastError = err;
      if (err instanceof GeminiHttpError) throw err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 300 * attempt));
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

export const onRequestPost = async (context: CfPagesContext): Promise<Response> => {
  const apiKey = context.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'GEMINI_API_KEY is not configured yet. Add GEMINI_API_KEY in Cloudflare Pages > Settings > Variables and Secrets, then redeploy.',
      },
      500
    );
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed = await context.request.json();
    if (parsed && typeof parsed === 'object') {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const userText = sanitizeShortString(body.text, 2000);
  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
  const rawMime = typeof body.audioMimeType === 'string' ? body.audioMimeType : '';
  const audioMimeType = audioBase64 ? normalizeAudioMimeType(rawMime) : null;

  if (!userText && !audioBase64) {
    return jsonResponse({ error: 'Please record a voice command.' }, 400);
  }

  if (audioBase64 && (!audioMimeType || audioBase64.length > 8_000_000)) {
    return jsonResponse({ error: 'Invalid or oversized audio recording.' }, 400);
  }

  try {
    const sitePresets = Array.isArray(body.sitePresets)
      ? body.sitePresets
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 100))
          .filter(Boolean)
          .slice(0, 35)
      : [];

    const workPresets = Array.isArray(body.workPresets)
      ? body.workPresets
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 140))
          .filter(Boolean)
          .slice(0, 45)
      : [];

    const memoryNotes = Array.isArray(body.memory)
      ? body.memory
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 160))
          .filter(Boolean)
          .slice(0, 20)
      : [];

    const sheetStatusObj =
      body.sheetStatus && typeof body.sheetStatus === 'object'
        ? (body.sheetStatus as Record<string, unknown>)
        : null;
    const statusSummary = sheetStatusObj
      ? `Status: sorted=${Boolean(sheetStatusObj.isSorted)}, hrs="${sanitizeShortString(sheetStatusObj.hoursDisplay, 24)}", lodge="${sanitizeShortString(sheetStatusObj.lodgeDisplay, 24)}", sig=${Boolean(sheetStatusObj.hasSignature)}, missing=${Number(sheetStatusObj.missingCount) || 0}${
          Array.isArray(sheetStatusObj.missingLabels) && sheetStatusObj.missingLabels.length
            ? ` [${sheetStatusObj.missingLabels
                .filter((x): x is string => typeof x === 'string')
                .slice(0, 10)
                .join('; ')}]`
            : ''
        }`
      : '';

    const lastWeekSummary =
      body.lastSavedWeek && typeof body.lastSavedWeek === 'object'
        ? formatCompactSheetSummary('Last saved week', body.lastSavedWeek)
        : '';

    const contextText = [
      formatCompactSheetSummary('Current sheet', body.sheet),
      lastWeekSummary,
      statusSummary,
      sitePresets.length ? `Sites: ${sitePresets.join(' | ')}` : '',
      workPresets.length ? `Tasks: ${workPresets.join(' | ')}` : '',
      memoryNotes.length ? `Memory: ${memoryNotes.join(' | ')}` : '',
      userText ? `Message: ${userText}` : 'Listen to the attached voice command and fill/update the sheet.',
    ]
      .filter(Boolean)
      .join('\n');

    const systemInstruction = `You are Denzel, a fast, cheeky AI mate from Birmingham (Brummie) helping a UK shopfitter fill their GranSheet timesheet.
Listen to the attached voice clip (or text) in Lithuanian, English, or mixed site slang ("Icelande Hule", "Spare Lidse", "Kognitoj Jorke", "job number 5620", "lodge 50", "dariau duris", "lubas", "grindis", "nuo 7 iki 19").

RULES:
1. Weekdays: 0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun.
2. SITE BOX (location): Main clients are Spar, Iceland, Cognita (or any named site). ALWAYS include the UK/England city/town in standard English spelling on Line 1 (convert Lithuanian endings e.g. Hule->Hull, Lidse->Leeds, Jorke->York, Londone->London, Mančesteryje->Manchester -> "Iceland Hull", "Spar Leeds", "Cognita York"). If a job number (typically 4 digits e.g. 5620, 2056) is spoken, put it on Line 2 (\\n) as "Job No: 5620" (e.g. "Iceland Hull\\nJob No: 5620"). No trailing period on location, and never drop spoken city or job number to match a bare preset.
3. WORK BOXES (amWork, pmWork): crisp, clean UK shopfitting English ending with a period (e.g. "Fitted doors and ironmongery."). Match saved task names when fitting. NEVER put slang inside PDF fields.
4. WORK SPLIT: If describing day work while AM is (blank) and not afternoon-only, put English task in "amWork" AND "Continued with the morning’s work." in "pmWork" (or split two tasks across amWork/pmWork). Never set pmWork="Continued with the morning’s work." with an empty amWork when AM is (blank).
5. COPY / WEEKS: For copy/repeat commands ("kopijuok...", "tas pats kaip...", "pildyk kaip praeitą savaitę"), read from "Current sheet" or "Last saved week" and emit full dayUpdates.
   - "Standartinė / 5 dienų / standard week" (5 days, dayIndex 0..4): Mon-Thu (0..3) start="07:00", finish="19:00", hours="11h", lodge="£50"; Fri (4) start="07:00", finish="16:30", hours="8.5h", lodge="" (NO lodge on Friday; Sat-Sun off).
   - "Ilga / 7 dienų / long week" (all 7 days, dayIndex 0..6): Mon-Sun (0..6) start="07:00", finish="19:00", hours="11h", lodge="£50" on all 7 days (77h & £350 total).
   - Week date shifts: headerUpdates.weekOffset (0..-3).
6. OVERWRITE: overwriteConfirmed=true ONLY if explicitly told to change/replace/overwrite; else false.
7. TIMES/LODGE: 24h HH:MM. Never invent times if unmentioned. Lodge as "£50".
8. MEMORY: "Atsimink/remember" -> memorySave; "pamiršk/forget" -> memoryForget.
9. ACTIONS: "check" (patikrink/missing), "share" (siųsk PDF), "preview" (peržiūrėti PDF), else "none".
10. REPLY: 1-2 short, funny Brummie street-slang sentences ("Alright bab", "our kid", "bostin'", "proper grafting", "sorted"). Use colloquial Lithuanian + Brummie slang if user spoke Lithuanian, or pure Brummie English if English.`;

    const parseSchema = {
      type: 'OBJECT',
      properties: {
        reply: { type: 'STRING' },
        action: { type: 'STRING' },
        memorySave: { type: 'ARRAY', items: { type: 'STRING' } },
        memoryForget: { type: 'ARRAY', items: { type: 'STRING' } },
        headerUpdates: {
          type: 'OBJECT',
          properties: {
            employee: { type: 'STRING' },
            foreman: { type: 'STRING' },
            weekOffset: { type: 'INTEGER' },
          },
        },
        dayUpdates: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              dayIndex: { type: 'INTEGER' },
              start: { type: 'STRING' },
              finish: { type: 'STRING' },
              lodge: { type: 'STRING' },
              hours: { type: 'STRING' },
              location: { type: 'STRING' },
              amWork: { type: 'STRING' },
              pmWork: { type: 'STRING' },
              clearDay: { type: 'BOOLEAN' },
              clearJobs: { type: 'BOOLEAN' },
              overwriteConfirmed: { type: 'BOOLEAN' },
            },
            propertyOrdering: [
              'dayIndex',
              'start',
              'finish',
              'lodge',
              'hours',
              'location',
              'amWork',
              'pmWork',
              'clearDay',
              'clearJobs',
              'overwriteConfirmed',
            ],
            required: ['dayIndex'],
          },
        },
      },
      required: ['reply', 'dayUpdates'],
    };

    const userParts: Record<string, unknown>[] = [];
    if (audioBase64 && audioMimeType) {
      userParts.push({
        inlineData: {
          mimeType: audioMimeType,
          data: audioBase64,
        },
      });
    }
    userParts.push({ text: contextText });

    const rawJson = await callGeminiRest(apiKey, 'gemini-3.5-flash-lite', {
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      contents: [
        {
          role: 'user',
          parts: userParts,
        },
      ],
      generationConfig: {
        thinkingConfig: { thinkingLevel: 'MINIMAL' },
        responseMimeType: 'application/json',
        responseSchema: parseSchema,
      },
    });

    const parsed = JSON.parse(rawJson || '{}') as Record<string, unknown>;
    const fixedUpdates = normalizeDayUpdates(
      Array.isArray(parsed.dayUpdates) ? parsed.dayUpdates : [],
      body.sheet
    );

    const rawAction = typeof parsed.action === 'string' ? parsed.action.trim().toLowerCase() : 'none';
    const action =
      rawAction === 'check' || rawAction === 'share' || rawAction === 'preview'
        ? rawAction
        : 'none';

    return jsonResponse({
      reply: typeof parsed.reply === 'string' ? parsed.reply : 'Sorted, bab!',
      action,
      memorySave: Array.isArray(parsed.memorySave)
        ? parsed.memorySave.filter((x): x is string => typeof x === 'string')
        : undefined,
      memoryForget: Array.isArray(parsed.memoryForget)
        ? parsed.memoryForget.filter((x): x is string => typeof x === 'string')
        : undefined,
      headerUpdates:
        parsed.headerUpdates && typeof parsed.headerUpdates === 'object'
          ? parsed.headerUpdates
          : undefined,
      dayUpdates: fixedUpdates,
    });
  } catch (err) {
    if (err instanceof GeminiHttpError) {
      if (err.status === 403 || err.message.includes('API_KEY_INVALID')) {
        return jsonResponse(
          { error: 'Gemini API key error. Please check your GEMINI_API_KEY secret.' },
          400
        );
      }
      if (err.status === 429) {
        return jsonResponse(
          { error: 'Too many requests right now. Please wait a moment and try again.' },
          429
        );
      }
      const safeStatus = err.status >= 400 && err.status < 500 && err.status !== 403 ? err.status : 500;
      return jsonResponse({ error: err.message }, safeStatus);
    }

    return jsonResponse(
      {
        error:
          err instanceof Error ? err.message : 'Assistant request failed. Please try again.',
      },
      500
    );
  }
};
