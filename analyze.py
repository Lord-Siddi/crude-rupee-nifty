"""
Step 3: Quantitative Analysis Engine
Computes:
  1. Static Pearson & Spearman correlation matrices (daily, weekly, monthly, annual)
  2. Rolling correlations (60-day and 180-day)
  3. Lead-lag cross-correlations (lags -20 to +20 trading days) + Granger causality
  4. Regime comparisons (rising vs falling crude, weak vs strong INR, high vs low vol)
  5. OLS Betas / Sensitivities (Nifty 50 & Nifty 500 vs Brent USD, USD/INR, Brent INR)
Exports summary JSON to data/analysis_summary.json for fast dashboard loading.
"""

import json
import numpy as np
import pandas as pd
import statsmodels.api as sm
from statsmodels.tsa.stattools import grangercausalitytests

SERIES = ["brent_usd", "usd_inr", "brent_inr", "nifty_50", "nifty_500"]


def run_ols(y: pd.Series, x: pd.Series) -> dict:
    df_tmp = pd.concat([y, x], axis=1).dropna()
    X = sm.add_constant(df_tmp.iloc[:, 1])
    model = sm.OLS(df_tmp.iloc[:, 0], X).fit()
    return {
        "beta": round(float(model.params.iloc[1]), 4),
        "t_stat": round(float(model.tvalues.iloc[1]), 3),
        "p_value": round(float(model.pvalues.iloc[1]), 5),
        "r_squared": round(float(model.rsquared), 4),
        "n_obs": int(model.nobs),
    }


def main():
    df = pd.read_csv("data/compiled_dataset.csv", index_col="date", parse_dates=True)
    ret_d = df[[f"ret_d_{s}" for s in SERIES]].dropna()
    ret_d.columns = SERIES

    freq_dfs = {"daily": ret_d}
    for f in ["weekly", "monthly", "annual"]:
        tmp = pd.read_csv(f"data/returns_{f}.csv", index_col="date", parse_dates=True)
        tmp.columns = [c.replace("ret_", "") for c in tmp.columns]
        freq_dfs[f] = tmp

    summary = {"correlations": {}, "betas": {}, "lead_lag": {}, "granger": {}, "regimes": {}, "rolling_latest": {}}

    # 1. Static Correlations across all 4 frequencies
    for f, r in freq_dfs.items():
        summary["correlations"][f] = {
            "pearson": r.corr(method="pearson").round(4).to_dict(),
            "spearman": r.corr(method="spearman").round(4).to_dict(),
            "n_obs": len(r),
        }

    # 2. OLS Betas (Daily & Weekly) for Nifty 50 / Nifty 500 vs Brent USD, USD/INR, Brent INR
    for f in ["daily", "weekly", "monthly"]:
        r = freq_dfs[f]
        summary["betas"][f] = {}
        for eq in ["nifty_50", "nifty_500"]:
            summary["betas"][f][eq] = {}
            for drv in ["brent_usd", "usd_inr", "brent_inr"]:
                summary["betas"][f][eq][drv] = run_ols(r[eq], r[drv])

    # 3. Rolling 60D & 180D summary (Latest vs 10Y average)
    for w in [60, 180]:
        summary["rolling_latest"][f"{w}d"] = {}
        for eq in ["nifty_50", "nifty_500"]:
            for drv in ["brent_usd", "usd_inr", "brent_inr"]:
                roll = ret_d[eq].rolling(w).corr(ret_d[drv]).dropna()
                summary["rolling_latest"][f"{w}d"][f"{eq}_vs_{drv}"] = {
                    "latest": round(float(roll.iloc[-1]), 4),
                    "mean_10y": round(float(roll.mean()), 4),
                    "min_10y": round(float(roll.min()), 4),
                    "min_date": roll.idxmin().strftime("%Y-%m-%d"),
                    "max_10y": round(float(roll.max()), 4),
                    "max_date": roll.idxmax().strftime("%Y-%m-%d"),
                }

    # 4. Lead-Lag Cross-Correlation (-20 to +20 trading days)
    # Positive lag k means driver_t-k leads equity_t
    lags = list(range(-20, 21))
    for eq in ["nifty_50", "nifty_500"]:
        summary["lead_lag"][eq] = {}
        for drv in ["brent_usd", "usd_inr", "brent_inr"]:
            corrs = {}
            for k in lags:
                corrs[str(k)] = round(float(ret_d[eq].corr(ret_d[drv].shift(k))), 4)
            summary["lead_lag"][eq][drv] = corrs

    # 5. Granger Causality (Daily: does driver Granger-cause equity? Lags 1-5)
    for eq in ["nifty_50", "nifty_500"]:
        summary["granger"][eq] = {}
        for drv in ["brent_usd", "usd_inr", "brent_inr"]:
            test_df = ret_d[[eq, drv]].dropna()
            gc = grangercausalitytests(test_df, maxlag=5)
            summary["granger"][eq][drv] = {
                str(lag): round(float(gc[lag][0]["ssr_ftest"][1]), 5) for lag in range(1, 6)
            }

    # 6. Regime Comparisons (based on trailing 60-day state)
    reg_df = ret_d.copy()
    reg_df["crude_60d"] = ret_d["brent_inr"].rolling(60).sum()
    reg_df["inr_60d"] = ret_d["usd_inr"].rolling(60).sum()
    reg_df["n50_vol_20d"] = ret_d["nifty_50"].rolling(20).std() * np.sqrt(252)
    reg_df = reg_df.dropna()
    med_vol = reg_df["n50_vol_20d"].median()

    masks = {
        "Rising Crude (60D > 0)": reg_df["crude_60d"] > 0,
        "Falling Crude (60D <= 0)": reg_df["crude_60d"] <= 0,
        "Weakening INR (60D > 0)": reg_df["inr_60d"] > 0,
        "Strengthening INR (60D <= 0)": reg_df["inr_60d"] <= 0,
        "High Volatility (> Median)": reg_df["n50_vol_20d"] > med_vol,
        "Low Volatility (<= Median)": reg_df["n50_vol_20d"] <= med_vol,
    }
    for label, mask in masks.items():
        sub = reg_df[mask]
        summary["regimes"][label] = {
            "n_days": int(len(sub)),
            "n50_vs_brent_usd": round(float(sub["nifty_50"].corr(sub["brent_usd"])), 4),
            "n50_vs_brent_inr": round(float(sub["nifty_50"].corr(sub["brent_inr"])), 4),
            "n500_vs_brent_usd": round(float(sub["nifty_500"].corr(sub["brent_usd"])), 4),
            "n500_vs_brent_inr": round(float(sub["nifty_500"].corr(sub["brent_inr"])), 4),
            "n50_vs_usd_inr": round(float(sub["nifty_50"].corr(sub["usd_inr"])), 4),
            "n500_vs_usd_inr": round(float(sub["nifty_500"].corr(sub["usd_inr"])), 4),
        }

    with open("data/analysis_summary.json", "w") as f:
        json.dump(summary, f, indent=2)

    # Print key headline findings for quick inspection
    print("=== CORRELATIONS WITH NIFTY 50 / 500 (PEARSON) ===")
    for f in ["daily", "weekly", "monthly", "annual"]:
        p = summary["correlations"][f]["pearson"]
        n = summary["correlations"][f]["n_obs"]
        print(f"  {f.upper():8s} (n={n:4d}) | N50-BrentUSD: {p['nifty_50']['brent_usd']:+.3f} | N50-BrentINR: {p['nifty_50']['brent_inr']:+.3f} | N500-BrentINR: {p['nifty_500']['brent_inr']:+.3f} | N50-USDINR: {p['nifty_50']['usd_inr']:+.3f}")

    print("\n=== WEEKLY OLS BETAS (NIFTY vs BRENT USD vs INR) ===")
    for eq in ["nifty_50", "nifty_500"]:
        for drv in ["brent_usd", "brent_inr", "usd_inr"]:
            b = summary["betas"]["weekly"][eq][drv]
            print(f"  {eq:9s} ~ {drv:9s} | beta={b['beta']:+.4f} | p={b['p_value']:.4f} | R2={b['r_squared']:.4f}")

    print("\n=== REGIME CORRELATIONS (NIFTY 500 vs BRENT INR) ===")
    for k, v in summary["regimes"].items():
        print(f"  {k:28s} (n={v['n_days']:4d}) | N50: {v['n50_vs_brent_inr']:+.3f} | N500: {v['n500_vs_brent_inr']:+.3f}")

    print("\n=== GRANGER CAUSALITY p-values (Daily, lag 1 & 2) ===")
    for eq in ["nifty_50", "nifty_500"]:
        for drv in ["brent_usd", "usd_inr", "brent_inr"]:
            g = summary["granger"][eq][drv]
            print(f"  {drv:9s} -> {eq:9s} | lag1 p={g['1']:.4f} | lag2 p={g['2']:.4f}")

    print("\nSaved data/analysis_summary.json successfully!")


if __name__ == "__main__":
    main()