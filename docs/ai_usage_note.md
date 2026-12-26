# AI Usage Note

**Project:** Crude, Rupee & Nifty Correlation Dashboard  
**Objective:** Integrate AI where it adds genuine analytical and usability value—specifically natural-language querying—while guaranteeing **zero LLM hallucinations** in financial calculations.

---

## 1. Where AI Is Used (and Where It Is Not)

| Component | AI Used? | Purpose & Justification |
| :--- | :--- | :--- |
| **Natural-Language Q&A (`frontend/src/geminiParser.js`)** | **Yes** | Translates free-form user questions (e.g., *"How did oil in dollars move with Nifty 50 in 2020?"* or *"What was 1 dollar equal to rupee yesterday?"*) into a strict JSON query schema. |
| **Data Cleaning & Alignment (`build_dataset.py`)** | **No** | Deterministic Python (`pandas`, `yfinance`) pipeline ensuring 100% reproducible NSE trading-day alignment, holiday forward-filling, and derived `brent_inr` calculation. |
| **Statistical Analysis (`analyze.py`)** | **No** | Deterministic econometrics (`pandas`, `statsmodels`) for log returns, Pearson correlations, betas, rolling 60D/180D windows, lead-lag cross-correlations, Granger causality, and regime splits. |
| **Numeric Answers in the Dashboard UI (`App.jsx`)** | **No** | All prices, rolling stats, and correlations returned by the Q&A box are computed deterministically in JavaScript directly against `dashboard_data.json`—Gemini **never** generates or estimates numbers. |

---

## 2. Tools & Model Architecture

* **API:** Google Gemini REST API (`generativelanguage.googleapis.com/v1beta`)
* **Primary Model:** `gemini-2.5-flash`
* **Automatic Model Rotation / Fallback Chain:**
  1. `gemini-2.5-flash`
  2. `gemini-2.5-flash-lite`
  3. `gemini-2.0-flash`
  4. **Local deterministic regex fallback** (`runDeterministicQA` in `App.jsx`) if no API key is configured or all API models fail.
* **Retry Logic:** Rotates to the next model only on retryable HTTP statuses (`429` rate limit, `500`, `503` service unavailable, `404` unavailable). Hard authentication errors (`400`/`403`) fail fast without wasting requests.
* **Key Configuration:** Stored locally in `frontend/.env` as `VITE_GEMINI_API_KEY` (excluded from version control via `.gitignore`).

---

## 3. Prompt & Structured Output Approach

The parser sets `temperature: 0` and `responseMimeType: "application/json"` to force deterministic, schema-bound output containing only:

```json
{
  "intent": "price" | "correlation",
  "series_a": "nifty_50" | "nifty_500" | "brent_usd" | "brent_inr" | "usd_inr",
  "series_b": "nifty_50" | "nifty_500" | "brent_usd" | "brent_inr" | "usd_inr" | null,
  "date": "YYYY-MM-DD" | null,
  "year": 2016..2026 | null,
  "month": "01".."12" | null,
  "window": 60 | 180 | null
}
```

### Prompt Rules
* Maps domain synonyms cleanly (e.g., *"oil in dollars"* → `brent_usd`, *"rupee crude"* → `brent_inr`, *"1 dollar equal to rupee"* → `usd_inr`).
* Passes the current date into the prompt so relative phrases like *"yesterday"* or *"latest"* resolve to an explicit `YYYY-MM-DD` date.
* Restricts `intent` strictly to `"price"` (setting `series_b: null`) or `"correlation"`.

---

## 4. How AI Outputs Are Verified & Checked

1. **Schema Validation Before Execution:** `geminiParser.js` checks that `series_a` (and `series_b` for correlation intents) belongs to `VALID_SERIES` before returning. Any invalid output triggers fallback.
2. **Deterministic Math Execution:**
   * For `intent: "price"`, `App.jsx` looks up the exact close from `data.daily_prices` (exported from `compiled_dataset.csv`), falling back to the nearest prior trading day for weekends/holidays.
   * For `intent: "correlation"`, `App.jsx` either averages the exact pre-computed 60D/180D series (`rolling_60` / `rolling_180`) or computes exact Pearson correlation on `daily_returns`.
3. **Full Audit Trace in the UI:** Every Q&A response renders a green verification box containing both the human-readable answer and the raw JSON trace, including:
   * Parsed parameters (`intent`, `series_a`, `series_b`, `date`, `year`, `month`, `window`)
   * Active parser (`gemini-2.5-flash`, fallback model name, or local regex fallback)
   * Verification tag (`"exact close from compiled_dataset.csv"` or `"exact calculation on dataset"`)
4. **Cross-Checking Against Known Baselines:**
   * Tested *"What was 1 dollar equal to rupee yesterday?"* → verified `"intent": "price"`, `"series_a": "usd_inr"`, exact close matched the top KPI card.
   * Tested *"What was the daily correlation between USD/INR and Nifty 50?"* → verified match against the full-sample **−0.138** figure in the Correlation Matrix and `analyze.py` output.
   * Tested natural-language phrasing (*"How did oil in dollars move with Nifty 50 in 2020?"*) → confirmed Gemini resolved `"oil in dollars"` to `brent_usd` rather than relying on exact keyword matching.

---

## 5. Known Limits & Transparency

* **Supported Intents Only:** The Q&A box currently handles daily price lookups and correlation queries (daily Pearson, 60D rolling, 180D rolling). It does **not** yet compute percentage returns over arbitrary date ranges or generate free-form macro news explanations.
* **API Availability:** Live Gemini parsing requires an active `VITE_GEMINI_API_KEY` and available quota; without it, queries seamlessly degrade to the local keyword/regex fallback (`runDeterministicQA`).
* **AI Coding Assistance Disclosure:** AI coding assistance was used during development to accelerate boilerplate, React layout, and debugging (e.g., wiring the `intent === "price"` handler and multi-model fallback logic). All statistical definitions, data alignment choices, and final dashboard numbers were verified directly against the Python pipeline (`build_dataset.py`, `analyze.py`, `export_frontend_json.py`).
