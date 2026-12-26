import React, { useEffect, useMemo, useState } from "react";
import { parseQuestionWithGemini } from "./geminiParser";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  BarChart,
  Bar,
  Legend,
} from "recharts";

const LABELS = {
  brent_usd: "Brent (USD)",
  usd_inr: "USD/INR",
  brent_inr: "Brent (INR)",
  nifty_50: "Nifty 50",
  nifty_500: "Nifty 500",
};

const SERIES_KEYS = ["brent_usd", "usd_inr", "brent_inr", "nifty_50", "nifty_500"];

const DATE_PRESETS = [
  { label: "Full 10Y", start: "2016-04-01", end: "2026-12-31" },
  { label: "COVID 2020", start: "2020-01-01", end: "2020-12-31" },
  { label: "Ukraine 2022", start: "2022-01-01", end: "2022-12-31" },
  { label: "Post-2023", start: "2023-01-01", end: "2026-12-31" },
  { label: "Last 1Y", start: "2025-12-23", end: "2026-12-31" },
];

const SAMPLE_QUESTIONS = [
  "What was the 60-day correlation between Brent INR and Nifty 500 in March 2022?",
  "What was the daily correlation between USD/INR and Nifty 50 in 2020?",
  "What was the 180-day correlation between Brent USD and Nifty 50 in 2023?",
  "What was the daily correlation between Brent INR and Nifty 50 in 2022?",
];

function corrColor(val) {
  if (val >= 0) {
    const a = Math.min(Math.abs(val), 1) * 0.82;
    return `rgba(37, 99, 235, ${a})`;
  }
  const a = Math.min(Math.abs(val), 1) * 0.82;
  return `rgba(220, 38, 38, ${a})`;
}

function pearson(xs, ys) {
  const n = xs.length;
  if (n < 3) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return dx === 0 || dy === 0 ? 0 : num / Math.sqrt(dx * dy);
}

function runDeterministicQA(question, dailyReturns, rolling60, rolling180) {
  const q = question.toLowerCase();
  const found = [];
  if (q.includes("500")) found.push("nifty_500");
  if (q.includes("nifty 50") || (q.includes("nifty") && !q.includes("500"))) found.push("nifty_50");
  if (q.includes("brent inr") || (q.includes("crude") && q.includes("inr")) || q.includes("rupee crude")) found.push("brent_inr");
  else if (q.includes("crude") || q.includes("brent") || q.includes("oil")) found.push("brent_usd");
  if ((q.includes("usd/inr") || q.includes("usdinr") || q.includes("rupee") || q.includes("fx")) && !found.includes("brent_inr")) found.push("usd_inr");

  const a = found[0] || "nifty_500";
  const b = found[1] || "brent_inr";
  const yearMatch = q.match(/\b(201[6-9]|202[0-6])\b/);
  const year = yearMatch ? yearMatch[1] : null;
  const months = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  const monthKey = Object.keys(months).find((m) => q.includes(m));
  const month = monthKey ? months[monthKey] : null;
  const win = q.includes("180") ? 180 : q.includes("60") ? 60 : null;

  if (win) {
    const src = win === 180 ? rolling180 : rolling60;
    const key = src[0][`${a}_vs_${b}`] !== undefined ? `${a}_vs_${b}` : `${b}_vs_${a}`;
    const filtered = src.filter((r) => {
      if (year && !r.date.startsWith(year)) return false;
      if (year && month && !r.date.startsWith(`${year}-${month}`)) return false;
      return true;
    });
    if (!filtered.length || filtered[0][key] === undefined) {
      return { text: "No matching rolling correlation data for that combination.", params: { a, b, year, month, win } };
    }
    const vals = filtered.map((r) => r[key]);
    const avg = vals.reduce((x, y) => x + y, 0) / vals.length;
    return {
      text: `Average ${win}D rolling correlation (${LABELS[a]} vs ${LABELS[b]}) in ${year ? (month ? `${year}-${month}` : year) : "10Y sample"}: ${avg >= 0 ? "+" : ""}${avg.toFixed(3)} (min ${Math.min(...vals).toFixed(3)}, max ${Math.max(...vals).toFixed(3)}, n=${vals.length} pts).`,
      params: { series_a: a, series_b: b, year, month, window: win, method: "deterministic-pandas-export" },
    };
  }

  const filtered = dailyReturns.filter((r) => {
    if (year && !r.date.startsWith(year)) return false;
    if (year && month && !r.date.startsWith(`${year}-${month}`)) return false;
    return true;
  });
  const rVal = pearson(filtered.map((x) => x[a]), filtered.map((x) => x[b]));
  return {
    text: `Daily Pearson correlation (${LABELS[a]} vs ${LABELS[b]}) in ${year ? (month ? `${year}-${month}` : year) : "10Y sample"}: ${rVal >= 0 ? "+" : ""}${rVal.toFixed(3)} (n=${filtered.length} trading days).`,
    params: { series_a: a, series_b: b, year, month, window: null, method: "deterministic-pandas-export" },
  };
}

export default function App() {
  const [data, setData] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [freq, setFreq] = useState("weekly");
  const [crude, setCrude] = useState("brent_inr");
  const [equity, setEquity] = useState("nifty_50");
  const [rollWin, setRollWin] = useState(60);
  const [dateStart, setDateStart] = useState("2016-04-01");
  const [dateEnd, setDateEnd] = useState("2026-12-31");
  const [showEvents, setShowEvents] = useState(true);
  const [question, setQuestion] = useState(SAMPLE_QUESTIONS[0]);
  const [qaResult, setQaResult] = useState(null);
  const [qaLoading, setQaLoading] = useState(false);

  useEffect(() => {
    fetch("/dashboard_data.json")
      .then((r) => r.json())
      .then((d) => setData(d));
  }, []);

  async function handleAsk(qText) {
    if (!data) return;
    setQaLoading(true);
    const { parsed, mode } = await parseQuestionWithGemini(qText);

    if (parsed) {
      // 1. Handle PRICE lookups (e.g., "What was 1 dollar equal to rupee yesterday?")
      if (parsed.intent === "price" && data.daily_prices?.length) {
        const s = parsed.series_a;
        let row = data.daily_prices[data.daily_prices.length - 1]; // default to latest trading day
        if (parsed.date) {
          const exact = data.daily_prices.find((r) => r.date === parsed.date);
          const prior = [...data.daily_prices].reverse().find((r) => r.date <= parsed.date);
          row = exact || prior || row;
        }
        setQaResult({
          text: `${LABELS[s]} on ${row.date}: ${row[s].toLocaleString()} (closest available trading day).`,
          params: { ...parsed, parser: mode, verification: "exact close from compiled_dataset.csv" },
        });
        setQaLoading(false);
        return;
      }

      // 2. Handle CORRELATION lookups
      const a = parsed.series_a;
      const b = parsed.series_b;
      const year = parsed.year ? String(parsed.year) : null;
      const month = parsed.month ? String(parsed.month).padStart(2, "0") : null;
      const win = parsed.window === 180 ? 180 : parsed.window === 60 ? 60 : null;

      if (win) {
        const src = win === 180 ? data.rolling_180 : data.rolling_60;
        const key = src[0][`${a}_vs_${b}`] !== undefined ? `${a}_vs_${b}` : `${b}_vs_${a}`;
        const filtered = src.filter((r) => {
          if (year && !r.date.startsWith(year)) return false;
          if (year && month && !r.date.startsWith(`${year}-${month}`)) return false;
          return true;
        });
        if (filtered.length && filtered[0][key] !== undefined) {
          const vals = filtered.map((r) => r[key]);
          const avg = vals.reduce((x, y) => x + y, 0) / vals.length;
          setQaResult({
            text: `Average ${win}D rolling correlation (${LABELS[a]} vs ${LABELS[b]}) in ${year ? (month ? `${year}-${month}` : year) : "10Y sample"}: ${avg >= 0 ? "+" : ""}${avg.toFixed(3)} (min ${Math.min(...vals).toFixed(3)}, max ${Math.max(...vals).toFixed(3)}, n=${vals.length} pts).`,
            params: { ...parsed, parser: mode, verification: "exact calculation on dataset" },
          });
          setQaLoading(false);
          return;
        }
      }

      const filtered = data.daily_returns.filter((r) => {
        if (year && !r.date.startsWith(year)) return false;
        if (year && month && !r.date.startsWith(`${year}-${month}`)) return false;
        return true;
      });
      const rVal = pearson(filtered.map((x) => x[a]), filtered.map((x) => x[b]));
      setQaResult({
        text: `Daily Pearson correlation (${LABELS[a]} vs ${LABELS[b]}) in ${year ? (month ? `${year}-${month}` : year) : "10Y sample"}: ${rVal >= 0 ? "+" : ""}${rVal.toFixed(3)} (n=${filtered.length} trading days).`,
        params: { ...parsed, parser: mode, verification: "exact calculation on dataset" },
      });
      setQaLoading(false);
      return;
    }

    const fallback = runDeterministicQA(qText, data.daily_returns, data.rolling_60, data.rolling_180);
    fallback.params.parser = mode;
    setQaResult(fallback);
    setQaLoading(false);
  }
  const filteredDaily = useMemo(() => {
    if (!data) return [];
    return data.daily_returns.filter((r) => r.date >= dateStart && r.date <= dateEnd);
  }, [data, dateStart, dateEnd]);

  const activeCorrMatrix = useMemo(() => {
    if (!data) return null;
    if (freq === "daily" && filteredDaily.length >= 10) {
      const mat = {};
      for (const r of SERIES_KEYS) {
        mat[r] = {};
        const xs = filteredDaily.map((d) => d[r]);
        for (const c of SERIES_KEYS) {
          mat[r][c] = pearson(xs, filteredDaily.map((d) => d[c]));
        }
      }
      return { matrix: mat, n: filteredDaily.length, note: "Dynamic date-sliced" };
    }
    return {
      matrix: data.summary.correlations[freq].pearson,
      n: data.summary.correlations[freq].n_obs,
      note: "Full 10Y sample",
    };
  }, [data, freq, filteredDaily]);

  const rollData = useMemo(() => {
    if (!data) return [];
    const src = rollWin === 60 ? data.rolling_60 : data.rolling_180;
    return src
      .filter((row) => row.date >= dateStart && row.date <= dateEnd)
      .map((row) => ({
        date: row.date,
        Crude: row[`${equity}_vs_${crude}`],
        "USD/INR": row[`${equity}_vs_usd_inr`],
      }));
  }, [data, rollWin, equity, crude, dateStart, dateEnd]);

  const visibleEvents = useMemo(() => {
    if (!data || !showEvents || !rollData.length) return [];
    return data.events.filter((e) => e.date >= dateStart && e.date <= dateEnd);
  }, [data, showEvents, rollData, dateStart, dateEnd]);

  const leadLagData = useMemo(() => {
    if (!data) return [];
    const llC = data.summary.lead_lag[equity][crude];
    const llF = data.summary.lead_lag[equity].usd_inr;
    return Array.from({ length: 41 }, (_, i) => i - 20).map((k) => ({
      lag: k,
      Crude: llC[String(k)],
      "USD/INR": llF[String(k)],
    }));
  }, [data, equity, crude]);

  const regimeData = useMemo(() => {
    if (!data) return [];
    return Object.entries(data.summary.regimes).map(([name, vals]) => ({
      name: name.replace(" (60D > 0)", " (+)").replace(" (60D <= 0)", " (-)"),
      Crude: vals[`n500_vs_${crude}`],
      "USD/INR": vals.n500_vs_usd_inr,
    }));
  }, [data, crude]);

  if (!data) {
    return (
      <div style={{ padding: 48, fontFamily: "Inter, system-ui, sans-serif", color: "#334155" }}>
        Loading dashboard data...
      </div>
    );
  }

  const rollInfo = data.summary.rolling_latest[`${rollWin}d`][`${equity}_vs_usd_inr`];
  const weeklyBetaFX = data.summary.betas.weekly[equity].usd_inr;
  const weeklyBetaCrude = data.summary.betas.weekly[equity][crude];

  const card = {
    background: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: 12,
    padding: 18,
    boxShadow: "0 1px 4px rgba(15,23,42,0.04)",
  };

  const pillBtn = (active) => ({
    padding: "6px 12px",
    borderRadius: 999,
    border: active ? "1px solid #1d4ed8" : "1px solid #cbd5e1",
    background: active ? "#1d4ed8" : "#fff",
    color: active ? "#fff" : "#334155",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.15s ease",
  });

  const tabBtn = (id, label) => (
    <button
      onClick={() => setActiveTab(id)}
      style={{
        padding: "9px 16px",
        borderRadius: 8,
        border: "none",
        background: activeTab === id ? "#0f172a" : "transparent",
        color: activeTab === id ? "#fff" : "#475569",
        fontSize: 13,
        fontWeight: 600,
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );

  return (
    <div style={{ fontFamily: "Inter, system-ui, sans-serif", background: "#f1f5f9", color: "#0f172a", minHeight: "100vh", padding: "20px 28px" }}>
      <div style={{ maxWidth: "100%", margin: 0 }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, color: "#1d4ed8" }}>
              Investment Committee Macro Monitor
            </div>
            <h1 style={{ fontSize: 26, fontWeight: 800, margin: "4px 0 0 0" }}>
              Crude, Rupee &amp; Nifty Correlation Dashboard
            </h1>
          </div>
          <div style={{ display: "flex", gap: 6, background: "#e2e8f0", padding: 4, borderRadius: 10 }}>
            {tabBtn("overview", "Overview & Rolling")}
            {tabBtn("leadlag", "Lead-Lag & Granger")}
            {tabBtn("regimes", "Regime Analysis")}
            {tabBtn("data", "Data Notes & Dictionary")}
          </div>
        </div>

        {/* Headline Insight Banner */}
        <div
          style={{
            background: "linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%)",
            color: "#f8fafc",
            borderRadius: 14,
            padding: "24px 28px",
            marginBottom: 20,
            boxShadow: "0 4px 14px rgba(15, 23, 42, 0.12)",
          }}
        >
          <span
            style={{
              display: "inline-block",
              background: "#3b82f6",
              color: "#fff",
              padding: "3px 10px",
              borderRadius: 4,
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: 0.8,
              marginBottom: 10,
              textTransform: "uppercase",
            }}
          >
            Headline Insight
          </span>
          <h2
            style={{
              fontSize: 25,
              fontWeight: 800,
              lineHeight: 1.25,
              margin: "0 0 10px 0",
              color: "#ffffff",
            }}
          >
            USD/INR—not crude oil—is the dominant macro hedge signal for Indian equities.
          </h2>
          <p
            style={{
              fontSize: 15,
              lineHeight: 1.6,
              margin: 0,
              color: "#dbeafe",
            }}
          >
            Over the past 10+ years, a <strong>1% weekly rupee depreciation</strong> coincides with a{" "}
            <strong>~1.06% drop in Nifty 50</strong> (r = −0.347, R² = 12.0%, p &lt; 0.001; monthly r = −0.523, annual r = −0.767),
            whereas Brent crude alone explains <strong>&lt;0.3%</strong> of weekly returns and flips negative only in sustained rising-crude regimes (r = −0.044).
          </p>
        </div>

        {/* KPI Strip */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 12, marginBottom: 18 }}>
          {["brent_usd", "usd_inr", "nifty_50", "nifty_500"].map((k) => {
            const kpi = data.kpis[k];
            const pos = kpi.ytd_pct >= 0;
            return (
              <div key={k} style={card}>
                <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700, textTransform: "uppercase" }}>{LABELS[k]}</div>
                <div style={{ fontSize: 21, fontWeight: 800, marginTop: 4 }}>{kpi.latest.toLocaleString()}</div>
                <div style={{ fontSize: 12, fontWeight: 600, color: pos ? "#16a34a" : "#dc2626", marginTop: 2 }}>
                  {pos ? "▲ +" : "▼ "}{kpi.ytd_pct}% YTD
                </div>
              </div>
            );
          })}
          <div style={card}>
            <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700, textTransform: "uppercase" }}>{rollWin}D Corr (USD/INR)</div>
            <div style={{ fontSize: 21, fontWeight: 800, marginTop: 4 }}>{rollInfo.latest >= 0 ? "+" : ""}{rollInfo.latest.toFixed(3)}</div>
            <div style={{ fontSize: 11.5, color: "#475569", marginTop: 2 }}>10Y avg: {rollInfo.mean_10y.toFixed(3)}</div>
          </div>
          <div style={card}>
            <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700, textTransform: "uppercase" }}>Weekly β ({LABELS[equity]})</div>
            <div style={{ fontSize: 21, fontWeight: 800, marginTop: 4, color: "#dc2626" }}>{weeklyBetaFX.beta.toFixed(2)}</div>
            <div style={{ fontSize: 11.5, color: "#475569", marginTop: 2 }}>FX | {LABELS[crude]}: {weeklyBetaCrude.beta >= 0 ? "+" : ""}{weeklyBetaCrude.beta.toFixed(3)}</div>
          </div>
        </div>

        {/* Dynamic Filter Toolbar */}
        <div style={{ ...card, display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", justifyContent: "space-between", marginBottom: 18, padding: "12px 18px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center" }}>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Freq:{" "}
              <select value={freq} onChange={(e) => setFreq(e.target.value)} style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Crude:{" "}
              <select value={crude} onChange={(e) => setCrude(e.target.value)} style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}>
                <option value="brent_inr">Brent (INR)</option>
                <option value="brent_usd">Brent (USD)</option>
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Equity:{" "}
              <select value={equity} onChange={(e) => setEquity(e.target.value)} style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}>
                <option value="nifty_50">Nifty 50</option>
                <option value="nifty_500">Nifty 500</option>
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Rolling:{" "}
              <select value={rollWin} onChange={(e) => setRollWin(Number(e.target.value))} style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}>
                <option value={60}>60D</option>
                <option value={180}>180D</option>
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}>
              <input type="checkbox" checked={showEvents} onChange={(e) => setShowEvents(e.target.checked)} />
              Events
            </label>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            {DATE_PRESETS.map((p) => (
              <button
                key={p.label}
                style={pillBtn(dateStart === p.start && dateEnd === p.end)}
                onClick={() => { setDateStart(p.start); setDateEnd(p.end); }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* TAB 1: OVERVIEW */}
        {activeTab === "overview" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1.45fr", gap: 16, marginBottom: 18 }}>
            <div style={card}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>{freq.toUpperCase()} Correlation Matrix</h3>
                <span style={{ fontSize: 11, color: "#64748b" }}>{activeCorrMatrix.note} · n={activeCorrMatrix.n}</span>
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={{ padding: 6 }}></th>
                    {SERIES_KEYS.map((c) => <th key={c} style={{ padding: 6, color: "#475569" }}>{LABELS[c]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {SERIES_KEYS.map((row) => (
                    <tr key={row}>
                      <td style={{ padding: 6, fontWeight: 600, color: "#334155" }}>{LABELS[row]}</td>
                      {SERIES_KEYS.map((col) => {
                        const val = activeCorrMatrix.matrix[row][col];
                        return (
                          <td
                            key={col}
                            style={{
                              padding: 11, textAlign: "center", fontWeight: 700,
                              background: corrColor(val), color: Math.abs(val) > 0.45 ? "#fff" : "#0f172a",
                              border: "1px solid #f1f5f9", borderRadius: 4,
                            }}
                          >
                            {val.toFixed(2)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={card}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>{rollWin}-Day Rolling Correlation ({LABELS[equity]})</h3>
                <span style={{ fontSize: 11, color: "#64748b" }}>{dateStart} to {dateEnd}</span>
              </div>
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={rollData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={55} />
                  <YAxis domain={[-0.9, 0.8]} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend />
                  <ReferenceLine y={0} stroke="#64748b" strokeDasharray="4 4" />
                  {visibleEvents.map((ev) => (
                    <ReferenceLine
                      key={ev.date}
                      x={ev.date}
                      stroke="#94a3b8"
                      strokeDasharray="3 3"
                      label={{ value: ev.label.slice(0, 14), position: "insideTopLeft", fontSize: 9, fill: "#475569" }}
                    />
                  ))}
                  <Line type="monotone" dataKey="Crude" stroke="#2563eb" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="USD/INR" stroke="#dc2626" dot={false} strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* TAB 2: LEAD-LAG & GRANGER */}
        {activeTab === "leadlag" && (
          <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 16, marginBottom: 18 }}>
            <div style={card}>
              <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Lead-Lag Cross-Correlation ({LABELS[equity]}, Daily)</h3>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={leadLagData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="lag" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend />
                  <ReferenceLine y={0.038} stroke="#ef4444" strokeDasharray="3 3" />
                  <ReferenceLine y={-0.038} stroke="#ef4444" strokeDasharray="3 3" />
                  <Bar dataKey="Crude" fill="#2563eb" />
                  <Bar dataKey="USD/INR" fill="#dc2626" />
                </BarChart>
              </ResponsiveContainer>
              <div style={{ fontSize: 12, color: "#475569", marginTop: 8 }}>
                Positive lags (+k) mean the driver moves <strong>k trading days before</strong> {LABELS[equity]}. Dashed red lines mark 95% confidence bounds (±0.038).
              </div>
            </div>

            <div style={card}>
              <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Granger Causality Test (p-values)</h3>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: "#f8fafc", textAlign: "left" }}>
                    <th style={{ padding: 8 }}>Driver → {LABELS[equity]}</th>
                    <th style={{ padding: 8 }}>Lag 1</th>
                    <th style={{ padding: 8 }}>Lag 2</th>
                    <th style={{ padding: 8 }}>Lag 5</th>
                  </tr>
                </thead>
                <tbody>
                  {["brent_usd", "brent_inr", "usd_inr"].map((drv) => {
                    const g = data.summary.granger[equity][drv];
                    return (
                      <tr key={drv} style={{ borderTop: "1px solid #e2e8f0" }}>
                        <td style={{ padding: 8, fontWeight: 600 }}>{LABELS[drv]}</td>
                        {["1", "2", "5"].map((l) => (
                          <td key={l} style={{ padding: 8, fontWeight: 700, color: g[l] < 0.05 ? "#16a34a" : "#64748b" }}>
                            {g[l].toFixed(4)} {g[l] < 0.05 ? "✓" : ""}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div style={{ fontSize: 12, color: "#475569", marginTop: 12, lineHeight: 1.5 }}>
                All three drivers reject the null of no short-term predictive content at lags 1–2 (<strong>p &lt; 0.05</strong>), though economic effect size (R²) is largest for <strong>USD/INR</strong>.
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: REGIMES */}
        {activeTab === "regimes" && (
          <div style={{ ...card, marginBottom: 18 }}>
            <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Regime Comparison (Correlation with Nifty 500)</h3>
            <ResponsiveContainer width="100%" height={310}>
              <BarChart data={regimeData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <ReferenceLine y={0} stroke="#64748b" />
                <Bar dataKey="Crude" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="USD/INR" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            <div style={{ marginTop: 12, fontSize: 13, color: "#334155", lineHeight: 1.55 }}>
              <strong>Key Takeaway:</strong> Static 10-year averages hide regime flips. When crude is in a <strong>sustained rising regime (60D &gt; 0)</strong>,
              Nifty 500 vs. Brent-INR flips negative (<strong>r = −0.044</strong>), compared to <strong>+0.081</strong> during falling-crude periods.
            </div>
          </div>
        )}

        {/* TAB 4: DATA NOTES & DICTIONARY */}
        {activeTab === "data" && (
          <div style={{ ...card, marginBottom: 18 }}>
            <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Data Dictionary &amp; Cleaning Audit</h3>
            <div style={{ fontSize: 13, color: "#334155", marginBottom: 12 }}>
              <strong>Range:</strong> {data.cleaning_log.date_range} ({data.cleaning_log.final_rows} aligned NSE trading days) &nbsp;|&nbsp;
              <strong>Forward-filled US/UK holiday gaps:</strong> {JSON.stringify(data.cleaning_log.ffilled_rows)} &nbsp;|&nbsp;
              <strong>Last refresh:</strong> {data.cleaning_log.run_timestamp}
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ background: "#f8fafc", textAlign: "left" }}>
                  <th style={{ padding: 8 }}>Field</th>
                  <th style={{ padding: 8 }}>Source</th>
                  <th style={{ padding: 8 }}>Unit</th>
                  <th style={{ padding: 8 }}>Derivation &amp; Notes</th>
                </tr>
              </thead>
              <tbody>
                {data.data_dictionary.map((row) => (
                  <tr key={row.field} style={{ borderTop: "1px solid #e2e8f0" }}>
                    <td style={{ padding: 8, fontWeight: 700 }}>{row.field}</td>
                    <td style={{ padding: 8 }}>{row.source}</td>
                    <td style={{ padding: 8 }}>{row.unit}</td>
                    <td style={{ padding: 8, color: "#475569" }}>{row.derivation_and_notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Deterministic Natural-Language Q&A (Always Visible) */}
        <div style={{ ...card, marginBottom: 18 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>AI-Assisted Natural-Language Q&amp;A (Verified Deterministic Output)</h3>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
            {SAMPLE_QUESTIONS.map((sq) => (
              <button
                key={sq}
                style={{ ...pillBtn(question === sq), fontSize: 11.5 }}
                onClick={() => {
                  setQuestion(sq);
                  handleAsk(sq);
                }}
              >
                {sq.length > 52 ? sq.slice(0, 52) + "…" : sq}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !qaLoading) handleAsk(question);
              }}
              style={{ flex: 1, padding: "10px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 14 }}
            />
            <button
              disabled={qaLoading}
              onClick={() => handleAsk(question)}
              style={{ background: "#0f172a", color: "#fff", border: "none", borderRadius: 8, padding: "10px 20px", fontWeight: 700, cursor: "pointer", opacity: qaLoading ? 0.6 : 1 }}
            >
              {qaLoading ? "Thinking..." : "Run Query"}
            </button>
          </div>
          {qaResult && (
            <div style={{ marginTop: 12, padding: 12, background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 8, fontSize: 14 }}>
              <div>{qaResult.text}</div>
              <pre style={{ fontSize: 11, color: "#475569", marginTop: 6, marginBottom: 0 }}>{JSON.stringify(qaResult.params)}</pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}