import { complete, extractJson, activeProvider } from "../llm";
import * as ind from "../utils/indicators";
import type { StockData } from "./data-agent";
import type { Pattern } from "./pattern-agent";
import type { BacktestResult } from "./backtest-agent";

export type Strategy = {
  type: string;
  name: string;
  entry: string;
  stop: string;
  target: string;
  risk_reward: string;
  position_sizing: string;
  rationale: string;
  timeframe: string;
};

const SYSTEM_PROMPT = `You are a senior trading strategist for Indian equity markets (NSE/BSE).
Generate 2-3 actionable trading strategies grounded in the SPECIFIC price levels provided.
Use real prices in entry/stop/target — not vague language.

Respond with ONLY a JSON array. No markdown. Schema:
[
  {
    "type": "MOMENTUM LONG" | "BREAKOUT TRADE" | "SHORT TRADE" | "SWING TRADE" | "OPTIONS PLAY" | "RANGE TRADE",
    "name": "Strategy name",
    "entry": "₹<specific price> (with condition)",
    "stop": "₹<specific price>",
    "target": "₹<specific price>",
    "risk_reward": "1:<ratio>",
    "position_sizing": "1 line guideline",
    "rationale": "Why this fits the patterns",
    "timeframe": "Days|Weeks|Months"
  }
]`;

function strategiesRuleBased(
  stock: StockData,
  patterns: Pattern[],
  backtest: BacktestResult
): Strategy[] {
  const closes = stock.bars.map(b => b.c);
  const highs = stock.bars.map(b => b.h);
  const lows = stock.bars.map(b => b.l);
  const last = stock.last_close;
  const sr = ind.supportResistance(highs, lows);
  const atrArr = ind.atr(highs, lows, closes);
  const atrVal = atrArr.at(-1) || last * 0.02;

  const bullCount = patterns.filter(p => p.type === "bullish").length;
  const bearCount = patterns.filter(p => p.type === "bearish").length;
  const bias = bullCount > bearCount ? "bullish" : bearCount > bullCount ? "bearish" : "neutral";

  const out: Strategy[] = [];

  if (bias === "bullish") {
    out.push({
      type: "BREAKOUT TRADE",
      name: "Resistance Breakout Long",
      entry: `₹${round(sr.resistance * 1.005)} on close above resistance`,
      stop: `₹${round(sr.resistance - 2 * atrVal)}`,
      target: `₹${round(sr.resistance + 4 * atrVal)}`,
      risk_reward: "1:2",
      position_sizing: `Risk 2% of capital · ~${Math.floor(20000 / (2 * atrVal))} shares per ₹10L`,
      rationale: "Bullish setup with multiple confirmations; breakout above resistance opens path to ATR-based target.",
      timeframe: "Days to weeks",
    });
    out.push({
      type: "SWING TRADE",
      name: "Pullback Long to Support",
      entry: `₹${round(sr.support * 1.01)} on bounce from support`,
      stop: `₹${round(sr.support - atrVal)}`,
      target: `₹${round(sr.resistance)}`,
      risk_reward: `1:${round((sr.resistance - sr.support * 1.01) / atrVal, 1)}`,
      position_sizing: "Risk 1.5% of capital",
      rationale: "Trend-following pullback entry with tight stop below recent swing low.",
      timeframe: "Days",
    });
  } else if (bias === "bearish") {
    out.push({
      type: "SHORT TRADE",
      name: "Support Breakdown Short",
      entry: `₹${round(sr.support * 0.995)} on close below support`,
      stop: `₹${round(sr.support + 2 * atrVal)}`,
      target: `₹${round(sr.support - 4 * atrVal)}`,
      risk_reward: "1:2",
      position_sizing: "Risk 2% of capital. Short via futures or buy puts.",
      rationale: "Bearish setup; breakdown below support typically extends 1.5-2x ATR.",
      timeframe: "Days to weeks",
    });
    out.push({
      type: "OPTIONS PLAY",
      name: "Protective Put / Bear Put Spread",
      entry: `Buy ATM put near ₹${round(last)} strike`,
      stop: "Premium paid (defined risk)",
      target: `OTM strike near ₹${round(last - 3 * atrVal)}`,
      risk_reward: "1:1.8",
      position_sizing: "Risk 1% of portfolio in premium",
      rationale: "Hedge longs or speculate on downside with capped loss.",
      timeframe: "Weeks (20-30 DTE)",
    });
  } else {
    out.push({
      type: "RANGE TRADE",
      name: "Buy Support / Sell Resistance",
      entry: `Buy near ₹${round(sr.support)}, sell near ₹${round(sr.resistance)}`,
      stop: `₹${round(sr.support - atrVal)} on long; ₹${round(sr.resistance + atrVal)} on short`,
      target: `Opposite end of range`,
      risk_reward: "1:2",
      position_sizing: "Risk 1% per leg",
      rationale: "Range-bound action — fade extremes until breakout confirms direction.",
      timeframe: "Days",
    });
    out.push({
      type: "OPTIONS PLAY",
      name: "Iron Condor",
      entry: `Sell OTM put at ₹${round(sr.support * 0.97)} and OTM call at ₹${round(sr.resistance * 1.03)}`,
      stop: "Wing breach + 50% premium loss",
      target: "Full premium retention if expiry within range",
      risk_reward: "1:1",
      position_sizing: "Risk 2% of capital in max loss",
      rationale: "Profit from sideways action and time decay.",
      timeframe: "30-45 DTE",
    });
  }

  return out;
}

export async function synthesizeStrategies(
  stock: StockData,
  patterns: Pattern[],
  backtest: BacktestResult
): Promise<Strategy[]> {
  if (activeProvider() === "rules") {
    return strategiesRuleBased(stock, patterns, backtest);
  }

  const closes = stock.bars.map(b => b.c);
  const highs = stock.bars.map(b => b.h);
  const lows = stock.bars.map(b => b.l);
  const last = stock.last_close;
  const sr = ind.supportResistance(highs, lows);
  const atrArr = ind.atr(highs, lows, closes);
  const atrVal = atrArr.at(-1) || last * 0.02;

  const patSummary = patterns
    .map(p => `- ${p.name} (${p.type}, ${p.confidence}% conf): ${p.description}`)
    .join("\n");

  const userMsg = `STOCK: ${stock.symbol} @ ₹${last}
PERIOD: ${stock.time_period}

KEY LEVELS:
- Support: ₹${sr.support.toFixed(2)}
- Resistance: ₹${sr.resistance.toFixed(2)}
- ATR(14): ₹${atrVal.toFixed(2)}
- Period high: ₹${stock.period_high}
- Period low: ₹${stock.period_low}

DETECTED PATTERNS:
${patSummary}

BACKTEST: ${backtest.win_rate}% win rate over ${backtest.total_trades} signals.

Generate concrete strategies with real price levels.`;

  try {
    const raw = await complete(SYSTEM_PROMPT, userMsg);
    return extractJson<Strategy[]>(raw);
  } catch (e) {
    console.error("[strategy-agent] LLM failed, falling back to rules:", e);
    return strategiesRuleBased(stock, patterns, backtest);
  }
}

function round(n: number, d = 2): number {
  return Math.round(n * 10 ** d) / 10 ** d;
}
