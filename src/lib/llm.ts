/**
 * Unified LLM client.
 * Picks the first available provider from env. Falls back gracefully.
 *
 * Priority: GROQ > GEMINI > OPENROUTER > RULES (no LLM, deterministic only).
 *
 * All providers expose the same shape: `complete(systemPrompt, userPrompt) => string`.
 */

const PROVIDER_OVERRIDE = process.env.LLM_PROVIDER || "";

export type LLMProvider = "groq" | "gemini" | "openrouter" | "rules";

export function activeProvider(): LLMProvider {
  if (PROVIDER_OVERRIDE === "rules") return "rules";
  if (PROVIDER_OVERRIDE === "groq" && process.env.GROQ_API_KEY) return "groq";
  if (PROVIDER_OVERRIDE === "gemini" && process.env.GEMINI_API_KEY) return "gemini";
  if (PROVIDER_OVERRIDE === "openrouter" && process.env.OPENROUTER_API_KEY) return "openrouter";
  if (process.env.GROQ_API_KEY) return "groq";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.OPENROUTER_API_KEY) return "openrouter";
  return "rules";
}

export function providerLabel(): string {
  const p = activeProvider();
  switch (p) {
    case "groq": return "Groq · Llama 3.3 70B";
    case "gemini": return "Gemini 1.5 Flash";
    case "openrouter": return "OpenRouter";
    case "rules": return "Rule-based (no LLM)";
  }
}

async function callGroq(system: string, user: string): Promise<string> {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.4,
      max_tokens: 1500,
    }),
  });
  if (!r.ok) throw new Error(`Groq API error: ${r.status} ${await r.text()}`);
  const d = await r.json();
  return d.choices?.[0]?.message?.content || "";
}

async function callGemini(system: string, user: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: user }] }],
      systemInstruction: { parts: [{ text: system }] },
      generationConfig: { temperature: 0.4, maxOutputTokens: 1500 },
    }),
  });
  if (!r.ok) throw new Error(`Gemini API error: ${r.status} ${await r.text()}`);
  const d = await r.json();
  return d.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

async function callOpenRouter(system: string, user: string): Promise<string> {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "HTTP-Referer": "https://stocksense.local",
      "X-Title": "StockSense",
    },
    body: JSON.stringify({
      model: "meta-llama/llama-3.3-70b-instruct:free",
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.4,
      max_tokens: 1500,
    }),
  });
  if (!r.ok) throw new Error(`OpenRouter API error: ${r.status} ${await r.text()}`);
  const d = await r.json();
  return d.choices?.[0]?.message?.content || "";
}

export async function complete(system: string, user: string): Promise<string> {
  const provider = activeProvider();
  if (provider === "rules") {
    throw new Error("RULES_MODE");
  }
  try {
    if (provider === "groq") return await callGroq(system, user);
    if (provider === "gemini") return await callGemini(system, user);
    if (provider === "openrouter") return await callOpenRouter(system, user);
  } catch (err: any) {
    console.error(`[LLM ${provider}]`, err.message);
    throw err;
  }
  throw new Error("No LLM provider configured");
}

/** Strip ```json fences and extract JSON from a text response. */
export function extractJson<T = any>(text: string): T {
  let cleaned = text.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  // Try direct parse first
  try { return JSON.parse(cleaned); } catch {}
  // Try to find a JSON array
  const arrMatch = cleaned.match(/\[[\s\S]*\]/);
  if (arrMatch) return JSON.parse(arrMatch[0]);
  // Try to find a JSON object
  const objMatch = cleaned.match(/\{[\s\S]*\}/);
  if (objMatch) return JSON.parse(objMatch[0]);
  throw new Error("No JSON found in response");
}
