const VALID_SERIES = [
  "nifty_50",
  "nifty_500",
  "brent_usd",
  "brent_inr",
  "usd_inr",
];

// Models tried in order; rotates on 429 (quota), 503 (overloaded), or 404 (unavailable)
const GEMINI_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
];

const RETRYABLE_STATUSES = new Set([429, 503, 500, 404]);

export async function parseQuestionWithGemini(question) {
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;
  if (!apiKey) {
    return { parsed: null, mode: "fallback (no VITE_GEMINI_API_KEY)" };
  }

  const today = new Date().toISOString().slice(0, 10);

  const prompt = `You are a financial query parser for a dashboard containing these exact series:
- "nifty_50": Nifty 50 Index
- "nifty_500": Nifty 500 Index
- "brent_usd": Brent Crude priced in USD
- "brent_inr": Brent Crude priced in INR (Brent * USD/INR)
- "usd_inr": USD/INR Exchange Rate (1 USD in INR)

Today's date is ${today}.

Return ONLY valid JSON with these exact keys:
{
  "intent": "price" | "correlation",
  "series_a": one of ${JSON.stringify(VALID_SERIES)},
  "series_b": one of ${JSON.stringify(VALID_SERIES)} or null (set null for "price" questions),
  "date": "YYYY-MM-DD" or null (use for specific day questions like "yesterday", "latest", or a date),
  "year": integer (2016-2026) or null,
  "month": two-digit string ("01"-"12") or null,
  "window": 60, 180, or null
}

User question: "${question}"`;

  let lastReason = "unknown";

  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0,
              responseMimeType: "application/json",
            },
          }),
        }
      );

      if (!res.ok) {
        lastReason = `${model} HTTP ${res.status}`;
        if (RETRYABLE_STATUSES.has(res.status)) {
          console.warn(`[geminiParser] ${lastReason} — trying next fallback model...`);
          continue;
        }
        // Non-retryable error (e.g. 400 invalid key / 403 permission denied)
        return { parsed: null, mode: `fallback (${lastReason})` };
      }

      const json = await res.json();
      const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        lastReason = `${model} empty response`;
        continue;
      }

      const parsed = JSON.parse(rawText);

      if (!VALID_SERIES.includes(parsed.series_a)) {
        lastReason = `${model} invalid series_a`;
        continue;
      }
      if (
        parsed.intent === "correlation" &&
        !VALID_SERIES.includes(parsed.series_b)
      ) {
        lastReason = `${model} invalid series_b`;
        continue;
      }

      return { parsed, mode: model };
    } catch (err) {
      lastReason = `${model} ${err.name}`;
      console.warn(`[geminiParser] ${lastReason} — trying next fallback model...`);
      continue;
    }
  }

  return { parsed: null, mode: `fallback (${lastReason})` };
}