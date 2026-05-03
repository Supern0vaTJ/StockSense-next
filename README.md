# StockSense AI — Next.js Edition

A full-stack JavaScript multi-agent stock analysis platform for Indian markets (NSE/BSE). Single Next.js 15 application — no separate backend service. Built to work with **free LLMs** (or no LLM at all) so anyone can run it.

## Why This Exists

The previous version required a paid Anthropic API key. This version was built from the ground up to be free to run:

- **Free Yahoo Finance data** via the `yahoo-finance2` npm package — no API key, no rate limits in practice
- **Free LLMs** via Groq (fastest), Gemini (most generous), or OpenRouter (most variety) — pick any one
- **Works without any LLM** — falls back to a deterministic rule-based engine that produces real pattern detection, real backtests, and real strategies

## What It Does

Five agents run in sequence and stream progress live to the UI via Server-Sent Events:

| Agent | What It Does | LLM Required? |
|---|---|---|
| **1. Data Fetcher** | Pulls real OHLCV bars from Yahoo Finance | No |
| **2. Pattern AI** | Reads chart + indicators, identifies patterns | Optional (rule-based fallback) |
| **3. Backtester** | Walks historical bars, simulates trades with ATR stops, computes Sharpe + drawdown | No (always rule-based) |
| **4. Strategy AI** | Generates concrete entry/stop/target strategies | Optional (rule-based fallback) |
| **5. Orchestrator** | Writes the final analytical narrative + handles chat | Optional (rule-based fallback) |

## Tech Stack

```
Next.js 15 (App Router) ─── one app, one deployment
   │
   ├─ Server-side API routes
   │   ├─ /api/health        → status check
   │   ├─ /api/analyze/stream → SSE pipeline (5 agents)
   │   └─ /api/chat           → follow-up Q&A
   │
   ├─ Server libs
   │   ├─ yahoo-finance2      → real NSE/BSE data
   │   ├─ technical indicators → RSI, MACD, BB, ATR, etc.
   │   ├─ unified LLM client   → Groq / Gemini / OpenRouter
   │   └─ deterministic rule engine → fallback when no LLM
   │
   └─ Client (React)
       ├─ Chart.js              → price + RSI + volume + backtest
       ├─ EventSource           → live agent progress
       └─ chat panel            → contextual follow-ups
```

## Free LLM Options (Pick One — or None)

Set just **one** of these in `.env.local`. The app auto-detects which one is available.

### 1. Groq (recommended)
Fastest inference on the market. Free tier: 30 requests/min, 6,000 tokens/min, 14,400 requests/day with no credit card.

```bash
# Get a free key from https://console.groq.com/keys
GROQ_API_KEY=gsk_xxxxxxxxxxxx
```

### 2. Google Gemini
Most generous free tier. 1,500 requests per day on Gemini 2.5 Flash, no credit card required.

```bash
# Get a free key from https://aistudio.google.com/app/apikey
GEMINI_API_KEY=AIzaxxxxxxxxxxxx
```

### 3. OpenRouter
50 requests per day on free models without a paid balance, increased to 1,000/day with $10+ in your account.

```bash
# Get a free key from https://openrouter.ai/keys
OPENROUTER_API_KEY=sk-or-xxxxxxxxxxxx
```

### 4. No LLM at all
Leave all three blank. The app runs in **rule-based mode** — it still detects patterns (RSI extremes, MACD crossovers, MA alignments, BB tags, support/resistance proximity), still runs real backtests, still suggests strategies, and still answers basic chat questions deterministically. It just won't have the conversational flair of an LLM-driven response.

## Quick Start

```bash
git clone <your-repo>
cd stocksense-next
npm install
cp .env.example .env.local
# Edit .env.local — add ONE of GROQ_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY (or none)
npm run dev
```

Open `http://localhost:3000`.

## Project Structure

```
stocksense-next/
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx                  # main React UI
│   │   ├── globals.css
│   │   └── api/
│   │       ├── health/route.ts
│   │       ├── analyze/stream/route.ts  # SSE pipeline
│   │       └── chat/route.ts
│   └── lib/
│       ├── llm.ts                    # unified Groq/Gemini/OpenRouter client
│       ├── agents/
│       │   ├── data-agent.ts         # yahoo-finance2 wrapper
│       │   ├── pattern-agent.ts      # LLM + rule-based fallback
│       │   ├── backtest-agent.ts     # pure-JS backtest engine
│       │   ├── strategy-agent.ts     # LLM + rule-based fallback
│       │   └── orchestrator-agent.ts # narrative + chat
│       └── utils/
│           ├── indicators.ts         # SMA, EMA, RSI, MACD, BB, ATR
│           └── cache.ts              # in-memory TTL cache
├── package.json
├── tsconfig.json
├── next.config.mjs
├── vercel.json
├── Dockerfile
├── .env.example
└── README.md
```

## Deployment

### Vercel (one click — recommended)
1. Push to GitHub
2. Import project at https://vercel.com/new
3. Add environment variable `GROQ_API_KEY` (or `GEMINI_API_KEY`)
4. Deploy. The `vercel.json` already configures function timeouts.

### Netlify
Works the same way as Vercel. Make sure to set the build command to `npm run build` and the publish directory to `.next`. Add the env variable in Site settings.

### Docker (any container host)
```bash
docker build -t stocksense .
docker run -p 3000:3000 -e GROQ_API_KEY=gsk_xxx stocksense
```

Works on Fly.io, Railway, Render, AWS App Runner, GCP Cloud Run, DigitalOcean App Platform, or your own VPS.

### Self-hosted Node
```bash
npm run build
npm start
```
Behind nginx with a reverse proxy. Set `GROQ_API_KEY` in your systemd unit or environment.

## Scaling Notes

| Concern | Solution |
|---|---|
| LLM rate limits | Stack providers — set all three keys and the code auto-fails over |
| Yahoo Finance rate limit | In-memory cache with 15-min TTL on bar data |
| Multi-instance deployment | Replace the in-memory cache (`src/lib/utils/cache.ts`) with Vercel KV, Upstash Redis, or any Redis client — same interface |
| Persistence | Add Postgres + Drizzle/Prisma for saved analyses, watchlists, user accounts |
| Real-time prices | Yahoo data is delayed ~15 min. For live data, integrate Zerodha Kite Connect, Upstox, or Fyers SDK on the server side |

## Comparison: This vs the Python Version

| | Python (FastAPI) | Next.js |
|---|---|---|
| Stack | Python + FastAPI + uvicorn | TypeScript + Next.js |
| Deployment | Two services (or one container) | One service |
| Cold start | ~2s | ~200ms (Vercel Edge) |
| LLM provider | Anthropic only | Groq, Gemini, OpenRouter, or none |
| Free to run? | No (Anthropic paid) | Yes |
| Streaming | SSE via sse-starlette | SSE via Web Streams (native) |

Both versions implement identical agent logic. Same prompts, same backtest math, same indicator formulas. Pick whichever matches your team's stack.

## API Reference

### `GET /api/health`
```json
{
  "status": "ok",
  "provider": "groq",
  "provider_label": "Groq · Llama 3.3 70B"
}
```

### `GET /api/analyze/stream?symbol=RELIANCE&exchange=NSE&time_period=1M`
SSE stream. Events:
- `agent` → `{agent, status, msg}` for each step
- `stock` → OHLCV bars + metadata
- `patterns` → array of detected patterns
- `backtest` → win rate, Sharpe, equity curve, sample trades
- `strategies` → array of trading strategies
- `narrative` → final orchestrator paragraph
- `done` → `{analysis_id}` (used for chat)
- `error` → `{message}`

### `POST /api/chat`
```json
{
  "analysis_id": "RELIANCE:NSE:1M:1714571234567",
  "message": "What's the worst-case scenario?",
  "history": [{"role": "user", "content": "..."}, ...]
}
```
Returns `{"reply": "..."}`.

## Disclaimer

For educational and research purposes only. Not investment advice. Past performance does not guarantee future results. Always consult a SEBI-registered investment advisor before trading.

## License

MIT
