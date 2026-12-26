"""
Step 1 & 2: Reproducible Data Compilation & Cleaning Pipeline
Project: Crude, Rupee and Nifty Correlation Dashboard
Date Range: 2016-04-01 to latest available trading day
"""

import json
import os
from datetime import datetime
import numpy as np
import pandas as pd
import yfinance as yf

os.makedirs("data/raw", exist_ok=True)

START_DATE = "2016-04-01"
END_DATE = None  # latest available

TICKERS = {
    "brent_usd": "BZ=F",      # Brent Crude Oil Front-Month Futures (USD/bbl)
    "usd_inr": "INR=X",       # USD/INR Spot Exchange Rate
    "nifty_50": "^NSEI",      # Nifty 50 Price Return Index (PRI)
    "nifty_500": "^CRSLDX",   # Nifty 500 Price Return Index (PRI)
}


def download_series(name: str, ticker: str) -> pd.Series:
    df = yf.download(ticker, start=START_DATE, end=END_DATE, auto_adjust=False, progress=False)
    if df.empty:
        raise ValueError(f"No data returned for {name} ({ticker})")
    # Handle MultiIndex columns from newer yfinance versions
    if isinstance(df.columns, pd.MultiIndex):
        col = df["Close"].iloc[:, 0]
    else:
        col = df["Close"]
    col.index = pd.to_datetime(col.index).tz_localize(None)
    col = col.sort_index()
    col.name = name
    # Save raw file for full traceability
    col.to_csv(f"data/raw/{name}_{ticker.replace('^', '').replace('=', '_')}.csv")
    return col


def main():
    cleaning_log = {
        "run_timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S IST"),
        "start_date_requested": START_DATE,
        "tickers": TICKERS,
        "missing_before_ffill": {},
        "ffilled_rows": {},
        "dropped_after_ffill": 0,
        "outliers_gt_5sigma": {},
    }

    raw = {name: download_series(name, ticker) for name, ticker in TICKERS.items()}

    # Anchor strictly to NSE trading days (^NSEI)
    nse_calendar = raw["nifty_50"].index
    df = pd.DataFrame(index=nse_calendar)
    for name, s in raw.items():
        df[name] = s.reindex(nse_calendar)

    # Record missing values on NSE trading days (mostly US/UK holidays)
    for col in ["brent_usd", "usd_inr", "nifty_500"]:
        missing_count = int(df[col].isna().sum())
        cleaning_log["missing_before_ffill"][col] = missing_count

        # Forward-fill up to 2 trading days (no back-fill to avoid look-ahead bias)
        before_na = df[col].isna()
        df[col] = df[col].ffill(limit=2)
        filled_count = int((before_na & df[col].notna()).sum())
        cleaning_log["ffilled_rows"][col] = filled_count

    # Drop any remaining rows with NaN (e.g., first day or extended holiday gap)
    pre_drop = len(df)
    df = df.dropna()
    cleaning_log["dropped_after_ffill"] = int(pre_drop - len(df))

    # Unit & sanity checks
    if (df <= 0).any().any():
        raise ValueError("Non-positive price detected after cleaning!")

    # Derived series: Brent crude priced in INR
    df["brent_inr"] = df["brent_usd"] * df["usd_inr"]

    # Daily log returns: r_t = ln(P_t / P_{t-1})
    price_cols = ["brent_usd", "usd_inr", "brent_inr", "nifty_50", "nifty_500"]
    for col in price_cols:
        ret_col = f"ret_d_{col}"
        df[ret_col] = np.log(df[col] / df[col].shift(1))

        # Flag >5 sigma outliers (logged for verification, NOT deleted)
        std = df[ret_col].std()
        mean = df[ret_col].mean()
        outliers = df.loc[(df[ret_col] - mean).abs() > 5 * std, ret_col]
        cleaning_log["outliers_gt_5sigma"][col] = [
            {"date": idx.strftime("%Y-%m-%d"), "log_return": round(float(val), 5)}
            for idx, val in outliers.items()
        ]

    # Save compiled daily dataset
    df.index.name = "date"
    df.to_csv("data/compiled_dataset.csv")

    # Save pre-resampled return tables (W-FRI, ME, YE) for fast dashboard loading
    for freq_label, rule in [("weekly", "W-FRI"), ("monthly", "ME"), ("annual", "YE")]:
        resampled = df[price_cols].resample(rule).last().dropna()
        ret_df = np.log(resampled / resampled.shift(1)).dropna()
        ret_df.columns = [f"ret_{c}" for c in ret_df.columns]
        ret_df.index.name = "date"
        ret_df.to_csv(f"data/returns_{freq_label}.csv")

    # Build Data Dictionary
    data_dict = pd.DataFrame([
        ["date", "NSE Trading Calendar (^NSEI)", "YYYY-MM-DD", "Inner-joined on NSE trading days; US/UK holidays forward-filled (max 2 days)"],
        ["brent_usd", "Yahoo Finance (BZ=F)", "USD/barrel", "Raw closing price of Brent Crude front-month futures"],
        ["usd_inr", "Yahoo Finance (INR=X)", "INR per 1 USD", "Spot exchange rate; rising value = weaker Indian Rupee"],
        ["brent_inr", "Derived", "INR/barrel", "brent_usd * usd_inr"],
        ["nifty_50", "Yahoo Finance (^NSEI)", "Index Points (PRI)", "Price Return Index (excludes dividends for clean short-horizon return correlations)"],
        ["nifty_500", "Yahoo Finance (^CRSLDX)", "Index Points (PRI)", "Price Return Index matching Nifty 50 for apples-to-apples large-cap vs. broad-market comparison"],
        ["ret_d_<series>", "Derived", "Log return", "ln(P_t / P_{t-1}) at daily trading-day frequency"],
    ], columns=["field", "source", "unit", "derivation_and_notes"])
    data_dict.to_csv("data/data_dictionary.csv", index=False)

    cleaning_log["final_rows"] = len(df)
    cleaning_log["date_range"] = f"{df.index.min().strftime('%Y-%m-%d')} to {df.index.max().strftime('%Y-%m-%d')}"
    with open("data/cleaning_log.json", "w") as f:
        json.dump(cleaning_log, f, indent=2)

    print("Done! Dataset summary:")
    print(f"  Range: {cleaning_log['date_range']}")
    print(f"  Rows : {cleaning_log['final_rows']}")
    print(f"  Forward-filled rows: {cleaning_log['ffilled_rows']}")
    print(f"  Outliers (>5 sigma): { {k: len(v) for k, v in cleaning_log['outliers_gt_5sigma'].items()} }")


if __name__ == "__main__":
    main()