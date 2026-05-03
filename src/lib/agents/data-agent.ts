import yahooFinance from "yahoo-finance2";
import { cacheGet, cacheSet } from "../utils/cache";

yahooFinance.setGlobalConfig({
  validation: { logErrors: false },
  queue: { timeout: 10000 },
});

export type Bar = { t: string; o: number; h: number; l: number; c: number; v: number };

export type StockData = {
  symbol: string;
  exchange: "NSE" | "BSE";
  yahoo_symbol: string;
  name: string;
  sector: string;
  industry: string;
  market_cap: number | null;
  currency: string;
  time_period: string;
  interval: string;
  bars_count: number;
  last_close: number;
  pct_change: number;
  period_high: number;
  period_low: number;
  avg_volume: number;
  bars: Bar[];
  fetched_at: string;
};

const PERIOD_MAP: Record<string, { period: string; interval: any }> = {
  "1D": { period: "1d",  interval: "5m" },
  "5D": { period: "5d",  interval: "15m" },
  "1W": { period: "1mo", interval: "1d" },
  "1M": { period: "1mo", interval: "1d" },
  "1Y": { period: "1y",  interval: "1d" },
  "3Y": { period: "3y",  interval: "1wk" },
  "5Y": { period: "5y",  interval: "1wk" },
};

function toYahooSymbol(sym: string, exch: string): string {
  const s = sym.toUpperCase().trim();
  const suffix = exch.toUpperCase() === "NSE" ? ".NS" : ".BO";
  if (s.endsWith(".NS") || s.endsWith(".BO")) return s;
  return `${s}${suffix}`;
}

function periodToRange(period: string): { start: Date; end: Date } {
  const end = new Date();
  const start = new Date();
  const days: Record<string, number> = { "1d": 2, "5d": 7, "1mo": 31, "1y": 365, "3y": 1095, "5y": 1825 };
  start.setDate(end.getDate() - (days[period] || 31));
  return { start, end };
}

export async function fetchStockData(
  symbol: string,
  exchange: "NSE" | "BSE",
  timePeriod: string
): Promise<StockData> {
  const cacheKey = `data:${exchange}:${symbol}:${timePeriod}`;
  const cached = cacheGet<StockData>(cacheKey);
  if (cached) return cached;

  const yahooSym = toYahooSymbol(symbol, exchange);
  const cfg = PERIOD_MAP[timePeriod] || PERIOD_MAP["1M"];
  const { start, end } = periodToRange(cfg.period);

  // Use chart() which supports intraday + daily + weekly intervals reliably.
  let result: any;
  try {
    result = await yahooFinance.chart(yahooSym, {
      period1: start,
      period2: end,
      interval: cfg.interval,
    });
  } catch (err: any) {
    if (err.message?.includes("Too Many Requests") || String(err).includes("Too Many Requests")) {
      throw new Error(`Yahoo Finance rate limit hit. Please wait a minute and try again.`);
    }
    throw err;
  }

  const quotes = result?.quotes || [];
  if (!quotes.length) {
    throw new Error(
      `No data found for ${symbol} on ${exchange}. Try the other exchange or check the spelling.`
    );
  }

  const bars: Bar[] = quotes
    .filter((q: any) => q.close != null && q.open != null)
    .map((q: any) => ({
      t: cfg.interval.includes("m") || cfg.interval.includes("h")
        ? new Date(q.date).toISOString().slice(0, 16).replace("T", " ")
        : new Date(q.date).toISOString().slice(0, 10),
      o: round(q.open),
      h: round(q.high),
      l: round(q.low),
      c: round(q.close),
      v: q.volume || 0,
    }));

  // Try to fetch metadata; gracefully degrade if Yahoo blocks
  let info: any = {};
  try {
    info = await yahooFinance.quoteSummary(yahooSym, { modules: ["assetProfile", "summaryDetail", "price"] });
  } catch {}

  const last = bars[bars.length - 1].c;
  const first = bars[0].o;
  const pct = first ? round(((last - first) / first) * 100) : 0;
  const periodHigh = round(Math.max(...bars.map(b => b.h)));
  const periodLow = round(Math.min(...bars.map(b => b.l)));
  const avgVol = Math.floor(bars.reduce((a, b) => a + b.v, 0) / bars.length);

  const out: StockData = {
    symbol: symbol.toUpperCase(),
    exchange: exchange.toUpperCase() as "NSE" | "BSE",
    yahoo_symbol: yahooSym,
    name: info?.price?.longName || info?.price?.shortName || symbol.toUpperCase(),
    sector: info?.assetProfile?.sector || "—",
    industry: info?.assetProfile?.industry || "—",
    market_cap: info?.summaryDetail?.marketCap || info?.price?.marketCap || null,
    currency: info?.price?.currency || "INR",
    time_period: timePeriod,
    interval: String(cfg.interval),
    bars_count: bars.length,
    last_close: last,
    pct_change: pct,
    period_high: periodHigh,
    period_low: periodLow,
    avg_volume: avgVol,
    bars,
    fetched_at: new Date().toISOString(),
  };

  cacheSet(cacheKey, out);
  return out;
}

function round(n: number, d = 2): number {
  return Math.round(n * 10 ** d) / 10 ** d;
}
