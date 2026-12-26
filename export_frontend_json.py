import json
import os
import pandas as pd

os.makedirs("frontend/public", exist_ok=True)

df_daily = pd.read_csv("data/compiled_dataset.csv", index_col="date", parse_dates=True)
cols = ["brent_usd", "usd_inr", "brent_inr", "nifty_50", "nifty_500"]
ret_d = df_daily[[f"ret_d_{c}" for c in cols]].dropna()
ret_d.columns = cols

# Compute rolling 60D and 180D series (sampled every 3 trading days to keep JSON fast & light)
rolling_60 = pd.DataFrame({
    "nifty_50_vs_brent_usd": ret_d["nifty_50"].rolling(60).corr(ret_d["brent_usd"]),
    "nifty_50_vs_brent_inr": ret_d["nifty_50"].rolling(60).corr(ret_d["brent_inr"]),
    "nifty_50_vs_usd_inr": ret_d["nifty_50"].rolling(60).corr(ret_d["usd_inr"]),
    "nifty_500_vs_brent_usd": ret_d["nifty_500"].rolling(60).corr(ret_d["brent_usd"]),
    "nifty_500_vs_brent_inr": ret_d["nifty_500"].rolling(60).corr(ret_d["brent_inr"]),
    "nifty_500_vs_usd_inr": ret_d["nifty_500"].rolling(60).corr(ret_d["usd_inr"]),
}).dropna().round(4)

rolling_180 = pd.DataFrame({
    "nifty_50_vs_brent_usd": ret_d["nifty_50"].rolling(180).corr(ret_d["brent_usd"]),
    "nifty_50_vs_brent_inr": ret_d["nifty_50"].rolling(180).corr(ret_d["brent_inr"]),
    "nifty_50_vs_usd_inr": ret_d["nifty_50"].rolling(180).corr(ret_d["usd_inr"]),
    "nifty_500_vs_brent_usd": ret_d["nifty_500"].rolling(180).corr(ret_d["brent_usd"]),
    "nifty_500_vs_brent_inr": ret_d["nifty_500"].rolling(180).corr(ret_d["brent_inr"]),
    "nifty_500_vs_usd_inr": ret_d["nifty_500"].rolling(180).corr(ret_d["usd_inr"]),
}).dropna().round(4)

with open("data/analysis_summary.json") as f:
    summary = json.load(f)
with open("data/cleaning_log.json") as f:
    cleaning_log = json.load(f)
with open("data/macro_events.json") as f:
    events = json.load(f)

data_dict = pd.read_csv("data/data_dictionary.csv").to_dict(orient="records")

# Latest KPI snapshot + YTD %
latest_dt = df_daily.index.max()
ytd_start = df_daily[df_daily.index.year == latest_dt.year].iloc[0]
latest_row = df_daily.iloc[-1]
kpis = {}
for c in ["brent_usd", "usd_inr", "brent_inr", "nifty_50", "nifty_500"]:
    kpis[c] = {
        "latest": round(float(latest_row[c]), 2),
        "ytd_pct": round(float((latest_row[c] / ytd_start[c] - 1) * 100), 2),
    }

# Full daily returns for deterministic Q&A
daily_returns = [
    {"date": idx.strftime("%Y-%m-%d"), **{c: round(float(row[c]), 5) for c in cols}}
    for idx, row in ret_d.iterrows()
]

daily_prices = [
    {"date": idx.strftime("%Y-%m-%d"), **{c: round(float(row[c]), 2) for c in cols}}
    for idx, row in df_daily[cols].iterrows()
]

payload = {
    "kpis": kpis,
    "summary": summary,
    "cleaning_log": cleaning_log,
    "events": events,
    "data_dictionary": data_dict,
    "rolling_60": [{"date": idx.strftime("%Y-%m-%d"), **row.to_dict()} for idx, row in rolling_60.iloc[::3].iterrows()],
    "rolling_180": [{"date": idx.strftime("%Y-%m-%d"), **row.to_dict()} for idx, row in rolling_180.iloc[::3].iterrows()],
    "daily_returns": daily_returns,
    "daily_prices": daily_prices,
}

with open("frontend/public/dashboard_data.json", "w") as f:
    json.dump(payload, f)

print(f"Exported frontend/public/dashboard_data.json ({os.path.getsize('frontend/public/dashboard_data.json') / 1024:.1f} KB)")