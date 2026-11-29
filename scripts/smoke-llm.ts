/** Owner-run check that the real model is reachable. Three tiny calls. Requires LLM_SMOKE_CONFIRM=yes. */
import { existsSync } from "node:fs";
for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f); // .env.local wins: already-set variables are kept
import { db } from "../src/server/db";
import { withLocalDb } from "../src/server/local-postgres";
import { callJson, isMock, spendSummary } from "../src/server/llm/gateway";
import { extractConceptsPrompt, questionsPrompt, verifyPrompt } from "../src/server/llm/prompts";
import { DEMO_BOOK } from "../src/server/llm/demo";

async function main() {
  const stopDb = await withLocalDb();
  try {
    await smoke();
  } finally {
    await stopDb();
  }
}

async function smoke() {
  if (process.env.LLM_SMOKE_CONFIRM !== "yes") throw new Error("Set LLM_SMOKE_CONFIRM=yes to run this (it calls the real model and costs a fraction of a cent).");
  if (isMock()) throw new Error("LLM_PROVIDER is not openai_compatible. Configure .env.local first.");
  const text = DEMO_BOOK.split("## The Complement Rule")[1].split("# Chapter 2")[0].trim();
  const chunks = [{ id: "c1", text, section: "The Complement Rule" }];
  const before = await spendSummary();
  const ex = await callJson(extractConceptsPrompt({ chapterTitle: "Foundations of Chance", chunks, goal: "Learn probability", focusAreas: [], earlier: [], maxConcepts: 2, topicId: undefined as unknown as string }));
  console.log("concepts:", ex.concepts.map((c) => c.name).join(" | "));
  const c = ex.concepts[0];
  const qs = await callJson({ ...questionsPrompt({ concept: { key: c.key, name: c.name, summary: c.summary, misconceptions: c.commonMisconceptions }, chunks, others: [], vocab: [], n: 2, topicId: undefined as unknown as string, strict: true }), maxTokens: 900 });
  console.log("question:", qs.questions[0].stem, "→", qs.questions[0].options[qs.questions[0].correctIndex].text);
  const v = await callJson(verifyPrompt({ stem: qs.questions[0].stem, options: qs.questions[0].options.map((o) => o.text), chunks, topicId: undefined as unknown as string }));
  console.log("verified:", v.answerable && v.answerIndex === qs.questions[0].correctIndex);
  const after = await spendSummary();
  console.log(`cost of this check: $${(after.spent - before.spent).toFixed(5)} (${after.calls - before.calls} calls). Total spent: $${after.spent.toFixed(4)} of $${after.budget}`);
}
main().catch((e) => { console.error(String(e.message ?? e)); process.exit(1); }).finally(() => db.$disconnect());
