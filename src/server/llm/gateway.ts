import { z } from "zod";
import { db } from "../db";
import { parseProvider, OUT_OF_CREDIT, POOL_EMPTY, type AiStatus, type ProviderPreset } from "@/lib/ai-providers";
import { decryptSecret } from "./secret";
import { claudeText, claudeStream } from "./anthropic";

/**
 * The only place that talks to a language model. Every call is routed for the learner it belongs to:
 * - their own API key, if they saved one in Settings (DeepSeek, Qwen, Claude, ChatGPT or Kimi);
 * - otherwise, only if LLM_FREE_CREDIT_USD is set, the server's shared key up to that amount per learner;
 * - otherwise (LLM_PROVIDER=mock, the default) a local, deterministic generator. No network.
 * Guards: never calls a real provider under test/CI, per-learner free credit, a hard cap on the shared key
 * (LLM_BUDGET_USD), output-token cap, timeout, retries.
 */
export class LlmUnavailable extends Error {}
/** The learner's free credit (or the shared pool) is used up. The message is written for the learner. */
export class LlmCreditsExhausted extends LlmUnavailable {}

/** True when this server has no shared model configured. A learner may still have a key of their own: see aiStatus(). */
export const isMock = () => (process.env.LLM_PROVIDER ?? "mock") !== "openai_compatible";
export const underTest = () => process.env.NODE_ENV === "test" || !!process.env.CI || !!process.env.VITEST;
export const isLocalUrl = (url: string | undefined) => /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url ?? "");
const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);
/**
 * Free AI credit each learner gets on the shared key, in US dollars. Off (0) unless LLM_FREE_CREDIT_USD is set:
 * by default learners bring their own key, and the server's key is never used for their requests.
 */
export const freeCreditUsd = () => Math.max(0, num(process.env.LLM_FREE_CREDIT_USD, 0));
const poolBudgetUsd = () => num(process.env.LLM_BUDGET_USD, 1);
/** Base URL for a learner's own key. LLM_BYOK_BASE_URL redirects every provider (tests, or a proxy you run). */
export const byokBaseUrl = (preset: ProviderPreset, cn: boolean) => process.env.LLM_BYOK_BASE_URL || (cn && preset.baseUrlCn ? preset.baseUrlCn : preset.baseUrl);

export type Tier = "smart" | "fast";
type Source = "FREE" | "OWN" | "SHARED";
type Route =
  | { kind: "mock" }
  | { kind: "openai" | "anthropic"; baseUrl: string; apiKey: string; smart: string; fast: string; source: Source; userId: string | null };

const spentWhere = async (where: object) => (await db.llmCall.aggregate({ where, _sum: { costUsd: true } }))._sum.costUsd ?? 0;

/**
 * A learner's AI access, for the UI and for routing. Free credit is measured from our own log: every call on the
 * shared key records the tokens the provider reports, priced with LLM_PRICE_IN / LLM_PRICE_OUT.
 */
export async function aiStatus(userId?: string | null): Promise<AiStatus> {
  if (userId) {
    const u = await db.user.findUnique({ where: { id: userId }, select: { llmProvider: true, llmKeyEnc: true, llmKeyHint: true, llmModel: true } });
    const p = parseProvider(u?.llmProvider);
    if (u?.llmKeyEnc && p) return { mode: "own", provider: u.llmProvider!, label: p.preset.label, model: u.llmModel || p.preset.fallbackModel, hint: u.llmKeyHint ?? "" };
  }
  if (isMock()) return { mode: "mock" };
  if (!userId) return { mode: "shared" };
  if (freeCreditUsd() <= 0) return { mode: "mock" }; // no free credit: offline until they add their own key
  const limit = freeCreditUsd();
  const [spent, pool] = await Promise.all([spentWhere({ userId, source: "FREE" }), spentWhere({ source: { not: "OWN" } })]);
  if (spent >= limit) return { mode: "exhausted", spent, limit, reason: "user" };
  if (pool >= poolBudgetUsd()) return { mode: "exhausted", spent, limit, reason: "pool" };
  return { mode: "free", spent, limit, remaining: Math.max(0, limit - spent) };
}

const topicOwner = new Map<string, string>();
async function userOf(c: { userId?: string; topicId?: string }): Promise<string | null> {
  if (c.userId) return c.userId;
  if (!c.topicId) return null;
  const hit = topicOwner.get(c.topicId);
  if (hit) return hit;
  const t = await db.topic.findUnique({ where: { id: c.topicId }, select: { userId: true } });
  if (t) topicOwner.set(c.topicId, t.userId);
  return t?.userId ?? null;
}

async function route(userId: string | null, forceMock?: boolean): Promise<Route> {
  if (forceMock) return { kind: "mock" };
  const st = await aiStatus(userId);
  if (st.mode === "mock") return { kind: "mock" };
  if (st.mode === "exhausted") throw new LlmCreditsExhausted(st.reason === "user" ? OUT_OF_CREDIT : POOL_EMPTY);
  const noRealUnderTest = "Real LLM calls are disabled while running tests.";
  if (st.mode === "own") {
    const u = await db.user.findUniqueOrThrow({ where: { id: userId! }, select: { llmKeyEnc: true } });
    const p = parseProvider(st.provider)!;
    const apiKey = decryptSecret(u.llmKeyEnc);
    if (!apiKey) throw new LlmUnavailable("Your saved API key can no longer be read. Please add it again in Settings → AI model.");
    const baseUrl = byokBaseUrl(p.preset, p.cn);
    if (underTest() && !isLocalUrl(baseUrl)) throw new LlmUnavailable(noRealUnderTest);
    return { kind: p.preset.kind, baseUrl, apiKey, smart: st.model, fast: st.model, source: "OWN", userId };
  }
  // Shared key. Tests may only talk to a fake provider on this machine, never to a real (paid) API.
  const baseUrl = process.env.LLM_BASE_URL ?? "";
  if (underTest() && !isLocalUrl(baseUrl)) throw new LlmUnavailable(noRealUnderTest);
  if (!process.env.LLM_API_KEY || !baseUrl) throw new LlmUnavailable("LLM_API_KEY / LLM_BASE_URL are not set.");
  if (st.mode === "shared") {
    const budget = poolBudgetUsd();
    const spent = await spentWhere({ source: { not: "OWN" } });
    if (spent >= budget) throw new LlmUnavailable(`LLM budget reached ($${spent.toFixed(3)} of $${budget.toFixed(2)}). Raise LLM_BUDGET_USD to continue.`);
  }
  const smart = process.env.LLM_MODEL_SMART || "deepseek-chat";
  return { kind: "openai", baseUrl, apiKey: process.env.LLM_API_KEY, smart, fast: process.env.LLM_MODEL_FAST || smart, source: st.mode === "free" ? "FREE" : "SHARED", userId };
}

/** Totals for the shared key (everything this server pays for). */
export async function spendSummary() {
  const agg = await db.llmCall.aggregate({ where: { source: { not: "OWN" } }, _sum: { costUsd: true, inputTokens: true, outputTokens: true }, _count: true });
  return { spent: agg._sum.costUsd ?? 0, budget: poolBudgetUsd(), calls: agg._count, inputTokens: agg._sum.inputTokens ?? 0, outputTokens: agg._sum.outputTokens ?? 0 };
}

type Msg = { role: "system" | "user" | "assistant"; content: string };
type Usage = { prompt_tokens?: number; completion_tokens?: number };
type Real = Exclude<Route, { kind: "mock" }>;

async function log(r: Real, purpose: string, model: string, usage: Usage | undefined, ms: number, ok: boolean, topicId?: string, error?: string) {
  const inT = usage?.prompt_tokens ?? 0;
  const outT = usage?.completion_tokens ?? 0;
  // A learner's own key is billed by their provider, so it never counts against credit here.
  const cost = r.source === "OWN" ? 0 : (inT * num(process.env.LLM_PRICE_IN, 0.28) + outT * num(process.env.LLM_PRICE_OUT, 0.42)) / 1e6;
  await db.llmCall.create({ data: { purpose, model, inputTokens: inT, outputTokens: outT, costUsd: cost, latencyMs: ms, ok, error: error?.slice(0, 500), topicId, userId: r.userId, source: r.source } }).catch(() => {});
}

/** Providers differ in small ways (newer OpenAI models rename max_tokens and reject temperature). Adjust and retry. */
function adapt(body: Record<string, unknown>, errorText: string): Record<string, unknown> | null {
  const t = errorText.toLowerCase();
  const b = { ...body };
  if (t.includes("max_completion_tokens") && b.max_tokens != null) {
    b.max_completion_tokens = b.max_tokens;
    delete b.max_tokens;
  } else if (t.includes("temperature") && "temperature" in b) delete b.temperature;
  else if (t.includes("response_format") && "response_format" in b) delete b.response_format;
  else if (t.includes("stream_options") && "stream_options" in b) delete b.stream_options;
  else return null;
  return b;
}

async function post(r: Real, body: Record<string, unknown>, timeoutMs: number): Promise<Response> {
  let lastErr: unknown;
  let tweaks = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${r.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${r.apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`LLM HTTP ${res.status}`);
        await new Promise((x) => setTimeout(x, 800 * 2 ** attempt));
        continue;
      }
      if (res.ok) return res;
      const text = (await res.text()).slice(0, 300);
      const next = res.status === 400 && tweaks < 4 ? adapt(body, text) : null;
      if (next) {
        body = next;
        tweaks++;
        attempt--;
        continue;
      }
      if (r.source === "OWN" && (res.status === 401 || res.status === 403)) throw new LlmUnavailable("Your API key was rejected by the provider. Check it in Settings → AI model.");
      if (r.source === "OWN" && res.status === 402) throw new LlmUnavailable("Your AI provider account is out of balance. Top it up, or switch provider in Settings → AI model.");
      if (r.source === "OWN" && res.status === 404) throw new LlmUnavailable("The AI provider did not recognise that model. Pick another model in Settings → AI model.");
      if (r.source === "FREE" && res.status === 402) throw new LlmCreditsExhausted(POOL_EMPTY);
      throw new LlmUnavailable(`LLM HTTP ${res.status}: ${text}`);
    } catch (e) {
      if (e instanceof LlmUnavailable) throw e;
      lastErr = e;
      await new Promise((x) => setTimeout(x, 800 * 2 ** attempt));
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
  /** Whose credit or key pays for the call. Looked up from topicId when omitted. */
  userId?: string;
  /** Answer with the local generator even when a real model is available. */
  forceMock?: boolean;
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
  const r = await route(await userOf(c), c.forceMock);
  if (r.kind === "mock") return c.schema.parse(await c.mock());
  const model = (c.tier ?? "smart") === "smart" ? r.smart : r.fast;
  const system = `${c.system}\n\nRespond with ONE valid JSON object and nothing else. Required JSON shape:\n${c.shape}`;
  const turns: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: c.user }];
  const cap = num(process.env.LLM_MAX_TOKENS_PER_CALL, 3000);
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = Date.now();
    let content = "";
    let usage: Usage | undefined;
    if (r.kind === "anthropic") {
      const out = await claudeText({ apiKey: r.apiKey, baseURL: process.env.LLM_BYOK_BASE_URL ? r.baseUrl : undefined, model, system, messages: turns }).catch((e) => {
        throw new LlmUnavailable(e instanceof Error ? e.message : String(e));
      });
      content = out.text;
      usage = out.usage;
    } else {
      const messages: Msg[] = [{ role: "system", content: system }, ...turns];
      const res = await post(r, { model, messages, temperature: c.temperature ?? 0.4, max_tokens: Math.min(cap, c.maxTokens ?? cap), response_format: { type: "json_object" } }, 90000);
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: Usage };
      content = data.choices?.[0]?.message?.content ?? "";
      usage = data.usage;
    }
    try {
      const parsed = c.schema.parse(extractJson(content));
      await log(r, c.purpose, model, usage, Date.now() - started, true, c.topicId);
      return parsed;
    } catch (e) {
      await log(r, c.purpose, model, usage, Date.now() - started, false, c.topicId, String(e));
      if (attempt === 1) throw new LlmUnavailable(`The model returned an unexpected format for ${c.purpose}.`);
      turns.push({ role: "assistant", content }, { role: "user", content: `That JSON did not match the required shape (${String(e).slice(0, 400)}). Return the corrected JSON object only.` });
    }
  }
  throw new LlmUnavailable("unreachable");
}

export type ChatCall = { purpose: string; system: string; messages: { role: "user" | "assistant"; content: string }[]; mock: () => string | Promise<string>; topicId?: string; userId?: string; forceMock?: boolean; maxTokens?: number };

/** Streaming chat for the tutor. Yields text pieces. */
export async function* streamChat(c: ChatCall): AsyncGenerator<string> {
  const r = await route(await userOf(c), c.forceMock);
  if (r.kind === "mock") {
    const text = await c.mock();
    for (const piece of text.match(/\S+\s*/g) ?? [text]) {
      yield piece;
      await new Promise((x) => setTimeout(x, 12));
    }
    return;
  }
  const model = r.smart;
  const started = Date.now();
  if (r.kind === "anthropic") {
    let u: Usage | undefined;
    try {
      yield* claudeStream({ apiKey: r.apiKey, baseURL: process.env.LLM_BYOK_BASE_URL ? r.baseUrl : undefined, model, system: c.system, messages: c.messages, onUsage: (x) => (u = x) });
    } catch (e) {
      await log(r, c.purpose, model, u, Date.now() - started, false, c.topicId, String(e));
      throw new LlmUnavailable(e instanceof Error ? e.message : String(e));
    }
    await log(r, c.purpose, model, u, Date.now() - started, true, c.topicId);
    return;
  }
  const cap = num(process.env.LLM_MAX_TOKENS_PER_CALL, 3000);
  const res = await post(r, { model, messages: [{ role: "system", content: c.system }, ...c.messages], temperature: 0.6, max_tokens: Math.min(cap, c.maxTokens ?? 700), stream: true, stream_options: { include_usage: true } }, 90000);
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let usage: Usage | undefined;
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
  await log(r, c.purpose, model, usage ?? { prompt_tokens: 0, completion_tokens: Math.ceil(chars / 4) }, Date.now() - started, true, c.topicId);
}
