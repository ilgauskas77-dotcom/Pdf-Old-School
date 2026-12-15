interface CfEnv {
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
}

interface CfPagesContext {
  request: Request;
  env: CfEnv;
}

interface GeminiTtsPart {
  inlineData?: {
    mimeType?: string;
    data?: string;
  };
}

interface GeminiTtsResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiTtsPart[];
    };
  }>;
  error?: {
    code?: number;
    message?: string;
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function clipForOrpheus(input: string, maxLen = 184): string {
  const clean = input.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > 80 ? sliced.slice(0, lastSpace) : sliced).trim();
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}

const DENZEL_BRUMMIE_VOICE_STYLE =
  'Always use one single consistent character voice: a cheeky, playful, upbeat working-class Birmingham Brummie builder with a strong comedic Midlands accent and lively matey grin in his voice—always light-hearted and funny, never serious, never formal, never posh.';

export async function onRequestPost(context: CfPagesContext): Promise<Response> {
  const apiKey = context.env.GEMINI_API_KEY?.trim() || '';
  const groqApiKey = context.env.GROQ_API_KEY?.trim() || '';
  if (!apiKey && !groqApiKey) {
    return jsonResponse({ audioBase64: null, reason: 'missing_key' });
  }

  let body: { text?: unknown };
  try {
    body = (await context.request.json()) as { text?: unknown };
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 280) : '';
  if (!text) {
    return jsonResponse({ error: 'Text is required.' }, 400);
  }

  let hitQuota = false;
  let groqTermsRequired = false;

  if (apiKey) {
    const ttsModels = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as const;
    for (const ttsModel of ttsModels) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${ttsModel}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text,
                      speechMetadata: {
                        style: DENZEL_BRUMMIE_VOICE_STYLE,
                      },
                    },
                  ],
                },
              ],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: 'Fenrir' },
                  },
                },
              },
            }),
          }
        );

        if (resp.status === 429) {
          hitQuota = true;
          continue;
        }
        if (!resp.ok) {
          continue;
        }

        const data = (await resp.json().catch(() => ({}))) as GeminiTtsResponse;
        const base64Audio = data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (base64Audio) {
          return jsonResponse({
            audioBase64: base64Audio,
            mimeType: 'audio/wav',
            reason: null,
          });
        }
      } catch {
        // try secondary Gemini TTS model
      }
    }
  }

  if (groqApiKey) {
    try {
      const orpheusText = `[cheerful] ${clipForOrpheus(text)}`;
      const groqResp = await fetch('https://api.groq.com/openai/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${groqApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'canopylabs/orpheus-v1-english',
          voice: 'daniel',
          input: orpheusText,
          response_format: 'wav',
        }),
      });

      if (groqResp.ok) {
        const buf = await groqResp.arrayBuffer();
        if (buf.byteLength > 64) {
          return jsonResponse({
            audioBase64: arrayBufferToBase64(buf),
            mimeType: 'audio/wav',
            reason: null,
          });
        }
      } else {
        const errText = await groqResp.text().catch(() => '');
        if (groqResp.status === 429) hitQuota = true;
        if (/terms|accept/i.test(errText)) groqTermsRequired = true;
      }
    } catch {
      // fall through
    }
  }

  return jsonResponse({
    audioBase64: null,
    reason: groqTermsRequired
      ? 'groq_terms_required'
      : hitQuota
        ? 'quota_exceeded'
        : 'tts_error',
  });
}
