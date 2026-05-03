"use client";

import { useEffect, useRef, useState } from "react";
import { Chart, registerables } from "chart.js";
Chart.register(...registerables);

const POPULAR = [
  "RELIANCE", "TCS", "INFY", "HDFCBANK", "WIPRO",
  "BAJFINANCE", "TATAMOTORS", "ITC", "SBIN", "MARUTI",
  "ICICIBANK", "AXISBANK", "KOTAKBANK", "HINDUNILVR",
];
const TIMES = ["1D", "5D", "1W", "1M", "1Y", "3Y", "5Y"];

const AGENTS = [
  { id: 1, name: "Data Fetcher" },
  { id: 2, name: "Pattern AI" },
  { id: 3, name: "Backtester" },
  { id: 4, name: "Strategy AI" },
  { id: 5, name: "Orchestrator" },
];

type AgentState = "idle" | "run" | "done" | "err";

export default function HomePage() {
  const [exchange, setExchange] = useState<"NSE" | "BSE">("NSE");
  const [timePeriod, setTimePeriod] = useState("1M");
  const [symbol, setSymbol] = useState("");
  const [chartType, setChartType] = useState<"line" | "candle">("line");
  const [indicators, setIndicators] = useState({ ma20: true, ma50: true, bb: false, rsi: true });

  const [agentStates, setAgentStates] = useState<Record<number, { state: AgentState; msg: string }>>(
    Object.fromEntries(AGENTS.map(a => [a.id, { state: "idle", msg: "Ready" }]))
  );
  const [stock, setStock] = useState<any>(null);
  const [patterns, setPatterns] = useState<any[]>([]);
  const [backtest, setBacktest] = useState<any>(null);
  const [strategies, setStrategies] = useState<any[]>([]);
  const [narrative, setNarrative] = useState("");
  const [analysisId, setAnalysisId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [providerLabel, setProviderLabel] = useState("CHECKING...");

  const [chatMessages, setChatMessages] = useState<{ role: string; content: string }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);

  const mainChartRef = useRef<HTMLCanvasElement>(null);
  const rsiChartRef = useRef<HTMLCanvasElement>(null);
  const volChartRef = useRef<HTMLCanvasElement>(null);
  const btChartRef = useRef<HTMLCanvasElement>(null);
  const chartsRef = useRef<{ main?: Chart; rsi?: Chart; vol?: Chart; bt?: Chart }>({});
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Health check
  useEffect(() => {
    fetch("/api/health")
      .then(r => r.json())
      .then(d => setProviderLabel(d.provider_label?.toUpperCase() || "READY"))
      .catch(() => setProviderLabel("API OFFLINE"));
  }, []);

  // Re-render charts when stock data, indicators, or chart type changes
  useEffect(() => { if (stock) rebuildCharts(); }, [stock, chartType, indicators]);
  useEffect(() => { if (backtest) rebuildBacktestChart(); }, [backtest]);
  useEffect(() => { chatScrollRef.current?.scrollTo(0, 99999); }, [chatMessages]);

  const setAgent = (id: number, state: AgentState, msg: string) =>
    setAgentStates(s => ({ ...s, [id]: { state, msg } }));

  function resetAgents() {
    setAgentStates(Object.fromEntries(AGENTS.map(a => [a.id, { state: "idle" as AgentState, msg: "Ready" }])));
  }

  async function runAnalysis() {
    if (!symbol.trim()) {
      alert("Please enter a stock symbol.");
      return;
    }

    setRunning(true);
    setErr(null);
    setNarrative("");
    setStock(null);
    setPatterns([]);
    setBacktest(null);
    setStrategies([]);
    setAnalysisId(null);
    setChatMessages([]);
    resetAgents();

    const params = new URLSearchParams({
      symbol: symbol.toUpperCase(),
      exchange,
      time_period: timePeriod,
    });
    const es = new EventSource(`/api/analyze/stream?${params}`);

    es.addEventListener("agent", e => {
      const d = JSON.parse((e as MessageEvent).data);
      setAgent(d.agent, d.status, d.msg);
    });
    es.addEventListener("stock", e => setStock(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("patterns", e => setPatterns(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("backtest", e => setBacktest(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("strategies", e => setStrategies(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("narrative", e => {
      const d = JSON.parse((e as MessageEvent).data);
      typewrite(d.text);
    });
    es.addEventListener("done", e => {
      const d = JSON.parse((e as MessageEvent).data);
      setAnalysisId(d.analysis_id);
      es.close();
      setRunning(false);
      setChatMessages([{
        role: "assistant",
        content: `Analysis complete for <strong>${symbol.toUpperCase()}</strong>. Ask me anything!`,
      }]);
    });
    es.addEventListener("error", (e: any) => {
      try {
        const d = JSON.parse(e.data);
        setErr(d.message);
      } catch {
        setErr("Connection lost — please try again.");
      }
      es.close();
      setRunning(false);
    });
    es.onerror = () => { es.close(); setRunning(false); };
  }

  async function typewrite(html: string) {
    let buf = "";
    for (let i = 0; i < html.length; i++) {
      buf += html[i];
      setNarrative(buf);
      if (i % 4 === 0) await new Promise(r => setTimeout(r, 16));
    }
  }

  async function sendChat() {
    if (!chatInput.trim() || !analysisId) return;
    const msg = chatInput.trim();
    setChatInput("");
    setChatMessages(m => [...m, { role: "user", content: escapeHtml(msg) }]);
    setChatSending(true);

    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          analysis_id: analysisId,
          message: msg,
          history: chatMessages.slice(-6),
        }),
      });
      const d = await r.json();
      setChatMessages(m => [...m, { role: "assistant", content: d.reply || d.error }]);
    } catch {
      setChatMessages(m => [...m, { role: "assistant", content: "Error — please try again." }]);
    }
    setChatSending(false);
  }

  function rebuildCharts() {
    if (!stock) return;
    const bars = stock.bars;
    const labels = bars.map((b: any) => b.t);
    const closes = bars.map((b: any) => b.c);
    const opens = bars.map((b: any) => b.o);
    const highs = bars.map((b: any) => b.h);
    const lows = bars.map((b: any) => b.l);
    const vols = bars.map((b: any) => b.v);

    [chartsRef.current.main, chartsRef.current.rsi, chartsRef.current.vol].forEach(c => c?.destroy());

    const ds: any[] = [];
    if (chartType === "candle") {
      ds.push({
        type: "bar", label: "Price",
        data: closes.map((c: number, i: number) => [lows[i], highs[i]]),
        backgroundColor: closes.map((c: number, i: number) => c >= opens[i] ? "rgba(0,229,160,0.6)" : "rgba(255,77,109,0.6)"),
        borderColor: closes.map((c: number, i: number) => c >= opens[i] ? "#00e5a0" : "#ff4d6d"),
        borderWidth: 1, borderSkipped: false, barPercentage: 0.7,
      });
    } else {
      ds.push({
        type: "line", label: "Price", data: closes,
        borderColor: "#00e5a0", borderWidth: 2, pointRadius: 0, tension: 0.3, fill: true,
        backgroundColor: (ctx: any) => {
          const g = ctx.chart.ctx.createLinearGradient(0, 0, 0, 280);
          g.addColorStop(0, "rgba(0,229,160,0.15)");
          g.addColorStop(1, "rgba(0,229,160,0)");
          return g;
        },
      });
    }
    if (indicators.ma20) ds.push({ type: "line", label: "MA20", data: sma(closes, 20), borderColor: "#00e5a0", borderWidth: 1, borderDash: [4, 3], pointRadius: 0, tension: 0.3 });
    if (indicators.ma50) ds.push({ type: "line", label: "MA50", data: sma(closes, 50), borderColor: "#3d9bff", borderWidth: 1, borderDash: [4, 3], pointRadius: 0, tension: 0.3 });
    if (indicators.bb) {
      const bb = bollinger(closes);
      ds.push({ type: "line", label: "BB+", data: bb.upper, borderColor: "rgba(255,184,0,0.5)", borderWidth: 1, pointRadius: 0, tension: 0.3 });
      ds.push({ type: "line", label: "BB-", data: bb.lower, borderColor: "rgba(255,184,0,0.5)", borderWidth: 1, pointRadius: 0, tension: 0.3 });
    }

    chartsRef.current.main = new Chart(mainChartRef.current!, {
      data: { labels, datasets: ds },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { intersect: false, mode: "index" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#0f1218", borderColor: "#1e2738", borderWidth: 1,
            titleColor: "#7a8ba4", bodyColor: "#dde4f0",
            titleFont: { family: "Space Mono", size: 9 },
            bodyFont: { family: "Space Mono", size: 11 },
          },
        },
        scales: {
          x: { grid: { color: "#1e2738" }, ticks: { color: "#4d5c74", font: { family: "Space Mono", size: 8 }, maxTicksLimit: 8 } },
          y: { grid: { color: "#1e2738" }, ticks: { color: "#4d5c74", font: { family: "Space Mono", size: 8 }, callback: v => "₹" + Math.round(v as number) } },
        },
      },
    });

    if (indicators.rsi) {
      const rsiVals = rsi(closes);
      chartsRef.current.rsi = new Chart(rsiChartRef.current!, {
        type: "line",
        data: {
          labels,
          datasets: [
            { data: rsiVals, borderColor: "#a78bfa", borderWidth: 1.5, pointRadius: 0, tension: 0.3 },
            { data: Array(closes.length).fill(70), borderColor: "rgba(255,77,109,0.3)", borderWidth: 1, borderDash: [3, 3], pointRadius: 0 },
            { data: Array(closes.length).fill(30), borderColor: "rgba(0,229,160,0.3)", borderWidth: 1, borderDash: [3, 3], pointRadius: 0 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { enabled: false } },
          scales: { x: { display: false }, y: { grid: { color: "#1e2738" }, ticks: { color: "#4d5c74", font: { family: "Space Mono", size: 7 } }, min: 0, max: 100 } },
        },
      });
    }

    chartsRef.current.vol = new Chart(volChartRef.current!, {
      type: "bar",
      data: {
        labels,
        datasets: [{
          data: vols,
          backgroundColor: closes.map((c: number, i: number) => c >= opens[i] ? "rgba(0,229,160,0.35)" : "rgba(255,77,109,0.35)"),
          borderWidth: 0,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: {
          x: { display: false },
          y: {
            grid: { color: "#1e2738" },
            ticks: {
              color: "#4d5c74", font: { family: "Space Mono", size: 7 },
              callback: v => {
                const n = v as number;
                return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(0) + "K" : n;
              },
            },
          },
        },
      },
    });
  }

  function rebuildBacktestChart() {
    chartsRef.current.bt?.destroy();
    if (!backtest || !btChartRef.current) return;
    const eq = backtest.equity_curve || [100];
    const finalEq = eq[eq.length - 1];
    chartsRef.current.bt = new Chart(btChartRef.current, {
      type: "line",
      data: {
        labels: eq.map((_: number, i: number) => "T" + i),
        datasets: [{
          data: eq,
          borderColor: finalEq >= 100 ? "#00e5a0" : "#ff4d6d",
          borderWidth: 2, pointRadius: 0, tension: 0.3, fill: true,
          backgroundColor: (ctxObj: any) => {
            const g = ctxObj.chart.ctx.createLinearGradient(0, 0, 0, 110);
            const col = finalEq >= 100 ? "rgba(0,229,160," : "rgba(255,77,109,";
            g.addColorStop(0, col + "0.15)");
            g.addColorStop(1, col + "0)");
            return g;
          },
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: {
          x: { display: false },
          y: { grid: { color: "#1e2738" }, ticks: { color: "#4d5c74", font: { family: "Space Mono", size: 8 }, callback: v => v + "%" } },
        },
      },
    });
  }

  return (
    <div className="shell">
      <nav className="topbar">
        <a href="/" className="logo">
          <div className="logo-box">SS</div>
          <span className="logo-name">Stock<em>Sense</em></span>
          <span className="logo-v">AI</span>
        </a>
        <div className="topbar-right">
          <span className={`ai-badge ${providerLabel.includes("OFFLINE") ? "err" : providerLabel !== "CHECKING..." ? "ok" : ""}`}>
            {providerLabel}
          </span>
        </div>
      </nav>

      <div className="main">
        <aside className="left-panel">
          <div className="panel-section">
            <div className="panel-label">// Stock lookup</div>
            <div className="stock-row">
              <input
                className="stock-input"
                placeholder="e.g. RELIANCE, TCS..."
                maxLength={20}
                value={symbol}
                onChange={e => setSymbol(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") runAnalysis(); }}
              />
              <div className="exch-group">
                {(["NSE", "BSE"] as const).map(ex => (
                  <button key={ex} className={`exch-btn ${exchange === ex ? "on" : ""}`} onClick={() => setExchange(ex)}>{ex}</button>
                ))}
              </div>
            </div>
            <div className="panel-label" style={{ marginTop: 14 }}>POPULAR</div>
            <div className="picks">
              {POPULAR.map(s => (
                <button key={s} className="pick-btn" onClick={() => setSymbol(s)}>{s}</button>
              ))}
            </div>
          </div>

          <div className="panel-section">
            <div className="panel-label">// Time period</div>
            <div className="time-grid">
              {TIMES.map(t => (
                <button key={t} className={`time-btn ${timePeriod === t ? "on" : ""}`} onClick={() => setTimePeriod(t)}>{t}</button>
              ))}
            </div>
            <button className="go-btn" disabled={running} onClick={runAnalysis} style={{ marginTop: 14 }}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M7 1.5L12.5 7 7 12.5M1.5 7h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {running ? "Running..." : "Run AI analysis"}
            </button>
          </div>

          <div className="panel-section">
            <div className="panel-label">// Agent pipeline</div>
            <div className="agent-list">
              {AGENTS.map(a => (
                <div key={a.id} className={`agent-row ${agentStates[a.id].state}`}>
                  <div className="a-dot" />
                  <div className="a-name">{a.name}</div>
                  <div className="a-status">{agentStates[a.id].msg}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel-section chat-section">
            <div className="panel-label">// Chat with your chart</div>
            <div className="chat-area">
              <div className="chat-msgs" ref={chatScrollRef}>
                {chatMessages.length === 0 && (
                  <div className="chat-empty">
                    <span>💬</span>
                    <p>Run an analysis first, then ask about the chart.</p>
                  </div>
                )}
                {chatMessages.map((m, i) => (
                  <div key={i} className={`chat-msg ${m.role === "user" ? "user" : "ai"}`} dangerouslySetInnerHTML={{ __html: m.content }} />
                ))}
              </div>
              <div className="chat-input-row">
                <textarea
                  className="chat-input"
                  placeholder="Ask anything..."
                  rows={1}
                  disabled={!analysisId || chatSending}
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); } }}
                />
                <button className="chat-send" disabled={!analysisId || chatSending} onClick={sendChat}>↑</button>
              </div>
            </div>
          </div>
        </aside>

        <div className="right-panel">
          {!stock && (
            <div className="empty-state">
              <div className="big">📊</div>
              <h2>StockSense AI</h2>
              <p>Real-time multi-agent stock analysis. Enter any NSE/BSE symbol, pick a time period, and 5 specialised agents fetch live data, identify patterns, run backtests, and synthesize strategies.</p>
              <div className="stack-tags">
                <span>Live Yahoo Finance</span>
                <span>Real backtests</span>
                <span>{providerLabel.replace(" · ", " ")}</span>
              </div>
            </div>
          )}

          {err && <div className="error-banner">⚠ {err}</div>}

          {stock && (
            <>
              <div className="stock-header">
                <div className="sh-block">
                  <div className="sh-sym">{stock.symbol}</div>
                  <div className="sh-name">{stock.name} · {stock.exchange} · {stock.sector || "—"}</div>
                </div>
                <div className="sh-price">₹{stock.last_close.toLocaleString("en-IN")}</div>
                <div className={`sh-change ${stock.pct_change >= 0 ? "up" : "dn"}`}>
                  {stock.pct_change >= 0 ? "+" : ""}{stock.pct_change}%
                </div>
                <div className="sh-stats">
                  <div><div className="sh-stat-l">PERIOD HIGH</div><div className="sh-stat-v">₹{stock.period_high}</div></div>
                  <div><div className="sh-stat-l">PERIOD LOW</div><div className="sh-stat-v">₹{stock.period_low}</div></div>
                  <div><div className="sh-stat-l">AVG VOL</div><div className="sh-stat-v">{(stock.avg_volume / 1e6).toFixed(2)}M</div></div>
                </div>
              </div>

              <div className="chart-tabs">
                {(["line", "candle"] as const).map(t => (
                  <button key={t} className={`ctab ${chartType === t ? "on" : ""}`} onClick={() => setChartType(t)}>
                    {t === "line" ? "Line" : "Candles"}
                  </button>
                ))}
              </div>

              <div className="chart-zone">
                <div className="chart-toolbar">
                  <span className="ct-label">INDICATORS</span>
                  {(["ma20", "ma50", "bb", "rsi"] as const).map(k => (
                    <span
                      key={k}
                      className={`ind-chip ${k === "ma20" ? "g" : k === "ma50" ? "b" : k === "bb" ? "a" : "r"} ${!indicators[k] ? "off" : ""}`}
                      onClick={() => setIndicators(s => ({ ...s, [k]: !s[k] }))}
                    >
                      {k.toUpperCase()}
                    </span>
                  ))}
                </div>
                <div className="chart-canvas-wrap">
                  <canvas ref={mainChartRef} id="mainChart" />
                  {indicators.rsi && <canvas ref={rsiChartRef} id="rsiChart" />}
                  <canvas ref={volChartRef} id="volChart" />
                </div>
                <div className="pattern-annotations">
                  {patterns.map((p, i) => (
                    <div key={i} className={`pa-tag ${p.type === "bullish" ? "bull" : p.type === "bearish" ? "bear" : "neut"}`}>
                      {p.name}
                    </div>
                  ))}
                </div>
              </div>

              {narrative && (
                <div className="ai-summary">
                  <div className="ai-sum-label"><div className="ai-pulse" />Orchestrator Analysis</div>
                  <div dangerouslySetInnerHTML={{ __html: narrative + (running ? '<span class="tw-cursor"></span>' : "") }} />
                </div>
              )}

              <div className="analysis-grid">
                <div className="ag-col">
                  <div className="section-title">// Patterns detected</div>
                  {patterns.map((p, i) => {
                    const cls = p.type === "bullish" ? "bull" : p.type === "bearish" ? "bear" : "neut";
                    const conf = p.confidence;
                    const confCls = conf >= 72 ? "hi" : conf >= 58 ? "md" : "lo";
                    return (
                      <div key={i} className="pcard" style={{ animationDelay: `${i * 0.08}s` }}>
                        <div className="pc-head">
                          <div className="pc-name">{p.name}</div>
                          <div className="pc-conf">
                            <div className="conf-track"><div className={`conf-fill ${confCls}`} style={{ width: `${conf}%` }} /></div>
                            <div className="conf-num">{conf}%</div>
                          </div>
                        </div>
                        <div className="pc-desc">{p.description}</div>
                        {p.implication && <div className="pc-impl">→ {p.implication}</div>}
                        <div className={`pc-signal ${cls}`}>
                          {p.type === "bullish" ? "▲ BULLISH" : p.type === "bearish" ? "▼ BEARISH" : "◆ NEUTRAL"}
                          {p.key_level ? ` · key level ₹${p.key_level}` : ""}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="ag-col">
                  <div className="section-title">// Key levels</div>
                  <KeyLevels stock={stock} />
                  <div className="section-title" style={{ marginTop: 16 }}>// Strategies</div>
                  {strategies.map((s, i) => (
                    <div key={i} className="scard" style={{ animationDelay: `${i * 0.1}s` }}>
                      <div className="sc-type">{s.type}</div>
                      <div className="sc-name">{s.name}</div>
                      <div className="sc-levels">
                        <div className="sc-row"><span className="sc-k">ENTRY</span><span className="sc-v entry">{s.entry}</span></div>
                        <div className="sc-row"><span className="sc-k">STOP</span><span className="sc-v stop">{s.stop}</span></div>
                        <div className="sc-row"><span className="sc-k">TARGET</span><span className="sc-v tgt">{s.target}</span></div>
                        <div className="sc-row"><span className="sc-k">R:R</span><span className="sc-v rr">{s.risk_reward}</span></div>
                        {s.timeframe && <div className="sc-row"><span className="sc-k">HOLD</span><span className="sc-v">{s.timeframe}</span></div>}
                      </div>
                      {s.position_sizing && <div className="sc-note"><strong>Sizing:</strong> {s.position_sizing}</div>}
                      {s.rationale && <div className="sc-note">{s.rationale}</div>}
                    </div>
                  ))}
                </div>
              </div>

              {backtest && (
                <div className="backtest-zone">
                  <div className="section-title">// Backtest — Real signals over historical bars</div>
                  <div className="bt-stats">
                    <BTBox label="WIN RATE" val={`${backtest.win_rate}%`} cls={backtest.win_rate >= 60 ? "g" : backtest.win_rate >= 45 ? "b" : "r"} sub={`${backtest.total_trades} trades`} />
                    <BTBox label="AVG RETURN" val={`${backtest.avg_return >= 0 ? "+" : ""}${backtest.avg_return}%`} cls={backtest.avg_return >= 0 ? "g" : "r"} sub="per trade" />
                    <BTBox label="MAX DD" val={`${backtest.max_dd}%`} cls="r" sub="drawdown" />
                    <BTBox label="SHARPE" val={String(backtest.sharpe)} cls={backtest.sharpe >= 1 ? "g" : "a"} sub="risk-adj." />
                    <BTBox label="PROFIT FACTOR" val={String(backtest.profit_factor)} cls="b" sub="gross P/L" />
                  </div>
                  <canvas ref={btChartRef} id="btChart" />
                  {backtest.sample_trades?.length > 0 && (
                    <table className="trades-table">
                      <thead><tr><th>Date</th><th>Pattern</th><th>Entry</th><th>Exit</th><th>Return</th><th>Reason</th></tr></thead>
                      <tbody>
                        {backtest.sample_trades.map((t: any, i: number) => (
                          <tr key={i}>
                            <td>{t.date}</td><td>{t.pattern}</td>
                            <td>₹{t.entry}</td><td>₹{t.exit}</td>
                            <td className={t.ret >= 0 ? "td-win" : "td-loss"}>{t.ret >= 0 ? "+" : ""}{t.ret}%</td>
                            <td className={t.ret >= 0 ? "td-win" : "td-loss"}>{(t.exit_reason || "").toUpperCase()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {backtest.note && <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 12, fontStyle: "italic" }}>{backtest.note}</div>}
                </div>
              )}

              <div className="disclaimer">
                ⚠ Educational use only. Not investment advice. Past performance does not guarantee future results.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function KeyLevels({ stock }: { stock: any }) {
  const closes = stock.bars.map((b: any) => b.c);
  const highs = stock.bars.map((b: any) => b.h);
  const lows = stock.bars.map((b: any) => b.l);
  const last = stock.last_close;
  const support = Math.min(...lows.slice(-Math.floor(lows.length * 0.4)));
  const resistance = Math.max(...highs.slice(-Math.floor(highs.length * 0.4)));
  const trs: number[] = [];
  for (let i = 1; i < stock.bars.length; i++) {
    const h = stock.bars[i].h, l = stock.bars[i].l, pc = stock.bars[i - 1].c;
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  const atrVal = trs.slice(-14).reduce((a, b) => a + b, 0) / Math.min(trs.length, 14);

  return (
    <div className="levels-grid">
      <div className="level-box"><div className="lbl">SUPPORT</div><div className="lval supp">₹{support.toFixed(2)}</div></div>
      <div className="level-box"><div className="lbl">RESISTANCE</div><div className="lval res">₹{resistance.toFixed(2)}</div></div>
      <div className="level-box"><div className="lbl">CURRENT</div><div className="lval last">₹{last.toFixed(2)}</div></div>
      <div className="level-box"><div className="lbl">ATR(14)</div><div className="lval atr">₹{atrVal.toFixed(2)}</div></div>
    </div>
  );
}

function BTBox({ label, val, cls, sub }: { label: string; val: string; cls: string; sub: string }) {
  return (
    <div className="bt-box">
      <div className="bt-lbl">{label}</div>
      <div className={`bt-val ${cls}`}>{val}</div>
      <div className="bt-sub">{sub}</div>
    </div>
  );
}

// ─── client-side indicators for chart rendering ───
function sma(data: number[], n: number) {
  return data.map((_, i) => i < n - 1 ? null : data.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n);
}
function rsi(data: number[], n = 14) {
  const out: (number | null)[] = Array(n).fill(null);
  if (data.length <= n) return out;
  let gains = 0, losses = 0;
  for (let i = 1; i <= n; i++) { const d = data[i] - data[i - 1]; gains += Math.max(d, 0); losses += Math.max(-d, 0); }
  let ag = gains / n, al = losses / n;
  out.push(100 - 100 / (1 + ag / (al || 1e-10)));
  for (let i = n + 1; i < data.length; i++) {
    const d = data[i] - data[i - 1];
    ag = (ag * (n - 1) + Math.max(d, 0)) / n;
    al = (al * (n - 1) + Math.max(-d, 0)) / n;
    out.push(100 - 100 / (1 + ag / (al || 1e-10)));
  }
  return out;
}
function bollinger(data: number[], n = 20, k = 2) {
  const m = sma(data, n);
  const upper: (number | null)[] = [], lower: (number | null)[] = [];
  data.forEach((_, i) => {
    if (i < n - 1) { upper.push(null); lower.push(null); return; }
    const slice = data.slice(i - n + 1, i + 1);
    const mid = m[i] as number;
    const sd = Math.sqrt(slice.reduce((a, b) => a + (b - mid) ** 2, 0) / n);
    upper.push(mid + k * sd); lower.push(mid - k * sd);
  });
  return { upper, lower };
}
function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
