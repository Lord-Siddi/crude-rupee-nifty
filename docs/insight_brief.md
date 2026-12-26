# One-Page Insight Brief

**Title:** Crude Oil, USD/INR & Indian Equities: 10-Year Macro Correlation Study  
**Period:** April 2016 – December 2026 (2,642 aligned NSE trading days)  
**Prepared for:** Investment Committee  

---

## 1. The Question
How strongly do Brent crude oil (`brent_usd`, `brent_inr`), the USD/INR exchange rate (`usd_inr`), and Indian equities (`nifty_50`, `nifty_500`) move together across daily, weekly, monthly, and annual horizons—and is that relationship stable enough for an investment committee to hedge or rebalance equity exposure?

---

## 2. Headline Finding
> **USD/INR—not crude oil—is the dominant macro hedge signal for Indian equities.**

Over the past 10+ years, **a 1% weekly rupee depreciation coincides with a ~1.06% drop in the Nifty 50** ($r = -0.347$, $R^2 = 12.0\%$, $p < 0.001$). By contrast, Brent crude alone explains **less than 0.3%** of weekly Nifty 50 return variance on a full-sample basis.

---

## 3. Supporting Evidence

| Metric / Finding | Quantitative Result | Committee Interpretation |
| :--- | :--- | :--- |
| **Multi-Horizon USD/INR vs. Nifty 50** | Daily: **$-0.138$** · Weekly: **$-0.347$** · Monthly: **$-0.523$** · Annual: **$-0.767$** | The inverse link strengthens sharply at longer horizons, making FX far more reliable for portfolio-level hedging than daily noise. |
| **Weekly Return Sensitivity ($\beta$)** | Nifty 50 vs. USD/INR: **$\beta \approx -1.06$** ($R^2 = 12.0\%$) · Brent: **$R^2 < 0.3\%$** | Rupee moves carry both statistical significance and material economic impact; standalone crude does not. |
| **Regime Shifts (Brent INR vs. Nifty 500)** | Rising crude (60D > 0): **$-0.044$** · Falling crude: **$+0.081$** | Static 10-year averages mask structural flips; crude-INR turns into an equity drag only during sustained upward oil trends. |
| **Short-Term Lead-Lag & Granger** | Daily lags 1–2: **$p < 0.05$** for `brent_usd`, `brent_inr`, and `usd_inr` | All three drivers carry short-term predictive content in statistical tests, though practical explanatory power ($R^2$) remains concentrated in **USD/INR**. |

---

## 4. Data & Methodology Summary
* **Public Sources:** Yahoo Finance — Brent crude (`BZ=F`), USD/INR spot (`INR=X`), Nifty 50 (`^NSEI`), Nifty 500 (`^CRSLDX`).
* **Derived Series:** `brent_inr = brent_usd × usd_inr` isolates the true local-currency energy cost shock.
* **Alignment & Returns:** All series are aligned to common NSE trading days with US/UK holiday gaps forward-filled (logged in the dashboard's **Data Notes & Dictionary** tab). Analysis runs on **returns rather than price levels** to avoid spurious correlation between trending series.
* **Index Choice (PRI vs. TRI):** Yahoo Finance provides **Price Return Indices (PRI)** (`^NSEI`, `^CRSLDX`) rather than Total Return Indices (TRI). PRI was used because continuous daily public TRI history since 2016 is unavailable via Yahoo Finance, and dividend reinvestment does not materially alter short-horizon macro correlation dynamics.

---

## 5. Investment Committee Recommendations
1. **Prioritize FX Over Crude for Tactical Hedging:** Use **USD/INR positioning**—not crude oil futures or proxies—as the primary macro hedge against Indian equity drawdowns during global risk-off episodes.
2. **Track Rolling 60D/180D Correlations, Not Static Betas:** Treat full-sample 10-year averages as baseline context only. Flag elevated risk when the 60-day rolling USD/INR–Nifty correlation deepens below its 10-year mean.
3. **Monitor Crude in INR (`brent_inr`):** Evaluate oil shocks alongside USD/INR to capture combined commodity-plus-currency pressure during **sustained rising-crude regimes** (where Nifty 500 correlation turns negative).

---

## 6. Known Limits & Caveats
* **Correlation $\neq$ Causation:** Global risk-off sentiment can simultaneously weaken the rupee and trigger FII equity outflows; co-movement does not prove that USD/INR alone causes equity drawdowns.
* **Regime Instability:** Correlations fluctuate significantly around acute macro shocks (e.g., COVID-19 in 2020, Russia–Ukraine in 2022), so hedging ratios must be reviewed dynamically.
* **PRI Exclusion of Dividends:** Slight long-horizon level drift exists versus Total Return Indices, though weekly/monthly return correlations are largely unaffected.
* **Holiday Forward-Filling:** Forward-filling US/UK market holidays onto the NSE calendar can slightly dampen single-day lag estimates around major holiday clusters.
