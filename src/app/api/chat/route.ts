import { NextRequest, NextResponse } from "next/server";
import { cacheGet } from "@/lib/utils/cache";
import { chatFollowup } from "@/lib/agents/orchestrator-agent";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { analysis_id, analysis, message, history } = body;
    if (!message || (!analysis && !analysis_id)) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 });
    }

    let cached: any = analysis;
    if (!cached && analysis_id) {
      cached = cacheGet(`analysis:${analysis_id}`);
    }

    if (!cached) {
      return NextResponse.json(
        { error: "Analysis context expired or missing. Please run a new analysis." },
        { status: 404 }
      );
    }

    const ctx = `Stock: ${cached.stock.symbol} (${cached.stock.name}) on ${cached.stock.exchange}
Period: ${cached.stock.time_period} | Price: ₹${cached.stock.last_close} (${cached.stock.pct_change}%)
Patterns: ${cached.patterns.map((p: any) => p.name + " (" + p.type + ")").join(", ")}
Strategies: ${cached.strategies.map((s: any) => s.name).join(", ")}
Backtest: ${cached.backtest.win_rate}% win rate, Sharpe ${cached.backtest.sharpe}`;

    const reply = await chatFollowup(ctx, history || [], message);
    return NextResponse.json({ reply });
  } catch (err: any) {
    console.error("[chat]", err);
    return NextResponse.json({ error: err.message || "Chat failed" }, { status: 500 });
  }
}
