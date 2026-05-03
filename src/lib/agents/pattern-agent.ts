import { complete, extractJson, activeProvider } from "../llm";
import * as ind from "../utils/indicators";
import type { StockData } from "./data-agent";

export type Pattern = {
  name: string;
  type: "bullish" | "bearish" | "neutral";
  confidence: number;
  signal: "bull" | "bear" | "neut";
  description: string;
  implication: string;
  key_level: number;
};

function buildContext(stock: StockData): string {
  const closes = stock.bars.map(b => b.c);
  const highs = stock.bars.map(b => b.h);
  const lows = stock.bars.map(b => b.l);
  const vols = stock.bars.map(b => b.v);

  const rsiArr = ind.rsi(closes).filter(v => v != null) as number[];
  const lastRsi = rsiArr[rsiArr.length - 1] ?? 50;
  const macdData = ind.macd(closes);
  const sma20 = (ind.sma(closes, 20).filter(v => v != null) as number[]).pop() ?? closes.at(-1)!;
  const sma50Arr = ind.sma(closes, 50).filter(v => v != null) as number[];
  const sma50 = sma50Arr.length ? sma50Arr.at(-1) : null;
  const bb = ind.bollinger(closes);
  const trend = ind.trendStrength(closes);
  const sr = ind.supportResistance(highs, lows);

  const sampleSize = Math.min(40, stock.bars.length);
  const step = Math.max(1, Math.floor(stock.bars.length / sampleSize));
  const sampled = stock.bars.filter((_, i) => i % step === 0).slice(-sampleSize);
  const barsStr = sampled
    .map(b => `  ${b.t}: O=${b.o} H=${b.h} L=${b.l} C=${b.c} V=${b.v}`)
    .join("\n");

  const avgVol = vols.reduce((a, b) => a + b, 0) / vols.length;
  const recVol = vols.slice(-5).reduce((a, b) => a + b, 0) / 5;
  const volSig = recVol > avgVol * 1.2 ? "increasing" : recVol < avgVol * 0.8 ? "decreasing" : "stable";

  return `STOCK: ${stock.symbol} (${stock.name}) on ${stock.exchange}
PERIOD: ${stock.time_period} | BARS: ${stock.bars_count}
PRICE: ₹${stock.last_close} | CHANGE: ${stock.pct_change}%
RANGE: ₹${stock.period_low} - ₹${stock.period_high}

INDICATORS:
- RSI(14): ${lastRsi.toFixed(1)}
- MACD: line=${macdData.line.at(-1)!.toFixed(2)}, signal=${macdData.signal.at(-1)!.toFixed(2)}, hist=${macdData.hist.at(-1)!.toFixed(2)}
- SMA(20): ₹${sma20.toFixed(2)} | SMA(50): ${sma50 ? `₹${sma50.toFixed(2)}` : "N/A"}
- Bollinger: upper=₹${(bb.upper.at(-1) as number).toFixed(2)}, lower=₹${(bb.lower.at(-1) as number).toFixed(2)}
- Trend: ${trend} | Volume: ${volSig}
- Support: ₹${sr.support.toFixed(2)} | Resistance: ₹${sr.resistance.toFixed(2)}

PRICE HISTORY (sampled):
${barsStr}`;
}

const SYSTEM_PROMPT = `You are an expert technical analyst specialising in Indian equity markets (NSE/BSE).
Identify 2-4 chart patterns visible in the supplied OHLCV data and indicators. Be honest — if a pattern is weak, lower the confidence. Do not invent patterns that aren't supported by the data.

Respond with ONLY a JSON array. No prose, no markdown fences. Schema:
[
  {
    "name": "Pattern Name (e.g. Bullish Flag, Head and Shoulders)",
    "type": "bullish" | "bearish" | "neutral",
    "confidence": <integer 40-92>,
    "signal": "bull" | "bear" | "neut",
    "description": "One sentence describing what is visible.",
    "implication": "One sentence on what this typically means for price action.",
    "key_level": <float, the price that confirms or invalidates the pattern>
  }
]`;

/** Rule-based pattern detection — works without any LLM. */
function detectPatternsRuleBased(stock: StockData): Pattern[] {
  const closes = stock.bars.map(b => b.c);
  const highs = stock.bars.map(b => b.h);
  const lows = stock.bars.map(b => b.l);
  const last = closes.at(-1)!;

  const rsiArr = ind.rsi(closes).filter(v => v != null) as number[];
  const lastRsi = rsiArr.at(-1) ?? 50;
  const macdData = ind.macd(closes);
  const lastHist = macdData.hist.at(-1)!;
  const prevHist = macdData.hist.at(-2)!;
  const sma20 = (ind.sma(closes, 20).filter(v => v != null) as number[]).at(-1) ?? last;
  const sma50Arr = ind.sma(closes, 50).filter(v => v != null) as number[];
  const sma50 = sma50Arr.length ? sma50Arr.at(-1)! : null;
  const trend = ind.trendStrength(closes);
  const sr = ind.supportResistance(highs, lows);
  const bb = ind.bollinger(closes);
  const lastBbU = bb.upper.at(-1) as number;
  const lastBbL = bb.lower.at(-1) as number;

  const patterns: Pattern[] = [];

  // 1. RSI extremes
  if (lastRsi > 70) {
    patterns.push({
      name: "RSI Overbought",
      type: "bearish",
      confidence: 65,
      signal: "bear",
      description: `RSI(14) at ${lastRsi.toFixed(1)} signals overbought territory after the recent move up.`,
      implication: "Short-term pullback or consolidation likely before further upside.",
      key_level: round(last * 0.98),
    });
  } else if (lastRsi < 30) {
    patterns.push({
      name: "RSI Oversold",
      type: "bullish",
      confidence: 68,
      signal: "bull",
      description: `RSI(14) at ${lastRsi.toFixed(1)} signals oversold conditions after recent selling.`,
      implication: "Mean-reversion bounce probable; watch for confirmation candle.",
      key_level: round(last * 1.02),
    });
  }

  // 2. Trend continuation
  if (trend === "strong_up" || trend === "up") {
    patterns.push({
      name: "Uptrend in Force",
      type: "bullish",
      confidence: trend === "strong_up" ? 78 : 64,
      signal: "bull",
      description: `Price is trending higher with higher highs and higher lows over the period.`,
      implication: "Pullback entries to the SMA20 or support are favoured over chasing.",
      key_level: round(sma20),
    });
  } else if (trend === "strong_down" || trend === "down") {
    patterns.push({
      name: "Downtrend in Force",
      type: "bearish",
      confidence: trend === "strong_down" ? 76 : 62,
      signal: "bear",
      description: `Price is in a sustained downtrend with lower highs and lower lows.`,
      implication: "Rallies into resistance or SMA20 are short opportunities.",
      key_level: round(sma20),
    });
  }

  // 3. MACD crossover
  if (prevHist != null && lastHist != null) {
    if (prevHist < 0 && lastHist > 0) {
      patterns.push({
        name: "MACD Bullish Crossover",
        type: "bullish",
        confidence: 70,
        signal: "bull",
        description: "MACD histogram has flipped positive — momentum shifting upward.",
        implication: "Often precedes a multi-bar trending move; stops below recent swing low.",
        key_level: round(sr.support),
      });
    } else if (prevHist > 0 && lastHist < 0) {
      patterns.push({
        name: "MACD Bearish Crossover",
        type: "bearish",
        confidence: 70,
        signal: "bear",
        description: "MACD histogram has flipped negative — momentum cooling off.",
        implication: "Trend losing steam; consider trimming longs or hedging.",
        key_level: round(sr.resistance),
      });
    }
  }

  // 4. Golden / Death cross
  if (sma50 != null) {
    if (sma20 > sma50 && Math.abs(sma20 - sma50) / sma50 < 0.02) {
      patterns.push({
        name: "Bullish MA Alignment",
        type: "bullish",
        confidence: 60,
        signal: "bull",
        description: `SMA20 (₹${sma20.toFixed(2)}) is above SMA50 (₹${sma50.toFixed(2)}) — bullish moving-average stack.`,
        implication: "Trend-following longs favoured; pullbacks to MAs are buyable.",
        key_level: round(sma50),
      });
    }
  }

  // 5. Bollinger band touch
  if (last >= lastBbU * 0.998) {
    patterns.push({
      name: "Upper Band Tag",
      type: "neutral",
      confidence: 55,
      signal: "neut",
      description: "Price touching the upper Bollinger Band — extended in the short term.",
      implication: "Either a strong trend continuation or mean reversion — let the next bar decide.",
      key_level: round(sma20),
    });
  } else if (last <= lastBbL * 1.002) {
    patterns.push({
      name: "Lower Band Tag",
      type: "neutral",
      confidence: 55,
      signal: "neut",
      description: "Price touching the lower Bollinger Band — extended on the downside.",
      implication: "Watch for reversal signals; oversold mean-reversion possible.",
      key_level: round(sma20),
    });
  }

  // 6. Resistance / support proximity
  const distRes = (sr.resistance - last) / last * 100;
  if (distRes < 1.5 && distRes > 0) {
    patterns.push({
      name: "Approaching Resistance",
      type: "neutral",
      confidence: 60,
      signal: "neut",
      description: `Price within ${distRes.toFixed(1)}% of period resistance at ₹${sr.resistance.toFixed(2)}.`,
      implication: "Breakout above with volume = bullish; rejection here = short opportunity.",
      key_level: round(sr.resistance),
    });
  }

  // Always return at least 2 patterns
  if (patterns.length < 2) {
    patterns.push({
      name: "Consolidation",
      type: "neutral",
      confidence: 55,
      signal: "neut",
      description: "Price action is range-bound with no clear directional bias.",
      implication: "Wait for a decisive breakout in either direction with volume confirmation.",
      key_level: round((sr.resistance + sr.support) / 2),
    });
  }

  return patterns.slice(0, 4);
}

export async function detectPatterns(stock: StockData): Promise<Pattern[]> {
  // If no LLM, use rule-based
  if (activeProvider() === "rules") {
    return detectPatternsRuleBased(stock);
  }

  try {
    const ctx = buildContext(stock);
    const raw = await complete(SYSTEM_PROMPT, `Analyse this data and identify chart patterns:\n\n${ctx}`);
    const patterns = extractJson<Pattern[]>(raw);
    return patterns.map(p => ({
      ...p,
      confidence: Math.max(40, Math.min(92, Math.round(p.confidence ?? 60))),
    }));
  } catch (e) {
    console.error("[pattern-agent] LLM failed, falling back to rules:", e);
    return detectPatternsRuleBased(stock);
  }
}

function round(n: number, d = 2): number {
  return Math.round(n * 10 ** d) / 10 ** d;
}
