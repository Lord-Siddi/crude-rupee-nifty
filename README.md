# Crude, Rupee & Nifty Correlation Dashboard

An end-to-end quantitative macro research pipeline and interactive React dashboard examining **10+ years of daily, weekly, monthly, and annual data** (April 2016 – December 2026) across **Brent Crude Oil**, **USD/INR**, **Nifty 50**, and **Nifty 500**.

Built for an Investment Committee tasked with answering a practical hedging question: *Should Indian equity investors watch crude oil or the rupee when managing macro drawdowns?*

---

## Headline Finding

> **USD/INR—not crude oil—is the dominant macro hedge signal for Indian equities.**

Over 2,642 aligned NSE trading days:
- **Rupee Depreciation Drives Equity Drawdowns:** A **1% weekly USD/INR depreciation** coincides with a **~1.06% drop in Nifty 50** ($r = -0.347$, $R^2 = 12.0\%$, $p < 0.001$). The inverse relationship intensifies at longer horizons—from **$-0.138$ (daily)** to **$-0.347$ (weekly)**, **$-0.523$ (monthly)**, and **$-0.767$ (annual)**.
- **Crude Alone Explains Very Little:** Brent crude accounts for **<0.3%** of weekly Nifty 50 return variance on a full-sample basis.
- **Regime Flips Matter:** Static 10-year averages hide structural shifts. During **sustained rising-crude regimes (60D > 0)**, Nifty 500 vs. Brent (INR) flips negative ($r = -0.044$), compared to $+0.081$ during falling-crude periods.
- **Short-Term Predictive Content:** At daily lags 1–2, `brent_usd`, `brent_inr`, and `usd_inr` all pass Granger causality tests ($p < 0.05$) for Indian equities, though economic effect size ($R^2$) remains dominated by **USD/INR**.

---

## Features

- **Headline Insight Banner & KPI Strip:** Prominent main finding banner, latest levels, YTD % changes, 60D/180D rolling USD/INR correlations vs. 10-year averages, and weekly Nifty betas to FX and crude.
- **Dynamic Filtering:** Toggle return frequency (`Daily`, `Weekly`, `Monthly`, `Annual`), crude denomination (`Brent USD` vs. `Brent INR`), equity index (`Nifty 50` vs. `Nifty 500`), rolling window (`60D` vs. `180D`), macro event markers, and date presets (`Full 10Y`, `COVID 2020`, `Ukraine 2022`, `Post-2023`, `Last 1Y`).
- **Interactive Analytics Tabs:**
  - **Overview & Rolling:** Multi-frequency correlation heatmap (with dynamic date slicing on Daily returns) and 60D/180D rolling correlation chart with macro event markers.
  - **Lead-Lag & Granger:** Cross-correlation bar chart (lags −20 to +20 with 95% confidence bounds at ±0.038) and Granger causality $p$-value table.
  - **Regime Analysis:** Side-by-side comparison across rising vs. falling crude, weak vs. strong rupee, and high vs. low volatility regimes.
  - **Data Notes & Dictionary:** Full cleaning audit, holiday forward-fill log, date range, and field-level data dictionary.
- **AI-Assisted Natural-Language Q&A (Zero Hallucinations):** Powered by the **Google Gemini API** as a strict **NL → JSON query parser** (`intent`, `series_a`, `series_b`, `date`, `year`, `month`, `window`). All numeric outputs (daily closing prices, rolling averages, Pearson correlations) are computed deterministically in the browser from `dashboard_data.json`.
  - **Automatic Model Rotation & Fallback:** Cascades through `gemini-2.5-flash` → `gemini-2.5-flash-lite` → `gemini-2.0-flash` on retryable HTTP errors (`429`, `500`, `503`, `404`), with a final local regex fallback if no API key is configured.

---

## Tech Stack

- **Data Pipeline & Econometrics:** Python (`yfinance`, `pandas`, `statsmodels`)
- **Frontend Dashboard:** React, Vite, Recharts
- **Natural-Language Query Parsing:** Google Gemini REST API (`geminiParser.js`)

---

## Project Structure

```text
crude-rupee-nifty/
├── build_dataset.py             # Downloads, aligns to NSE trading days, cleans & derives brent_inr
├── analyze.py                   # Computes log returns, correlations, betas, rolling windows, lead-lag, Granger & regimes
├── export_frontend_json.py      # Exports dashboard_data.json (including daily_prices) to frontend/public/
├── compiled_dataset.csv         # Cleaned, aligned 10+ year master dataset
├── .gitignore
├── README.md
└── frontend/
    ├── .env                     # Local Gemini API key (git-ignored)
    ├── package.json
    ├── public/
    │   └── dashboard_data.json  # Generated payload consumed by React
    └── src/
        ├── App.jsx              # Main single-page dashboard & deterministic Q&A engine
        ├── geminiParser.js      # Gemini NL -> JSON parser with multi-model fallback
        └── index.css            # Full-width layout reset
```

---

## Building & Running Locally

### Prerequisites
- **Python 3.10+**
- **Node.js 18+** and **npm**
- A free **Google Gemini API Key** from [Google AI Studio](https://aistudio.google.com/apikey) *(optional—the dashboard falls back to a local regex parser without it)*

### Step 1: Clone the Repository
```bash
git clone https://github.com/Lord-Siddi/crude-rupee-nifty.git
cd crude-rupee-nifty
```

### Step 2: Set Up the Python Environment & Rebuild Data
```bash
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1
# macOS / Linux
# source .venv/bin/activate

pip install yfinance pandas statsmodels

python build_dataset.py
python analyze.py
python export_frontend_json.py
```

This generates `compiled_dataset.csv` and updates `frontend/public/dashboard_data.json` (including `daily_prices` for historical price lookups).

### Step 3: Configure the Gemini API Key
Create a `.env` file inside the **`frontend/`** directory (same folder as `package.json`):

```env
VITE_GEMINI_API_KEY=your_actual_gemini_api_key_here
```

### Step 4: Install Frontend Dependencies & Start the Dev Server
```bash
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173/`** in your browser.

> **Note:** Vite only reads `.env` at startup. If you create or edit `VITE_GEMINI_API_KEY`, stop the server (`Ctrl+C`) and restart `npm run dev`.

### Step 5: Build for Production
```bash
cd frontend
npm run build
```

This outputs the optimized static site into `frontend/dist/`.
