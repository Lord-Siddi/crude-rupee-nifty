import json
import os
import re
from dotenv import load_dotenv
import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

load_dotenv()

st.set_page_config(
    page_title="Crude, Rupee & Nifty Correlation Dashboard",
    layout="wide",
    initial_sidebar_state="expanded",
)

SERIES_LABELS = {
    "brent_usd": "Brent Crude (USD)",
    "usd_inr": "USD/INR",
    "brent_inr": "Brent Crude (INR)",
    "nifty_50": "Nifty 50",
    "nifty_500": "Nifty 500",
}


@st.cache_data
def load_all_data():
    df_daily = pd.read_csv("data/compiled_dataset.csv", index_col="date", parse_dates=True)
    returns = {}
    cols = ["brent_usd", "usd_inr", "brent_inr", "nifty_50", "nifty_500"]
    ret_d = df_daily[[f"ret_d_{c}" for c in cols]].dropna()
    ret_d.columns = cols
    returns["Daily"] = ret_d

    for label, fname in [("Weekly", "weekly"), ("Monthly", "monthly"), ("Annual", "annual")]:
        tmp = pd.read_csv(f"data/returns_{fname}.csv", index_col="date", parse_dates=True)
        tmp.columns = [c.replace("ret_", "") for c in tmp.columns]
        returns[label] = tmp

    with open("data/analysis_summary.json") as f:
        summary = json.load(f)
    with open("data/cleaning_log.json") as f:
        cleaning_log = json.load(f)
    with open("data/macro_events.json") as f:
        events = json.load(f)
    data_dict = pd.read_csv("data/data_dictionary.csv")

    return df_daily, returns, summary, cleaning_log, events, data_dict


def parse_query_with_gemini(question: str):
    """Uses Gemini API to parse natural language into structured JSON params (no math hallucination)."""
    api_key = os.getenv("GEMINI_API_KEY") or st.secrets.get("GEMINI_API_KEY", None) if hasattr(st, "secrets") else os.getenv("GEMINI_API_KEY")
    if not api_key:
        return None, "fallback (no GEMINI_API_KEY found)"

    try:
        from google import genai
        client = genai.Client(api_key=api_key)
        prompt = f"""Extract structured parameters from this financial dashboard question.
Return ONLY valid JSON with keys:
- "series_a": one of ["nifty_50", "nifty_500", "brent_usd", "brent_inr", "usd_inr"]
- "series_b": one of ["nifty_50", "nifty_500", "brent_usd", "brent_inr", "usd_inr"]
- "year": integer year (e.g. 2022) or null
- "month": integer month 1-12 or null
- "window": integer rolling window in days (e.g. 60 or 180) or null

Question: {question}"""
        resp = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
        )
        text = resp.text.strip()
        text = re.sub(r"^```json\s*|\s*```$", "", text)
        parsed = json.loads(text)
        return parsed, "gemini-2.5-flash"
    except Exception as e:
        return None, f"fallback ({type(e).__name__})"


def fallback_parse(question: str):
    q = question.lower()
    series_found = []
    if "500" in q:
        series_found.append("nifty_500")
    if "nifty 50" in q or "nifty50" in q or ("nifty" in q and "500" not in q):
        series_found.append("nifty_50")
    if "brent inr" in q or "rupee crude" in q or "crude in inr" in q or "inr" in q and "crude" in q:
        series_found.append("brent_inr")
    elif "crude" in q or "brent" in q or "oil" in q:
        series_found.append("brent_usd")
    if "usd/inr" in q or "usdinr" in q or "rupee" in q or "fx" in q:
        if "brent_inr" not in series_found:
            series_found.append("usd_inr")

    if len(series_found) < 2:
        series_found = ["nifty_500", "brent_inr"]

    year_match = re.search(r"\b(201[6-9]|202[0-6])\b", q)
    year = int(year_match.group(1)) if year_match else None

    months = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
              "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12}
    month = next((v for k, v in months.items() if k in q), None)

    window = 180 if "180" in q else (60 if "60" in q else None)
    return {
        "series_a": series_found[0],
        "series_b": series_found[1],
        "year": year,
        "month": month,
        "window": window,
    }


def answer_deterministic_qa(question: str, ret_d: pd.DataFrame):
    parsed, mode = parse_query_with_gemini(question)
    if not parsed:
        parsed = fallback_parse(question)

    a, b = parsed.get("series_a", "nifty_500"), parsed.get("series_b", "brent_inr")
    year, month, window = parsed.get("year"), parsed.get("month"), parsed.get("window")

    if window:
        roll = ret_d[a].rolling(window).corr(ret_d[b]).dropna()
        sub = roll.copy()
        period_str = "full 10-year sample"
        if year:
            sub = sub[sub.index.year == year]
            period_str = str(year)
        if year and month:
            sub = sub[sub.index.month == month]
            period_str = f"{year}-{month:02d}"
        if sub.empty:
            return f"No data available for {period_str}.", mode, parsed
        val = sub.mean()
        return (
            f"Average **{window}-day rolling correlation** between **{SERIES_LABELS[a]}** and "
            f"**{SERIES_LABELS[b]}** in **{period_str}** was **`{val:+.3f}`** "
            f"(min: `{sub.min():+.3f}`, max: `{sub.max():+.3f}`, n={len(sub)} trading days).",
            mode,
            parsed,
        )
    else:
        sub = ret_d.copy()
        period_str = "full 10-year sample"
        if year:
            sub = sub[sub.index.year == year]
            period_str = str(year)
        if year and month:
            sub = sub[sub.index.month == month]
            period_str = f"{year}-{month:02d}"
        if len(sub) < 3:
            return f"Insufficient observations ({len(sub)}) in {period_str}.", mode, parsed
        val = sub[a].corr(sub[b])
        return (
            f"Daily Pearson correlation between **{SERIES_LABELS[a]}** and **{SERIES_LABELS[b]}** "
            f"in **{period_str}** was **`{val:+.3f}`** (n={len(sub)} trading days).",
            mode,
            parsed,
        )


def main():
    df_daily, returns, summary, cleaning_log, events, data_dict = load_all_data()
    ret_d = returns["Daily"]

    # Sidebar Controls
    st.sidebar.title("Dashboard Controls")
    freq = st.sidebar.radio("Return Frequency", ["Daily", "Weekly", "Monthly", "Annual"], index=1)
    crude_mode = st.sidebar.radio("Crude Currency", ["INR (brent_inr)", "USD (brent_usd)"], index=0)
    crude_col = "brent_inr" if "INR" in crude_mode else "brent_usd"
    roll_window = st.sidebar.selectbox("Rolling Window (days)", [60, 180], index=0)
    equity_col = st.sidebar.selectbox("Primary Equity Index", ["nifty_50", "nifty_500"], format_func=lambda x: SERIES_LABELS[x])

    min_d, max_d = ret_d.index.min().date(), ret_d.index.max().date()
    date_range = st.sidebar.date_input("Date Range", value=(min_d, max_d), min_value=min_d, max_value=max_d)
    if len(date_range) == 2:
        start_d, end_d = pd.to_datetime(date_range[0]), pd.to_datetime(date_range[1])
    else:
        start_d, end_d = pd.to_datetime(min_d), pd.to_datetime(max_d)

    # Headline Banner
    st.title("Crude, Rupee & Nifty Correlation Dashboard")
    st.info(
        "**Headline Insight:** Over the past 10+ years, **USD/INR—not crude oil—is the dominant macro hedge signal** "
        "for Indian equities. A **1% weekly rupee depreciation** coincides with a **~1.06% drop in Nifty 50** "
        "($r = -0.347$, $R^2 = 12.0\\%$, $p < 0.001$; monthly $r = -0.523$, annual $r = -0.767$), "
        "whereas Brent crude alone explains **<0.3%** of weekly returns and only turns negative in sustained rising-crude regimes ($r = -0.044$)."
    )

    # KPI Strip
    latest_dt = df_daily.index.max()
    ytd_start = df_daily[df_daily.index.year == latest_dt.year].iloc[0]
    latest_row = df_daily.iloc[-1]

    k1, k2, k3, k4, k5 = st.columns(5)
    for col_ui, key in zip([k1, k2, k3, k4], ["brent_usd", "usd_inr", "nifty_50", "nifty_500"]):
        ytd_pct = (latest_row[key] / ytd_start[key] - 1) * 100
        col_ui.metric(SERIES_LABELS[key], f"{latest_row[key]:,.2f}", f"{ytd_pct:+.1f}% YTD")

    roll_key = f"{equity_col}_vs_usd_inr"
    r_info = summary["rolling_latest"][f"{roll_window}d"][roll_key]
    k5.metric(
        f"{roll_window}D Corr (USD/INR)",
        f"{r_info['latest']:+.3f}",
        f"{(r_info['latest'] - r_info['mean_10y']):+.3f} vs 10Y avg ({r_info['mean_10y']:+.3f})",
    )

    # Row 1: Correlation Heatmap + Rolling Correlation Chart
    c1, c2 = st.columns([1, 1.45])
    with c1:
        st.subheader(f"{freq} Return Correlation Matrix")
        r_slice = returns[freq].loc[start_d:end_d]
        corr_mat = r_slice.corr()
        corr_mat.index = [SERIES_LABELS[c] for c in corr_mat.index]
        corr_mat.columns = [SERIES_LABELS[c] for c in corr_mat.columns]
        fig_hm = px.imshow(
            corr_mat,
            text_auto=".2f",
            zmin=-1,
            zmax=1,
            color_continuous_scale="RdBu_r",
            aspect="auto",
        )
        fig_hm.update_layout(height=390, margin=dict(l=10, r=10, t=25, b=10))
        st.plotly_chart(fig_hm, use_container_width=True)

    with c2:
        st.subheader(f"{roll_window}-Day Rolling Correlation ({SERIES_LABELS[equity_col]})")
        roll_df = pd.DataFrame({
            SERIES_LABELS[crude_col]: ret_d[equity_col].rolling(roll_window).corr(ret_d[crude_col]),
            "USD/INR": ret_d[equity_col].rolling(roll_window).corr(ret_d["usd_inr"]),
        }).dropna().loc[start_d:end_d]

        fig_roll = go.Figure()
        fig_roll.add_trace(go.Scatter(x=roll_df.index, y=roll_df[SERIES_LABELS[crude_col]], name=SERIES_LABELS[crude_col], line=dict(width=1.8)))
        fig_roll.add_trace(go.Scatter(x=roll_df.index, y=roll_df["USD/INR"], name="USD/INR", line=dict(width=1.8, dash="solid")))
        fig_roll.add_hline(y=0, line_dash="dash", line_color="gray", opacity=0.6)

        for ev in events:
            ev_dt = pd.to_datetime(ev["date"])
            if start_d <= ev_dt <= end_d:
                fig_roll.add_vline(x=ev_dt, line_dash="dot", line_color="rgba(120,120,120,0.45)")
                fig_roll.add_annotation(
                    x=ev_dt, y=0.95, yref="paper", text=ev["label"],
                    showarrow=False, textangle=-90, font=dict(size=9, color="gray"),
                )
        fig_roll.update_layout(height=390, margin=dict(l=10, r=10, t=25, b=10), yaxis_title="Pearson Correlation")
        st.plotly_chart(fig_roll, use_container_width=True)

    # Row 2: Lead-Lag Chart + Regime Comparison
    c3, c4 = st.columns(2)
    with c3:
        st.subheader(f"Lead-Lag Cross-Correlation (Daily, {SERIES_LABELS[equity_col]})")
        ll_data = summary["lead_lag"][equity_col][crude_col]
        ll_fx = summary["lead_lag"][equity_col]["usd_inr"]
        lags = list(range(-20, 21))
        ci_band = 1.96 / np.sqrt(len(ret_d))

        fig_ll = go.Figure()
        fig_ll.add_trace(go.Bar(x=lags, y=[ll_data[str(k)] for k in lags], name=SERIES_LABELS[crude_col], opacity=0.75))
        fig_ll.add_trace(go.Bar(x=lags, y=[ll_fx[str(k)] for k in lags], name="USD/INR", opacity=0.75))
        fig_ll.add_hline(y=ci_band, line_dash="dash", line_color="red", opacity=0.5, annotation_text="95% CI")
        fig_ll.add_hline(y=-ci_band, line_dash="dash", line_color="red", opacity=0.5)
        fig_ll.update_layout(
            barmode="group", height=350, margin=dict(l=10, r=10, t=25, b=10),
            xaxis_title="Lag (days) | Positive = Driver Leads Equity", yaxis_title="Correlation"
        )
        st.plotly_chart(fig_ll, use_container_width=True)

    with c4:
        st.subheader("Regime Comparison (Correlation with Nifty 500)")
        reg_rows = []
        for reg_name, vals in summary["regimes"].items():
            reg_rows.append({"Regime": reg_name, "Driver": SERIES_LABELS[crude_col], "Correlation": vals[f"n500_vs_{crude_col}"]})
            reg_rows.append({"Regime": reg_name, "Driver": "USD/INR", "Correlation": vals["n500_vs_usd_inr"]})
        reg_df_plot = pd.DataFrame(reg_rows)
        fig_reg = px.bar(reg_df_plot, x="Regime", y="Correlation", color="Driver", barmode="group")
        fig_reg.add_hline(y=0, line_dash="dash", line_color="gray")
        fig_reg.update_layout(height=350, margin=dict(l=10, r=10, t=25, b=10), xaxis_tickangle=-20)
        st.plotly_chart(fig_reg, use_container_width=True)

    # Row 3: AI Natural Language Q&A Box
    st.divider()
    st.subheader("AI Natural-Language Q&A (Gemini Parser + Deterministic Verification)")
    st.caption("Ask a historical correlation question—Gemini parses your intent into structured parameters, and pandas computes the exact number directly from the dataset.")
    user_q = st.text_input("Ask a question:", value="What was the 60-day correlation between Brent INR and Nifty 500 in March 2022?")
    if st.button("Ask Dashboard") and user_q:
        ans, mode, parsed = answer_deterministic_qa(user_q, ret_d)
        st.success(ans)
        with st.expander("View AI Verification Trace"):
            st.write(f"**Parser used:** `{mode}`")
            st.json(parsed)

    # Row 4: Investment Committee Commentary & Data Notes
    with st.expander("Investment Committee Recommendation & Key Limits", expanded=True):
        st.markdown("""
* **Actionable Signal:** Track **USD/INR** (not raw Brent crude) as the primary macro risk trigger for Indian equity portfolios. Every 1% weekly depreciation in INR is associated with a ~1.06% decline in Nifty 50.
* **Avoid Blind Oil-INR Hedging:** On average, Brent-USD moves slightly *with* equities during global growth phases ($r = +0.254$ monthly), while INR depreciation hurts them. Multiplying the two (`Brent × USD/INR`) masks both effects into a near-zero weekly beta ($-0.0011$).
* **Regime Awareness:** Only treat crude spikes as an equity headwind during **sustained rising-crude regimes** (60D return > 0), where Nifty 500–Brent INR turns negative ($r = -0.044$).
* **Large-Cap vs. Broad Market:** Weekly sensitivity to USD/INR is virtually identical across Nifty 50 ($\beta = -1.06$) and Nifty 500 ($\beta = -1.03$).
* **Limits:** Correlation does not establish causation; `^NSEI` and `^CRSLDX` are Price Return Indices (dividends excluded); US/UK holidays on NSE trading days were forward-filled up to 2 days (no look-ahead).
        """)

    with st.expander("Data Notes, Cleaning Log & Data Dictionary"):
        st.write(f"**Date Range:** {cleaning_log['date_range']} | **Trading Days:** {cleaning_log['final_rows']} | **Last Refresh:** {cleaning_log['run_timestamp']}")
        st.write(f"**Forward-filled rows:** {cleaning_log['ffilled_rows']} | **Outliers (>5σ flagged, not deleted):** { {k: len(v) for k, v in cleaning_log['outliers_gt_5sigma'].items()} }")
        st.dataframe(data_dict, use_container_width=True, hide_index=True)


if __name__ == "__main__":
    main()