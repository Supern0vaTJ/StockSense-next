import { NextRequest } from "next/server";
import { fetchStockData } from "@/lib/agents/data-agent";
import { detectPatterns } from "@/lib/agents/pattern-agent";
import { runBacktest } from "@/lib/agents/backtest-agent";
import { synthesizeStrategies } from "@/lib/agents/strategy-agent";
import { writeNarrative } from "@/lib/agents/orchestrator-agent";
import { cacheSet } from "@/lib/utils/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sseEvent(event: string, data: any): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const symbol = (sp.get("symbol") || "").toUpperCase().trim();
  const exchange = (sp.get("exchange") || "NSE").toUpperCase() as "NSE" | "BSE";
  const timePeriod = sp.get("time_period") || "1M";

  if (!symbol) {
    return new Response("symbol required", { status: 400 });
  }

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      const send = (event: string, data: any) =>
        controller.enqueue(enc.encode(sseEvent(event, data)));

      try {
        // ── Agent 1: Data ──
        send("agent", { agent: 1, status: "running", msg: "Fetching from Yahoo Finance..." });
        const stock = await fetchStockData(symbol, exchange, timePeriod);
        send("agent", { agent: 1, status: "done", msg: `${stock.bars_count} bars loaded` });
        send("stock", stock);

        // ── Agent 2: Patterns ──
        send("agent", { agent: 2, status: "running", msg: "Reading chart..." });
        const patterns = await detectPatterns(stock);
        send("agent", { agent: 2, status: "done", msg: `${patterns.length} patterns identified` });
        send("patterns", patterns);

        // ── Agent 3: Backtest ──
        send("agent", { agent: 3, status: "running", msg: "Running backtest..." });
        const backtest = runBacktest(stock, patterns);
        send("agent", { agent: 3, status: "done", msg: `${backtest.total_trades} trades simulated` });
        send("backtest", backtest);

        // ── Agent 4: Strategies ──
        send("agent", { agent: 4, status: "running", msg: "Building strategies..." });
        const strategies = await synthesizeStrategies(stock, patterns, backtest);
        send("agent", { agent: 4, status: "done", msg: `${strategies.length} strategies ready` });
        send("strategies", strategies);

        // ── Agent 5: Narrative ──
        send("agent", { agent: 5, status: "running", msg: "Composing analysis..." });
        const narrative = await writeNarrative(stock, patterns, backtest, strategies);
        send("agent", { agent: 5, status: "done", msg: "Complete" });
        send("narrative", { text: narrative });

        const analysisId = `${symbol}:${exchange}:${timePeriod}:${Date.now()}`;
        cacheSet(`analysis:${analysisId}`, {
          stock, patterns, backtest, strategies, narrative,
        }, 3600);
        send("done", { analysis_id: analysisId });
      } catch (err: any) {
        console.error("[stream] error", err);
        send("error", { message: err.message || "Analysis failed" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
