import * as ind from "../utils/indicators";
import type { StockData } from "./data-agent";
import type { Pattern } from "./pattern-agent";

export type BacktestResult = {
  win_rate: number;
  avg_return: number;
  max_dd: number;
  sharpe: number;
  profit_factor: number;
  total_trades: number;
  equity_curve: number[];
  sample_trades: SampleTrade[];
  note?: string;
};

export type SampleTrade = {
  date: string;
  pattern: string;
  entry: number;
  exit: number;
  ret: number;
  exit_reason: string;
};

function detectSignals(closes: number[], pType: string): number[] {
  const rsi = ind.rsi(closes);
  const sma20 = ind.sma(closes, 20);
  const signals: number[] = [];

  for (let i = 20; i < closes.length - 5; i++) {
    if (pType === "bullish") {
      const rsiCross = rsi[i - 1] != null && rsi[i] != null && (rsi[i - 1] as number) < 35 && (rsi[i] as number) >= 35;
      const smaCross = sma20[i - 1] != null && sma20[i] != null && closes[i - 1] < (sma20[i - 1] as number) && closes[i] > (sma20[i] as number);
      if (rsiCross || smaCross) signals.push(i);
    } else if (pType === "bearish") {
      const rsiCross = rsi[i - 1] != null && rsi[i] != null && (rsi[i - 1] as number) > 65 && (rsi[i] as number) <= 65;
      const smaCross = sma20[i - 1] != null && sma20[i] != null && closes[i - 1] > (sma20[i - 1] as number) && closes[i] < (sma20[i] as number);
      if (rsiCross || smaCross) signals.push(i);
    } else {
      if (rsi[i] != null && ((rsi[i] as number) < 30 || (rsi[i] as number) > 70)) signals.push(i);
    }
  }
  return signals;
}

function simulateTrade(
  closes: number[],
  highs: number[],
  lows: number[],
  entryIdx: number,
  pType: string,
  holdBars = 10
) {
  const entry = closes[entryIdx];
  const atrArr = ind.atr(highs, lows, closes);
  const atrVal = atrArr[Math.min(entryIdx, atrArr.length - 1)] || entry * 0.02;

  let stop: number, target: number;
  if (pType === "bullish") {
    stop = entry - 2 * atrVal;
    target = entry + 4 * atrVal;
  } else if (pType === "bearish") {
    stop = entry + 2 * atrVal;
    target = entry - 4 * atrVal;
  } else {
    stop = entry - 1.5 * atrVal;
    target = entry + 3 * atrVal;
  }

  const endIdx = Math.min(entryIdx + holdBars, closes.length - 1);
  let exit = closes[endIdx];
  let exitReason = "time";
  let actualEnd = endIdx;

  for (let j = entryIdx + 1; j <= endIdx; j++) {
    if (pType === "bullish") {
      if (lows[j] <= stop) { exit = stop; actualEnd = j; exitReason = "stop"; break; }
      if (highs[j] >= target) { exit = target; actualEnd = j; exitReason = "target"; break; }
    } else if (pType === "bearish") {
      if (highs[j] >= stop) { exit = stop; actualEnd = j; exitReason = "stop"; break; }
      if (lows[j] <= target) { exit = target; actualEnd = j; exitReason = "target"; break; }
    }
  }

  const ret = pType === "bearish"
    ? ((entry - exit) / entry) * 100
    : ((exit - entry) / entry) * 100;

  return {
    entryIdx,
    exitIdx: actualEnd,
    entry: round(entry),
    exit: round(exit),
    ret: round(ret),
    exitReason,
  };
}

export function runBacktest(stock: StockData, patterns: Pattern[]): BacktestResult {
  const bars = stock.bars;
  if (bars.length < 30) {
    return {
      win_rate: 0, avg_return: 0, max_dd: 0,
      sharpe: 0, profit_factor: 0, total_trades: 0,
      equity_curve: [100], sample_trades: [],
      note: "Not enough bars for a meaningful backtest. Try a longer time period.",
    };
  }

  const closes = bars.map(b => b.c);
  const highs = bars.map(b => b.h);
  const lows = bars.map(b => b.l);

  const allTrades: any[] = [];
  for (const p of patterns) {
    const signals = detectSignals(closes, p.type).slice(0, 25);
    for (const sig of signals) {
      const t = simulateTrade(closes, highs, lows, sig, p.type);
      allTrades.push({
        ...t,
        pattern: p.name,
        entryDate: bars[t.entryIdx].t,
        exitDate: bars[t.exitIdx].t,
      });
    }
  }

  if (!allTrades.length) {
    return {
      win_rate: 0, avg_return: 0, max_dd: 0,
      sharpe: 0, profit_factor: 0, total_trades: 0,
      equity_curve: [100], sample_trades: [],
      note: "No valid signals found in the available history.",
    };
  }

  const returns = allTrades.map(t => t.ret);
  const wins = returns.filter(r => r > 0);
  const losses = returns.filter(r => r <= 0);
  const winRate = round((wins.length / returns.length) * 100, 1);
  const avgReturn = round(returns.reduce((a, b) => a + b, 0) / returns.length, 2);

  const equity = [100];
  for (const r of returns) {
    equity.push(round(equity[equity.length - 1] * (1 + r / 100), 2));
  }

  let peak = equity[0], maxDD = 0;
  for (const v of equity) {
    peak = Math.max(peak, v);
    const dd = ((v - peak) / peak) * 100;
    maxDD = Math.min(maxDD, dd);
  }

  const mean = avgReturn;
  const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length;
  const std = Math.sqrt(variance) || 1;
  const sharpe = round((mean / std) * Math.sqrt(252 / 10), 2);

  const grossProfit = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0)) || 1;
  const pf = round(grossProfit / grossLoss, 2);

  const sampleTrades: SampleTrade[] = allTrades.slice(-8).map(t => ({
    date: t.entryDate,
    pattern: t.pattern,
    entry: t.entry,
    exit: t.exit,
    ret: t.ret,
    exit_reason: t.exitReason,
  }));

  return {
    win_rate: winRate,
    avg_return: avgReturn,
    max_dd: round(maxDD, 1),
    sharpe,
    profit_factor: pf,
    total_trades: returns.length,
    equity_curve: equity,
    sample_trades: sampleTrades,
  };
}

function round(n: number, d = 2): number {
  return Math.round(n * 10 ** d) / 10 ** d;
}
