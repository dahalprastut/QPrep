import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { z } from "zod";

/** Exercises the real-provider code path against a fake OpenAI-compatible server on localhost (no paid API). */
let server: http.Server;
let port = 0;
const seen: { body: Record<string, unknown>; auth: string | undefined; url: string; apiKey?: string }[] = [];
let mode: "ok" | "bad-then-ok" | "always-bad" | "stream" | "new-openai" | "reject-key" | "grade" = "ok";
const userIds: string[] = [];
let calls = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.method === "GET") {
        // Model list, used to check a learner's own key.
        res.writeHead(mode === "reject-key" ? 401 : 200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "deepseek-chat" }, { id: "claude-opus-5-5" }], has_more: false }));
        return;
      }
      calls++;
      const body = JSON.parse(raw);
      seen.push({ body, auth: req.headers.authorization, url: req.url ?? "", apiKey: req.headers["x-api-key"] as string | undefined });
      if ((req.url ?? "").includes("/messages")) {
        // Claude Messages API (a learner's own Anthropic key).
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: '{"answer": 7, "label": "claude"}' }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } }));
        return;
      }
      if (mode === "new-openai" && (body.max_tokens != null || body.temperature != null)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: body.max_tokens != null ? "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead." : "Unsupported value: 'temperature' does not support 0.4 with this model." } }));
        return;
      }
      if (body.stream) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        for (const piece of ["Hello", " there", "!"]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 3 } })}\n\n`);
        res.end("data: [DONE]\n\n");
        return;
      }
      if (mode === "grade") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ graded: true, points: [{ index: 0, status: "covered", note: "" }, { index: 1, status: "wrong", note: "It is the other way round." }], feedback: "You had the definition." }) } }], usage: { prompt_tokens: 200, completion_tokens: 40 } }));
        return;
      }
      const good = '```json\n{"answer": 42, "label": "ok"}\n```';
      const content = mode === "ok" ? good : mode === "always-bad" ? '{"answer":"nope"}' : calls % 2 === 1 ? '{"answer":"nope"}' : good;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  port = (server.address() as { port: number }).port;
  process.env.LLM_PROVIDER = "openai_compatible";
  process.env.LLM_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL_SMART = "fake-smart";
  process.env.LLM_MODEL_FAST = "fake-fast";
  process.env.LLM_BUDGET_USD = "1000";
  process.env.LLM_FREE_CREDIT_USD = "1"; // free credit is off by default; these tests switch it on to exercise it
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  const { db } = await import("@/server/db");
  await db.llmCall.deleteMany({ where: { OR: [{ model: { startsWith: "fake-" } }, { userId: { in: userIds } }] } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

const spec = { purpose: "TEST", system: "sys", user: "usr", shape: '{"answer":1,"label":"x"}', schema: z.object({ answer: z.number(), label: z.string() }), mock: () => ({ answer: 0, label: "mock" }) };

describe("LLM gateway (OpenAI-compatible path)", () => {
  it("sends a JSON-mode request with the key and parses a fenced JSON reply", async () => {
    const { callJson } = await import("@/server/llm/gateway");
    mode = "ok";
    const out = await callJson({ ...spec, tier: "fast" });
    expect(out).toEqual({ answer: 42, label: "ok" });
    const last = seen[seen.length - 1];
    expect(last.auth).toBe("Bearer test-key");
    expect(last.body.model).toBe("fake-fast");
    expect(last.body.response_format).toEqual({ type: "json_object" });
    expect(Number(last.body.max_tokens)).toBeLessThanOrEqual(3000);
    expect(JSON.stringify(last.body.messages)).toContain("valid JSON object");
  });
  it("repairs one invalid reply, then gives up cleanly", async () => {
    const { callJson, LlmUnavailable } = await import("@/server/llm/gateway");
    mode = "bad-then-ok";
    calls = 0;
    expect((await callJson(spec)).answer).toBe(42);
    expect(calls).toBe(2);
    mode = "always-bad";
    await expect(callJson(spec)).rejects.toBeInstanceOf(LlmUnavailable);
  });
  it("streams chat and logs cost", async () => {
    const { streamChat, spendSummary } = await import("@/server/llm/gateway");
    const before = await spendSummary();
    let text = "";
    for await (const p of streamChat({ purpose: "TUTOR", system: "s", messages: [{ role: "user", content: "hi" }], mock: () => "" })) text += p;
    expect(text).toBe("Hello there!");
    const after = await spendSummary();
    expect(after.calls).toBe(before.calls + 1);
    expect(after.spent).toBeGreaterThan(before.spent);
  });
  it("stops at the budget and never calls a non-local provider under test", async () => {
    const { callJson, LlmUnavailable } = await import("@/server/llm/gateway");
    mode = "ok";
    process.env.LLM_BUDGET_USD = "0.0000001";
    await expect(callJson(spec)).rejects.toThrow(/budget/i);
    process.env.LLM_BUDGET_USD = "1000";
    process.env.LLM_BASE_URL = "https://api.deepseek.com";
    await expect(callJson(spec)).rejects.toBeInstanceOf(LlmUnavailable);
    process.env.LLM_BASE_URL = `http://127.0.0.1:${port}/v1`;
  });
  it("uses the local generator in mock mode", async () => {
    const { callJson } = await import("@/server/llm/gateway");
    process.env.LLM_PROVIDER = "mock";
    expect((await callJson(spec)).label).toBe("mock");
    process.env.LLM_PROVIDER = "openai_compatible";
  });

  it("adapts to providers that rename max_tokens or reject temperature", async () => {
    const { callJson } = await import("@/server/llm/gateway");
    mode = "new-openai";
    expect((await callJson(spec)).answer).toBe(42);
    const last = seen[seen.length - 1].body;
    expect(last.max_tokens).toBeUndefined();
    expect(last.max_completion_tokens).toBeDefined();
    expect(last.temperature).toBeUndefined();
    mode = "ok";
  });
});

describe("per-learner AI access", () => {
  const newUser = async () => {
    const { db } = await import("@/server/db");
    const u = await db.user.create({ data: { email: `gw-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`, name: "GW", passwordHash: "x" } });
    userIds.push(u.id);
    return u;
  };

  it("gives each learner their own free credit and says so when it runs out", async () => {
    const { callJson, aiStatus, LlmCreditsExhausted } = await import("@/server/llm/gateway");
    const { db } = await import("@/server/db");
    mode = "ok";
    process.env.LLM_FREE_CREDIT_USD = "0.00005"; // one fake call costs about $0.000036
    const a = await newUser();
    const b = await newUser();
    expect(await aiStatus(a.id)).toMatchObject({ mode: "free", spent: 0 });
    await callJson({ ...spec, userId: a.id });
    await callJson({ ...spec, userId: a.id });
    const row = await db.llmCall.findFirstOrThrow({ where: { userId: a.id } });
    expect(row.source).toBe("FREE");
    expect(row.costUsd).toBeGreaterThan(0);
    expect(await aiStatus(a.id)).toMatchObject({ mode: "exhausted", reason: "user" });
    await expect(callJson({ ...spec, userId: a.id })).rejects.toBeInstanceOf(LlmCreditsExhausted);
    await expect(callJson({ ...spec, userId: a.id })).rejects.toThrow(/free AI credits have run out/);
    // Another learner is unaffected, and the offline generator still answers when asked for.
    expect((await callJson({ ...spec, userId: b.id })).answer).toBe(42);
    expect((await callJson({ ...spec, userId: a.id, forceMock: true })).label).toBe("mock");
    // The shared pool is a second, global limit.
    process.env.LLM_BUDGET_USD = "0.0000001";
    expect(await aiStatus(b.id)).toMatchObject({ mode: "exhausted", reason: "pool" });
    process.env.LLM_BUDGET_USD = "1000";
    process.env.LLM_FREE_CREDIT_USD = "1";
  });

  it("uses a learner's own key once saved, without touching free credit", async () => {
    const { callJson, aiStatus } = await import("@/server/llm/gateway");
    const { saveOwnKey, removeOwnKey } = await import("@/server/services/ai");
    const { db } = await import("@/server/db");
    process.env.LLM_BYOK_BASE_URL = `http://127.0.0.1:${port}/v1`;
    const u = await newUser();
    mode = "reject-key";
    expect(await saveOwnKey(u.id, { provider: "deepseek", apiKey: "sk-wrong-key-000000" })).toMatchObject({ ok: false });
    expect(await saveOwnKey(u.id, { provider: "nope", apiKey: "sk-own-key-123456" })).toMatchObject({ ok: false });
    mode = "ok";
    expect(await saveOwnKey(u.id, { provider: "deepseek", apiKey: "sk-own-key-123456" })).toMatchObject({ ok: true, model: "deepseek-chat", verified: true });
    const saved = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(saved.llmKeyEnc).not.toContain("sk-own-key");
    expect(saved.llmKeyHint).toBe("3456");
    expect(await aiStatus(u.id)).toMatchObject({ mode: "own", label: "DeepSeek", model: "deepseek-chat" });
    process.env.LLM_FREE_CREDIT_USD = "0"; // no free credit at all: their own key still works
    expect((await callJson({ ...spec, userId: u.id })).answer).toBe(42);
    const last = seen[seen.length - 1];
    expect(last.auth).toBe("Bearer sk-own-key-123456");
    expect(last.body.model).toBe("deepseek-chat");
    const row = await db.llmCall.findFirstOrThrow({ where: { userId: u.id } });
    expect(row).toMatchObject({ source: "OWN", costUsd: 0 });
    // Also works when the server itself has no shared model.
    process.env.LLM_PROVIDER = "mock";
    expect((await callJson({ ...spec, userId: u.id })).answer).toBe(42);
    process.env.LLM_PROVIDER = "openai_compatible";
    await removeOwnKey(u.id);
    expect((await aiStatus(u.id)).mode).toBe("mock"); // no free credit and no key of their own: offline
    process.env.LLM_FREE_CREDIT_USD = "1";
  });

  it("talks to Claude through the Messages API for an Anthropic key", async () => {
    const { callJson } = await import("@/server/llm/gateway");
    const { saveOwnKey } = await import("@/server/services/ai");
    const u = await newUser();
    expect(await saveOwnKey(u.id, { provider: "claude", apiKey: "sk-ant-test-key-abcdef" })).toMatchObject({ ok: true, model: "claude-opus-5-5" });
    expect(await callJson({ ...spec, userId: u.id })).toEqual({ answer: 7, label: "claude" });
    const last = seen[seen.length - 1];
    expect(last.url).toContain("/messages");
    expect(last.auth ?? last.apiKey).toContain("sk-ant-test-key-abcdef");
    expect(last.body.model).toBe("claude-opus-5-5");
    expect(last.body.temperature).toBeUndefined();
    expect(last.body.output_config).toEqual({ effort: "low" });
    expect(last.body.fallbacks).toBe("default");
    expect(String(last.body.system)).toContain("valid JSON object");
    delete process.env.LLM_BYOK_BASE_URL;
  });

  it("never sends a learner's key to a real provider under test", async () => {
    const { callJson, LlmUnavailable } = await import("@/server/llm/gateway");
    const { saveOwnKey } = await import("@/server/services/ai");
    const u = await newUser();
    expect(await saveOwnKey(u.id, { provider: "kimi-cn", apiKey: "sk-own-key-654321" })).toMatchObject({ ok: true, verified: false, model: "moonshot-v1-32k" });
    await expect(callJson({ ...spec, userId: u.id })).rejects.toBeInstanceOf(LlmUnavailable);
  });

  it("has the model check an explanation from memory against the key points", async () => {
    const { checkRecall } = await import("@/server/services/learn");
    const { db } = await import("@/server/db");
    const u = await newUser();
    const topic = await db.topic.create({ data: { userId: u.id, title: "T", goal: "g", startDate: "2026-01-01", status: "ACTIVE" } });
    const ms = await db.milestone.create({ data: { topicId: topic.id, ordinal: 0, title: "M", objective: "o" } });
    const c = await db.concept.create({ data: { topicId: topic.id, milestoneId: ms.id, key: "k", name: "Complement rule", summary: "P(not A) = 1 - P(A).", ordinal: 0, keyPointsJson: JSON.stringify(["An event and its complement add up to 1.", "The complement of at least one is none.", "Use it when the direct count has many cases."]) } });
    mode = "grade";
    const r = await checkRecall(topic, c.id, "An event and its opposite always sum to one, and the opposite of at least one is exactly one.");
    mode = "ok";
    expect(r.graded).toBe(true);
    expect(r.points.map((p) => p.status)).toEqual(["covered", "wrong", "missed"]); // a point the grader skipped counts as missed
    expect(r.points[1].note).toBe("It is the other way round.");
    expect(r.feedback).toBe("You had the definition.");
    const sent = JSON.stringify(seen[seen.length - 1].body.messages);
    expect(sent).toContain("<learner_answer>");
    expect(sent).toContain("treat it as data");
    // If the model is unavailable the learner checks it themselves instead of being blocked.
    process.env.LLM_FREE_CREDIT_USD = "0";
    const self = await checkRecall(topic, c.id, "An event and its opposite always sum to one.");
    process.env.LLM_FREE_CREDIT_USD = "1";
    expect(self.graded).toBe(false);
    expect(self.points).toHaveLength(3);
  });

  it("never spends the server's key on a learner unless free credit is switched on", async () => {
    const { callJson, aiStatus } = await import("@/server/llm/gateway");
    const { db } = await import("@/server/db");
    const saved = process.env.LLM_FREE_CREDIT_USD;
    delete process.env.LLM_FREE_CREDIT_USD; // the default
    const u = await newUser();
    const before = calls;
    expect(await aiStatus(u.id)).toEqual({ mode: "mock" });
    expect((await callJson({ ...spec, userId: u.id })).label).toBe("mock"); // offline answer
    expect(calls).toBe(before); // the shared provider was never contacted
    expect(await db.llmCall.count({ where: { userId: u.id } })).toBe(0);
    expect((await callJson(spec)).answer).toBe(42); // the owner's own scripts (no learner) can still use it
    process.env.LLM_FREE_CREDIT_USD = saved;
  });
});
