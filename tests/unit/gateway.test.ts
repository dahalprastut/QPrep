import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { z } from "zod";

/** Exercises the real-provider code path against a fake OpenAI-compatible server on localhost (no paid API). */
let server: http.Server;
let port = 0;
const seen: { body: Record<string, unknown>; auth: string | undefined }[] = [];
let mode: "ok" | "bad-then-ok" | "always-bad" | "stream" = "ok";
let calls = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      calls++;
      const body = JSON.parse(raw);
      seen.push({ body, auth: req.headers.authorization });
      if (body.stream) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        for (const piece of ["Hello", " there", "!"]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 3 } })}\n\n`);
        res.end("data: [DONE]\n\n");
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
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  const { db } = await import("@/server/db");
  await db.llmCall.deleteMany({ where: { model: { startsWith: "fake-" } } });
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
});
