import { complete, activeProvider } from "../llm";
import type { StockData } from "./data-agent";
import type { Pattern } from "./pattern-agent";
import type { BacktestResult } from "./backtest-agent";
import type { Strategy } from "./strategy-agent";

const NARRATIVE_SYSTEM = `You are the lead analyst of a multi-agent stock analysis system for Indian equities.
Synthesise the agent outputs into a concise, professional analysis (4-6 sentences).
Use HTML <strong> tags for key terms (price levels, pattern names, percentages).
Be specific and confident, but never overpromise. Mention the key risk.
Return ONLY the HTML paragraph — no fences, no preamble.`;

function narrativeRuleBased(
  stock: StockData,
  patterns: Pattern[],
  backtest: BacktestResult,
  strategies: Strategy[]
): string {
  const bullCount = patterns.filter(p => p.type === "bullish").length;
  const bearCount = patterns.filter(p => p.type === "bearish").length;
  const bias = bullCount > bearCount ? "bullish" : bearCount > bullCount ? "bearish" : "consolidating";
  const top = patterns.sort((a, b) => b.confidence - a.confidence)[0];
  const wr = backtest.win_rate;
  const wrTone = wr >= 60 ? "strong" : wr >= 50 ? "modest" : "weak";

  return `<strong>${stock.symbol}</strong> (${stock.name}) closed at <strong>₹${stock.last_close}</strong>, ${stock.pct_change >= 0 ? "up" : "down"} <strong>${Math.abs(stock.pct_change)}%</strong> over the ${stock.time_period} period. ` +
    `Pattern analysis identified <strong>${top?.name || "no dominant pattern"}</strong> as the strongest signal at ${top?.confidence || 0}% confidence, with overall bias <strong>${bias}</strong>. ` +
    `Historical backtests over ${backtest.total_trades} signals show a ${wrTone} <strong>${wr}% win rate</strong> with average return of <strong>${backtest.avg_return >= 0 ? "+" : ""}${backtest.avg_return}%</strong> per trade and Sharpe of <strong>${backtest.sharpe}</strong>. ` +
    `${strategies[0] ? `Primary setup: <strong>${strategies[0].name}</strong>, with stop at ${strategies[0].stop} and target at ${strategies[0].target}. ` : ""}` +
    `Key risk: ${bias === "bullish" ? "rejection at resistance" : bias === "bearish" ? "rebound off support" : "false breakout from the range"} could invalidate the setup — manage risk with tight stops.`;
}

export async function writeNarrative(
  stock: StockData,
  patterns: Pattern[],
  backtest: BacktestResult,
  strategies: Strategy[]
): Promise<string> {
  if (activeProvider() === "rules") {
    return narrativeRuleBased(stock, patterns, backtest, strategies);
  }

  const patSummary = patterns
    .map(p => `${p.name} (${p.confidence}% conf, ${p.type})`)
    .join("; ");
  const stratSummary = strategies.map(s => s.name).join("; ");

  const userMsg = `STOCK: ${stock.symbol} (${stock.name}) on ${stock.exchange}
PRICE: ₹${stock.last_close} (${stock.pct_change}% over ${stock.time_period})
SECTOR: ${stock.sector}

PATTERNS: ${patSummary}

BACKTEST: ${backtest.win_rate}% win rate, ${backtest.avg_return}% avg return,
Sharpe ${backtest.sharpe}, max drawdown ${backtest.max_dd}% across ${backtest.total_trades} historical signals.

STRATEGIES: ${stratSummary}`;

  try {
    return await complete(NARRATIVE_SYSTEM, userMsg);
  } catch {
    return narrativeRuleBased(stock, patterns, backtest, strategies);
  }
}

const CHAT_SYSTEM = `You are an expert stock analyst assistant for Indian equity markets, embedded in a chart analysis tool.
Answer the user's question concisely (2-4 sentences max).
Use HTML <strong> for key terms. Be specific to the stock and patterns identified.
If outside the analysis context, gently steer back.`;

function chatRuleBased(ctx: string, msg: string): string {
  const lower = msg.toLowerCase();
  if (lower.includes("entry") || lower.includes("buy")) {
    return "Refer to the <strong>Strategies</strong> panel — entry, stop, and target prices are listed there. Wait for the entry condition (usually a close above resistance or bounce from support) before acting.";
  }
  if (lower.includes("risk") || lower.includes("stop")) {
    return "Position sizing should risk no more than <strong>1-2%</strong> of capital per trade. The stop levels in the strategy cards are calibrated to <strong>2x ATR</strong> from entry, which is a balanced risk/reward setup.";
  }
  if (lower.includes("target") || lower.includes("upside")) {
    return "Targets in the strategy cards use a <strong>1:2 risk-reward</strong> ratio. Conservative traders can take half off at 1:1 and trail the rest. Aggressive targets extend to the next major resistance level.";
  }
  if (lower.includes("pattern") || lower.includes("signal")) {
    return "The <strong>Patterns</strong> panel shows what the analysis engine identified. Confidence above 70% is reliable; below 55% should be treated cautiously and combined with other signals.";
  }
  if (lower.includes("backtest") || lower.includes("win")) {
    return "The backtest is real — it walks through historical bars, applies entry rules, and measures outcomes with ATR-based stops and targets. Win rates above 55% with Sharpe above 1.0 are statistically meaningful.";
  }
  return "I'm running in <strong>rule-based mode</strong> without an LLM, so I can only answer common questions. To enable conversational chat, add a free Groq or Gemini API key to .env.local — instructions in the README.";
}

export async function chatFollowup(
  analysisCtx: string,
  history: { role: string; content: string }[],
  userMsg: string
): Promise<string> {
  if (activeProvider() === "rules") {
    return chatRuleBased(analysisCtx, userMsg);
  }
  const sys = `${CHAT_SYSTEM}\n\nANALYSIS CONTEXT:\n${analysisCtx}`;
  const fullPrompt = history.map(h => `${h.role.toUpperCase()}: ${h.content}`).join("\n") + `\nUSER: ${userMsg}`;
  try {
    return await complete(sys, fullPrompt);
  } catch {
    return chatRuleBased(analysisCtx, userMsg);
  }
}
