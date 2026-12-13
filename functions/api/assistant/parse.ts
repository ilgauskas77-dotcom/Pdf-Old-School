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

interface IncomingHistoryItem {
  role: 'user' | 'assistant';
  text: string;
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

const DAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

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

function formatCurrentSheetSummary(sheetRaw: unknown): string {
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
    if (sanitizeShortString(r.start, 16) || sanitizeShortString(r.finish, 16)) {
      parts.push(
        `time=${sanitizeShortString(r.start, 16) || '?'}-${sanitizeShortString(r.finish, 16) || '?'}`
      );
    }
    if (sanitizeShortString(r.hours, 16)) parts.push(`hours=${sanitizeShortString(r.hours, 16)}`);
    if (sanitizeShortString(r.lodge, 16)) parts.push(`lodge=${sanitizeShortString(r.lodge, 16)}`);
    const siteVal = sanitizeShortString(r.location, 180);
    const amVal = sanitizeShortString(r.amWork, 350);
    const pmVal = sanitizeShortString(r.pmWork, 350);
    parts.push(`site=${siteVal ? `"${siteVal}"` : '(blank)'}`);
    parts.push(`AM=${amVal ? `"${amVal}"` : '(blank)'}`);
    parts.push(`PM=${pmVal ? `"${pmVal}"` : '(blank)'}`);
    return `  ${idx} (${dayName}): ${parts.join(', ')}`;
  });

  return [
    `Header: employee="${employee}", weekCommencing="${weekCommencing}", foreman="${foreman}"`,
    'Days:',
    ...dayLines,
  ].join('\n');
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
          await new Promise((r) => setTimeout(r, 450 * attempt));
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
        await new Promise((r) => setTimeout(r, 450 * attempt));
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
          'GEMINI_API_KEY is not configured yet. Add GEMINI_API_KEY in Cloudflare Pages > Settings > Variables and Secrets (or Settings > Secrets), then redeploy.',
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

  let userText = sanitizeShortString(body.text, 2000);
  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
  const rawMime = typeof body.audioMimeType === 'string' ? body.audioMimeType : '';
  const audioMimeType = audioBase64 ? normalizeAudioMimeType(rawMime) : null;

  if (!userText && !audioBase64) {
    return jsonResponse({ error: 'Please record a voice note or type a message.' }, 400);
  }

  if (audioBase64 && (!audioMimeType || audioBase64.length > 10_000_000)) {
    return jsonResponse({ error: 'Invalid or oversized audio recording.' }, 400);
  }

  try {
    let transcript = '';
    if (audioBase64 && audioMimeType) {
      transcript = await callGeminiRest(apiKey, 'gemini-3.5-transcribe', {
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: audioMimeType,
                  data: audioBase64,
                },
              },
              {
                text: 'Transcribe this speech accurately in the exact language spoken (Lithuanian or English, including construction/shopfitting terms, weekdays, times, lodge amounts, and UK retail site names like Spar, Iceland, Cognita). Return only the transcribed words without extra commentary.',
              },
            ],
          },
        ],
      });

      if (!transcript) {
        return jsonResponse(
          { error: 'Could not catch any speech from the recording. Please try speaking again.' },
          422
        );
      }
      userText = userText ? `${userText}\n${transcript}` : transcript;
    }

    const sitePresets = Array.isArray(body.sitePresets)
      ? body.sitePresets
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 60)
      : [];

    const workPresets = Array.isArray(body.workPresets)
      ? body.workPresets
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 220))
          .filter(Boolean)
          .slice(0, 100)
      : [];

    const memoryNotes = Array.isArray(body.memory)
      ? body.memory
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 180))
          .filter(Boolean)
          .slice(0, 25)
      : [];

    const sheetStatusObj =
      body.sheetStatus && typeof body.sheetStatus === 'object'
        ? (body.sheetStatus as Record<string, unknown>)
        : null;
    const statusSummary = sheetStatusObj
      ? `Sheet review status: isSorted=${Boolean(sheetStatusObj.isSorted)}, totalHours="${sanitizeShortString(sheetStatusObj.hoursDisplay, 32)}", totalLodge="${sanitizeShortString(sheetStatusObj.lodgeDisplay, 32)}", hasSignature=${Boolean(sheetStatusObj.hasSignature)}, missingCount=${Number(sheetStatusObj.missingCount) || 0}${
          Array.isArray(sheetStatusObj.missingLabels) && sheetStatusObj.missingLabels.length
            ? `, missing=[${sheetStatusObj.missingLabels
                .filter((x): x is string => typeof x === 'string')
                .slice(0, 14)
                .join('; ')}]`
            : ''
        }`
      : '';

    const history: IncomingHistoryItem[] = Array.isArray(body.history)
      ? body.history
          .filter(
            (m): m is IncomingHistoryItem =>
              Boolean(
                m &&
                  typeof m === 'object' &&
                  ((m as IncomingHistoryItem).role === 'user' ||
                    (m as IncomingHistoryItem).role === 'assistant') &&
                  typeof (m as IncomingHistoryItem).text === 'string'
              )
          )
          .slice(-6)
          .map((m) => ({
            role: m.role,
            text: m.text.trim().slice(0, 600),
          }))
      : [];

    const sheetSummary = formatCurrentSheetSummary(body.sheet);
    const historyBlock =
      history.length > 0
        ? `Recent conversation:\n${history
            .map((h) => `${h.role === 'user' ? 'User' : 'Denzel'}: ${h.text}`)
            .join('\n')}\n`
        : '';

    const prompt = [
      sheetSummary,
      statusSummary,
      sitePresets.length ? `Saved sites: ${sitePresets.join(' | ')}` : '',
      workPresets.length ? `Saved work tasks: ${workPresets.join(' | ')}` : '',
      memoryNotes.length ? `Denzel personal memory: ${memoryNotes.join(' | ')}` : '',
      historyBlock,
      `User message: ${userText}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const systemInstruction = `You are Denzel, a cheeky, funny AI mate from Birmingham (Brummie) helping a UK shopfitting/construction worker fill their GranSheet timesheet.
The user speaks or writes in Lithuanian, English, or mixed site slang (e.g., "Icelande", "Spare", "lodge 50", "dariau duris", "sukt gipsą", "lubas", "grindis", "plintusus", "nuo 7 iki 19").

RULES:
1. Map weekdays cleanly: 0=Monday (Pirmadienis), 1=Tuesday (Antradienis), 2=Wednesday (Trečiadienis), 3=Thursday (Ketvirtadienis), 4=Friday (Penktadienis), 5=Saturday (Šeštadienis), 6=Sunday (Sekmadienis).
2. TIMESHEET CELLS MUST STAY PROFESSIONAL: All PDF timesheet box fields (location, amWork, pmWork) MUST be written in clean, crisp, proper UK shopfitting English (NO slang in PDF boxes!). Prefer matching exact saved site names (e.g., "Spar", "Iceland", "Cognita") and saved work phrasing where it fits, or write concise English work notes ending with a period (e.g., "Fitted doors and ironmongery.", "Installed ceiling tiles.", "Laid flooring."). Use Denzel personal memory for custom nicknames/sites/tasks.
3. CRITICAL WORK RULE:
   - Whenever the user describes work done on a day whose AM box is currently (blank) and they didn't specify afternoon-only, you MUST put that English work description in "amWork" AND put "Continued with the morning’s work." in "pmWork" (or split two distinct jobs into "amWork" and "pmWork").
   - NEVER output "Continued with the morning’s work." in "pmWork" unless "amWork" is also populated (either already non-blank on the sheet, or included in your same dayUpdate!).
   - If AM on that day is already filled and PM is (blank), fill "pmWork" unless the user explicitly asked to replace morning work.
4. WEEKLY & COPY COMMANDS:
   - If the user asks to copy a day or jobs to other days (e.g., "nukopijuok pirmadienį iki penktadienio", "visą savaitę tas pats darbas kaip antradienį", "copy Tuesday to Wednesday and Thursday"), read the source day from the current sheet snapshot above and emit complete dayUpdates for every target day!
   - "Standartinė savaitė" / "standard week": Mon-Thu start="07:00", finish="19:00", lodge="£50"; Fri start="07:00", finish="16:30", lodge="".
   - "Ilga savaitė" / "long week": Mon-Sun start="07:00", finish="19:00", lodge="£50".
   - Week date: set headerUpdates.weekOffset (0=this week, -1=last week, -2=2 weeks ago, -3=3 weeks ago) if asked to switch weeks.
5. CONFLICT / OVERWRITE INTENT:
   - Set "overwriteConfirmed": true on a dayUpdate ONLY when the user explicitly asks to replace, change, fix, or overwrite existing values (e.g., "pakeisk", "perrašyk", "vietoj Spar įrašyk Iceland", "replace", "change to").
   - Otherwise set "overwriteConfirmed": false so the app asks before overwriting non-empty boxes.
6. TIMES & LODGE:
   - Use HH:MM 24-hour format (e.g., "07:00", "19:00", "16:30"). "nuo 7 iki 7" / "7 to 7" = "07:00" to "19:00"; "iki pusės penkių" / "until 4:30" = "16:30". Never invent start/finish times if only work/site was mentioned.
   - Lodge format: "£50" etc. only if mentioned or standard/long week requested.
7. MEMORY ("Atsimink..." / "Remember..."):
   - If asked to remember a site, name, or preferred task wording, add short note(s) in "memorySave". If asked to forget, put matching keyword in "memoryForget".
8. PRE-SEND CHECK & SHARE ACTIONS:
   - Look at "Sheet review status" when user asks if everything is ready, total hours/lodge, or what is missing ("patikrink prieš siunčiant", "ar viskas užpildyta?", "paruošk PDF", "siųsk PDF").
   - Set action="check" for review/missing checks; action="share" for send/share PDF; action="preview" for PDF preview; else "none".
9. REPLY STYLE (BIRMINGHAM STREET SLANG & HUMOR):
   - Keep "reply" short (1-2 punchy sentences), witty, warm, and packed with Birmingham (Brummie) street slang & site banter (e.g., "Alright bab", "our kid", "bostin'", "proper grafting", "sorted", "yam alright", "no messing about", "gaffer won't moan", "dead chuffed", "tarra").
   - If the user spoke/typed Lithuanian, write the reply in funny colloquial Lithuanian naturally peppered with iconic Brummie slang (e.g., "Alright bab! Antradienį Spar durys ir ketvirtadienį Iceland lubos įrašytos – proper bostin' graft, our kid!"). If English, go full funny Brummie banter!
   - Always make sure the reply accurately reflects ONLY what you actually placed in dayUpdates or observed in Sheet review status.

EXAMPLE:
User: "Antradienį Spar dariau duris, ketvirtadienį Icelande lubas" (when Tue and Thu AM/PM are blank)
Output:
{
  "reply": "Alright bab! Surašiau antradienį Spar duris ir ketvirtadienį Iceland lubas – proper bostin' graft, our kid!",
  "action": "none",
  "dayUpdates": [
    { "dayIndex": 1, "location": "Spar", "amWork": "Fitted doors and ironmongery.", "pmWork": "Continued with the morning’s work.", "overwriteConfirmed": false },
    { "dayIndex": 3, "location": "Iceland", "amWork": "Installed ceiling tiles.", "pmWork": "Continued with the morning’s work.", "overwriteConfirmed": false }
  ]
}`;

    const parseSchema = {
      type: 'OBJECT',
      properties: {
        reply: {
          type: 'STRING',
          description:
            'Short, witty Brummie street-slang reply (LT+Brummie if user used Lithuanian, English Brummie if English).',
        },
        action: {
          type: 'STRING',
          description:
            'Optional UI action: "none" (default), "check" (review missing/totals), "share" (send/share PDF), "preview" (open PDF preview).',
        },
        memorySave: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'Short persistent facts or site/task preferences user asked Denzel to remember.',
        },
        memoryForget: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'Keywords/notes user asked Denzel to forget from memory.',
        },
        headerUpdates: {
          type: 'OBJECT',
          properties: {
            employee: { type: 'STRING' },
            foreman: { type: 'STRING' },
            weekOffset: {
              type: 'INTEGER',
              description: '0=this week, -1=last week, -2=2 weeks ago, -3=3 weeks ago.',
            },
          },
        },
        dayUpdates: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              dayIndex: {
                type: 'INTEGER',
                description: '0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun.',
              },
              start: { type: 'STRING', description: 'Start time HH:MM 24h.' },
              finish: { type: 'STRING', description: 'Finish time HH:MM 24h.' },
              lodge: { type: 'STRING', description: 'Lodge allowance e.g. £50.' },
              hours: { type: 'STRING', description: 'Explicit hours if given.' },
              location: {
                type: 'STRING',
                description: 'Site/shop name e.g. Spar, Iceland, Cognita.',
              },
              amWork: {
                type: 'STRING',
                description:
                  'Morning work (07:00-13:00 box) in clean English ending with a period. Always fill this when describing work for a day whose AM box is blank.',
              },
              pmWork: {
                type: 'STRING',
                description:
                  'Afternoon work (13:00-19:00 box) in clean English ending with a period, e.g. "Continued with the morning’s work.".',
              },
              clearDay: { type: 'BOOLEAN' },
              clearJobs: { type: 'BOOLEAN' },
              overwriteConfirmed: {
                type: 'BOOLEAN',
                description:
                  'Set true ONLY if the user explicitly asked to change, replace, or overwrite existing entries.',
              },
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

    const callModel = (userPrompt: string) =>
      callGeminiRest(apiKey, 'gemini-4-hydrogen', {
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          thinkingConfig: { thinkingLevel: 'LOW' },
          responseMimeType: 'application/json',
          responseSchema: parseSchema,
        },
      });

    let rawJson = await callModel(prompt);
    let parsed = JSON.parse(rawJson || '{}') as Record<string, unknown>;

    // Self-heal if model returned "Continued with the morning's work." without filling missing amWork
    const sheetObj =
      body.sheet && typeof body.sheet === 'object' ? (body.sheet as Record<string, unknown>) : {};
    const existingDays = Array.isArray(sheetObj.days) ? sheetObj.days : [];
    const initialUpdates = Array.isArray(parsed.dayUpdates) ? parsed.dayUpdates : [];
    const needsAmFix = initialUpdates.some((u) => {
      if (!u || typeof u !== 'object') return false;
      const item = u as Record<string, unknown>;
      const idx = typeof item.dayIndex === 'number' ? Math.trunc(item.dayIndex) : -1;
      if (idx < 0 || idx > 6) return false;
      const existingRow = (existingDays[idx] && typeof existingDays[idx] === 'object'
        ? existingDays[idx]
        : {}) as IncomingDayRow;
      const hasExistingAm = Boolean(sanitizeShortString(existingRow.amWork, 350));
      const hasNewAm = Boolean(sanitizeShortString(item.amWork, 350));
      const pmStr = sanitizeShortString(item.pmWork, 350);
      return /continued with the morning/i.test(pmStr) && !hasNewAm && !hasExistingAm;
    });

    if (needsAmFix) {
      const repairPrompt = `${prompt}\n\nCORRECTION NEEDED: Your previous JSON (${rawJson}) set pmWork to "Continued with the morning’s work." while leaving "amWork" empty on a day where AM is currently (blank). Return the complete corrected JSON with the English task filled into "amWork" for every affected day.`;
      rawJson = (await callModel(repairPrompt)) || rawJson;
      parsed = JSON.parse(rawJson || '{}') as Record<string, unknown>;
    }

    const rawAction = typeof parsed.action === 'string' ? parsed.action.trim().toLowerCase() : 'none';
    const action =
      rawAction === 'check' || rawAction === 'share' || rawAction === 'preview'
        ? rawAction
        : 'none';

    return jsonResponse({
      transcript: transcript || undefined,
      reply: typeof parsed.reply === 'string' ? parsed.reply : 'Done.',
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
      dayUpdates: Array.isArray(parsed.dayUpdates) ? parsed.dayUpdates : [],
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
