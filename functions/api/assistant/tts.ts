interface CfEnv {
  GEMINI_API_KEY?: string;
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
  const apiKey = context.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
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

  const ttsModels = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as const;
  let hitQuota = false;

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

  return jsonResponse({
    audioBase64: null,
    reason: hitQuota ? 'quota_exceeded' : 'tts_error',
  });
}
