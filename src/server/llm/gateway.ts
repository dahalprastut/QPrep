import { z } from "zod";
import { db } from "../db";

/**
 * The only place that talks to a language model.
 * - LLM_PROVIDER=mock (default): every call is answered by a local, deterministic generator. No network.
 * - LLM_PROVIDER=openai_compatible: any OpenAI-style chat API (DeepSeek, OpenRouter, Together, vLLM, Ollama…).
 * Guards: never calls a real provider under test/CI, hard budget cap, output-token cap, timeout, retries.
 */
export class LlmUnavailable extends Error {}

export const isMock = () => (process.env.LLM_PROVIDER ?? "mock") !== "openai_compatible";
const underTest = () => process.env.NODE_ENV === "test" || !!process.env.CI || !!process.env.VITEST;
const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export type Tier = "smart" | "fast";
const modelFor = (tier: Tier) => (tier === "smart" ? process.env.LLM_MODEL_SMART : process.env.LLM_MODEL_FAST) || process.env.LLM_MODEL_SMART || "deepseek-chat";

async function assertBudget() {
  // Tests may only talk to a fake provider on this machine, never to a real (paid) API.
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(process.env.LLM_BASE_URL ?? "");
  if (underTest() && !local) throw new LlmUnavailable("Real LLM calls are disabled while running tests.");
  if (!process.env.LLM_API_KEY || !process.env.LLM_BASE_URL) throw new LlmUnavailable("LLM_API_KEY / LLM_BASE_URL are not set.");
  const budget = num(process.env.LLM_BUDGET_USD, 1);
  const spent = (await db.llmCall.aggregate({ _sum: { costUsd: true } }))._sum.costUsd ?? 0;
  if (spent >= budget) throw new LlmUnavailable(`LLM budget reached ($${spent.toFixed(3)} of $${budget.toFixed(2)}). Raise LLM_BUDGET_USD to continue.`);
}

export async function spendSummary() {
  const agg = await db.llmCall.aggregate({ _sum: { costUsd: true, inputTokens: true, outputTokens: true }, _count: true });
  return { spent: agg._sum.costUsd ?? 0, budget: num(process.env.LLM_BUDGET_USD, 1), calls: agg._count, inputTokens: agg._sum.inputTokens ?? 0, outputTokens: agg._sum.outputTokens ?? 0 };
}

type Msg = { role: "system" | "user" | "assistant"; content: string };

async function log(purpose: string, model: string, usage: { prompt_tokens?: number; completion_tokens?: number } | undefined, ms: number, ok: boolean, topicId?: string, error?: string) {
  const inT = usage?.prompt_tokens ?? 0;
  const outT = usage?.completion_tokens ?? 0;
  const cost = (inT * num(process.env.LLM_PRICE_IN, 0.28) + outT * num(process.env.LLM_PRICE_OUT, 0.42)) / 1e6;
  await db.llmCall.create({ data: { purpose, model, inputTokens: inT, outputTokens: outT, costUsd: cost, latencyMs: ms, ok, error: error?.slice(0, 500), topicId } }).catch(() => {});
}

async function post(body: Record<string, unknown>, timeoutMs: number): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${process.env.LLM_BASE_URL!.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.LLM_API_KEY}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`LLM HTTP ${res.status}`);
        await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
        continue;
      }
      if (!res.ok) throw new LlmUnavailable(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      return res;
    } catch (e) {
      if (e instanceof LlmUnavailable) throw e;
      lastErr = e;
      await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
    }
  }
  throw new LlmUnavailable(`LLM request failed: ${String(lastErr)}`);
}

export type JsonCall<T> = {
  purpose: string;
  tier?: Tier;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  /** Plain-language description of the JSON shape, appended to the system prompt. */
  shape: string;
  mock: () => T | Promise<T>;
  topicId?: string;
  maxTokens?: number;
  temperature?: number;
};

function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a !== -1 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw new Error("Response was not valid JSON");
  }
}

/** Structured call: returns data validated against `schema` (one repair retry), or the mock's answer in mock mode. */
export async function callJson<T>(c: JsonCall<T>): Promise<T> {
  if (isMock()) return c.schema.parse(await c.mock());
  await assertBudget();
  const model = modelFor(c.tier ?? "smart");
  const messages: Msg[] = [
    { role: "system", content: `${c.system}\n\nRespond with ONE valid JSON object and nothing else. Required JSON shape:\n${c.shape}` },
    { role: "user", content: c.user },
  ];
  const cap = num(process.env.LLM_MAX_TOKENS_PER_CALL, 3000);
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = Date.now();
    const res = await post({ model, messages, temperature: c.temperature ?? 0.4, max_tokens: Math.min(cap, c.maxTokens ?? cap), response_format: { type: "json_object" } }, 90000);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const content = data.choices?.[0]?.message?.content ?? "";
    try {
      const parsed = c.schema.parse(extractJson(content));
      await log(c.purpose, model, data.usage, Date.now() - started, true, c.topicId);
      return parsed;
    } catch (e) {
      await log(c.purpose, model, data.usage, Date.now() - started, false, c.topicId, String(e));
      if (attempt === 1) throw new LlmUnavailable(`The model returned an unexpected format for ${c.purpose}.`);
      messages.push({ role: "assistant", content }, { role: "user", content: `That JSON did not match the required shape (${String(e).slice(0, 400)}). Return the corrected JSON object only.` });
    }
  }
  throw new LlmUnavailable("unreachable");
}

export type ChatCall = { purpose: string; system: string; messages: { role: "user" | "assistant"; content: string }[]; mock: () => string | Promise<string>; topicId?: string; maxTokens?: number };

/** Streaming chat for the tutor. Yields text pieces. */
export async function* streamChat(c: ChatCall): AsyncGenerator<string> {
  if (isMock()) {
    const text = await c.mock();
    for (const piece of text.match(/\S+\s*/g) ?? [text]) {
      yield piece;
      await new Promise((r) => setTimeout(r, 12));
    }
    return;
  }
  await assertBudget();
  const model = modelFor("smart");
  const started = Date.now();
  const cap = num(process.env.LLM_MAX_TOKENS_PER_CALL, 3000);
  const res = await post({ model, messages: [{ role: "system", content: c.system }, ...c.messages], temperature: 0.6, max_tokens: Math.min(cap, c.maxTokens ?? 700), stream: true, stream_options: { include_usage: true } }, 90000);
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;
  let chars = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const l = line.trim();
      if (!l.startsWith("data:")) continue;
      const payload = l.slice(5).trim();
      if (payload === "[DONE]") continue;
      try {
        const obj = JSON.parse(payload) as { choices?: { delta?: { content?: string } }[]; usage?: typeof usage };
        if (obj.usage) usage = obj.usage;
        const piece = obj.choices?.[0]?.delta?.content;
        if (piece) {
          chars += piece.length;
          yield piece;
        }
      } catch {
        /* ignore keep-alive lines */
      }
    }
  }
  await log(c.purpose, model, usage ?? { prompt_tokens: 0, completion_tokens: Math.ceil(chars / 4) }, Date.now() - started, true, c.topicId);
}
