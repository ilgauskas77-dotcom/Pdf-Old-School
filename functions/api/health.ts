interface CfPagesContext {
  env: {
    GROQ_API_KEY?: string;
    GEMINI_API_KEY?: string;
  };
}

export const onRequestGet = async (context: CfPagesContext): Promise<Response> => {
  const groqConfigured = Boolean(context.env.GROQ_API_KEY?.trim());
  const geminiConfigured = Boolean(context.env.GEMINI_API_KEY?.trim());
  return new Response(
    JSON.stringify({
      ok: true,
      aiConfigured: groqConfigured || geminiConfigured,
      groqConfigured,
      geminiConfigured,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
};
