/** Pure-JS technical indicators. No external deps. */

export function sma(data: number[], n: number): (number | null)[] {
  return data.map((_, i) => {
    if (i < n - 1) return null;
    const slice = data.slice(i - n + 1, i + 1);
    return slice.reduce((a, b) => a + b, 0) / n;
  });
}

export function ema(data: number[], n: number): number[] {
  const k = 2 / (n + 1);
  const out: number[] = [];
  data.forEach((v, i) => {
    if (i === 0) out.push(v);
    else out.push(v * k + out[i - 1] * (1 - k));
  });
  return out;
}

export function rsi(data: number[], n = 14): (number | null)[] {
  const out: (number | null)[] = Array(n).fill(null);
  if (data.length <= n) return out;
  let gains = 0, losses = 0;
  for (let i = 1; i <= n; i++) {
    const d = data[i] - data[i - 1];
    gains += Math.max(d, 0);
    losses += Math.max(-d, 0);
  }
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

export function macd(data: number[], fast = 12, slow = 26, sig = 9) {
  const ef = ema(data, fast);
  const es = ema(data, slow);
  const line = ef.map((v, i) => v - es[i]);
  const signal = ema(line, sig);
  const hist = line.map((v, i) => v - signal[i]);
  return { line, signal, hist };
}

export function bollinger(data: number[], n = 20, k = 2) {
  const m = sma(data, n) as (number | null)[];
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  data.forEach((_, i) => {
    if (i < n - 1) { upper.push(null); lower.push(null); return; }
    const slice = data.slice(i - n + 1, i + 1);
    const mid = m[i] as number;
    const sd = Math.sqrt(slice.reduce((a, b) => a + (b - mid) ** 2, 0) / n);
    upper.push(mid + k * sd);
    lower.push(mid - k * sd);
  });
  return { upper, lower, mid: m };
}

export function atr(highs: number[], lows: number[], closes: number[], n = 14): number[] {
  const tr: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const h = highs[i], l = lows[i], pc = closes[i - 1];
    tr.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  // EMA of TR
  return ema(tr, n);
}

export function supportResistance(highs: number[], lows: number[], lookbackPct = 0.4) {
  const n = Math.max(5, Math.floor(highs.length * lookbackPct));
  return {
    support: Math.min(...lows.slice(-n)),
    resistance: Math.max(...highs.slice(-n)),
  };
}

export function trendStrength(closes: number[], n = 20): string {
  if (closes.length < n) return "sideways";
  const pct = (closes[closes.length - 1] - closes[closes.length - n]) / closes[closes.length - n] * 100;
  if (pct > 8) return "strong_up";
  if (pct > 2) return "up";
  if (pct < -8) return "strong_down";
  if (pct < -2) return "down";
  return "sideways";
}
