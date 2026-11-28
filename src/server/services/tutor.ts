import type { Topic, User, Question, Concept, TutorSession } from "@prisma/client";
import { db, j } from "../db";
import { nowFor } from "../clock";
import { streamChat, callJson, aiStatus } from "../llm/gateway";
import { tutorSystem, tutorAssessPrompt, type TutorAssessment } from "../llm/prompts";
import { keyTerms, sentences, type ChunkIn } from "../llm/mock";
import { studyEvidence } from "../engine/mastery";
import { XP } from "../engine/gamification";
import { conceptChunks } from "./learn";
import { awardXp, bumpQuest, grantBadge } from "./game";

export type TutorMsg = { role: "user" | "assistant"; content: string; hint?: number };
type MockState = { qIds: string[]; idx: number; tries: number; successes: number; attempts: number; started: boolean };

export function resolveStyle(topic: Pick<Topic, "tutorStyle" | "detectedStyle">, concept: Pick<Concept, "kind">): "SOCRATIC" | "WORKED_EXAMPLE" {
  if (topic.tutorStyle === "SOCRATIC" || topic.tutorStyle === "WORKED_EXAMPLE") return topic.tutorStyle;
  if (concept.kind === "PROCEDURAL") return "WORKED_EXAMPLE";
  if (concept.kind === "REASONING") return "SOCRATIC";
  return topic.detectedStyle === "WORKED_EXAMPLE" ? "WORKED_EXAMPLE" : "SOCRATIC";
}

export async function startTutor(topic: Topic, user: User, conceptId: string, taskId: string | null, style?: string): Promise<TutorSession> {
  const concept = await db.concept.findFirstOrThrow({ where: { id: conceptId, topicId: topic.id } });
  const active = await db.tutorSession.findFirst({ where: { topicId: topic.id, conceptId, status: "ACTIVE" }, orderBy: { createdAt: "desc" } });
  if (active && (!style || style === active.style)) return active;
  if (active) await db.tutorSession.update({ where: { id: active.id }, data: { status: "CLOSED" } });
  return db.tutorSession.create({ data: { topicId: topic.id, conceptId, taskId, style: style === "SOCRATIC" || style === "WORKED_EXAMPLE" ? style : resolveStyle(topic, concept), fadingLevel: concept.fadingLevel, createdAt: nowFor(user) } });
}

/** Keyword retrieval: the concept's own passages first, then the best-matching passages for the learner's message. */
async function retrieve(topic: Topic, concept: Concept, query: string): Promise<ChunkIn[]> {
  const own = await conceptChunks(concept);
  const terms = keyTerms(query, 8);
  let extra: typeof own = [];
  if (terms.length) {
    const all = await db.chunk.findMany({ where: { topicId: topic.id, id: { notIn: own.map((c) => c.id) } } });
    extra = all.map((c) => ({ c, s: terms.filter((t) => c.text.toLowerCase().includes(t)).length })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, 2).map((x) => x.c);
  }
  return [...own, ...extra].map((r) => ({ id: r.id, text: r.text, section: r.section, pages: r.pageStart ? String(r.pageStart) : null }));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9/.%\s-]/g, " ").replace(/\s+/g, " ").trim();
function matches(answer: string, q: Question): boolean {
  const opts = j<{ id: string; text: string }[]>(q.optionsJson, []);
  const correct = opts.find((o) => o.id === q.correctOptionId)!;
  const a = norm(answer);
  const c = norm(correct.text);
  if (!a) return false;
  const letter = a.match(/^(?:option\s+)?([a-d])\b/);
  if (letter && a.length <= 10) return letter[1] === q.correctOptionId;
  if (a.includes(c) || (c.includes(a) && a.length >= Math.min(4, c.length))) return true;
  const nums = (s: string): string[] => s.match(/\d+(?:[./]\d+)?%?/g) ?? [];
  if (nums(c).length && nums(c).every((n) => nums(a).includes(n))) return !opts.some((o) => o.id !== q.correctOptionId && nums(norm(o.text)).length && nums(norm(o.text)).every((n) => nums(a).includes(n)) && norm(o.text).length > c.length);
  const cw = keyTerms(c, 12);
  if (cw.length >= 2) return cw.filter((w) => a.includes(w)).length / cw.length >= 0.6;
  return false;
}
const optionList = (q: Question) => j<{ id: string; text: string }[]>(q.optionsJson, []).map((o) => `- **${o.id.toUpperCase()}.** ${o.text}`).join("\n");
const correctText = (q: Question) => j<{ id: string; text: string }[]>(q.optionsJson, []).find((o) => o.id === q.correctOptionId)!.text;

/** Scripted offline tutor: follows the same pedagogy (problem first, hint ladder, worked example → faded practice). */
async function mockReply(session: TutorSession, concept: Concept, userMsg: string | null, hint: number | null): Promise<{ text: string; state: MockState }> {
  const st: MockState = { qIds: [], idx: 0, tries: 0, successes: 0, attempts: 0, started: false, ...j<Partial<MockState>>(session.mockStateJson, {}) };
  if (!st.qIds.length) {
    let qs = await db.question.findMany({ where: { conceptId: concept.id, retired: false }, orderBy: [{ difficulty: "asc" }, { timesShown: "asc" }] });
    const meaty = qs.filter((q) => q.difficulty >= 2); // worked examples need a real problem, not a definition
    if (session.style === "WORKED_EXAMPLE" && meaty.length >= 2) qs = meaty;
    st.qIds = [qs[0], qs[Math.floor(qs.length / 2)], qs[qs.length - 1]].filter(Boolean).map((q) => q.id).filter((id, i, a) => a.indexOf(id) === i);
  }
  const qs = await db.question.findMany({ where: { id: { in: st.qIds } } });
  const q = (i: number) => qs.find((x) => x.id === st.qIds[i]);
  const cur = q(st.idx);
  const first = sentences(concept.summary)[0] ?? concept.summary;
  const done = `That covers the heart of **${concept.name}**. When you're ready, press **Wrap up** — I'll save a summary to your notebook, and the quick quiz will lock it in.`;
  if (!st.started) {
    st.started = true;
    if (session.style === "WORKED_EXAMPLE" && session.fadingLevel === 0 && qs.length >= 2) {
      const w = q(0)!;
      st.idx = 1;
      return {
        state: st,
        text: `Let's start with a fully worked example.\n\n**Problem.** ${w.stem}\n\n**Step 1 — What is being asked?** Read it slowly and name the idea involved: this is about *${concept.name}*.\n\n**Step 2 — The key idea.** ${concept.summary}\n\n**Step 3 — Apply it.** ${w.explanation}\n\n**Answer:** ${correctText(w)}\n\n---\nNow your turn. I've set it up for you:\n\n**Problem.** ${q(1)!.stem}\n\nThe same idea applies: ${first} What do you get, and how did you get there?`,
      };
    }
    return { state: st, text: `No lecture — let's reason through a problem together.\n\n${cur?.stem ?? `In your own words, what is **${concept.name}**?`}\n\nWhat's your thinking, and *why*? A rough first attempt is perfect.` };
  }
  if (!cur) return { state: st, text: done };
  if (hint) {
    const opts = j<{ id: string; text: string }[]>(cur.optionsJson, []);
    const wrong = opts.find((o) => o.id !== cur.correctOptionId)!;
    const texts = [
      `**Hint 1 — strategy.** Before calculating anything, restate the question in your own words. Which idea from *${concept.name}* is it really testing?`,
      `**Hint 2 — the relevant idea.** ${concept.summary}`,
      `**Hint 3 — the next step.** It comes down to one of these two:\n- ${[correctText(cur), wrong.text].sort().join("\n- ")}\n\nWhich one fits, and why?`,
      `**Hint 4 — the step revealed.** The answer is **${correctText(cur)}**. ${cur.explanation}\n\nSay back in your own words why that is right, then we'll try the next one.`,
    ];
    return { state: st, text: texts[Math.min(4, Math.max(1, hint)) - 1] };
  }
  st.attempts++;
  const ok = matches(userMsg ?? "", cur);
  const next = q(st.idx + 1);
  if (ok) {
    st.successes++;
    st.idx++;
    st.tries = 0;
    return { state: st, text: `Yes — and your reasoning is what matters here. ${cur.explanation}\n\n${next ? `Let me push a little further.\n\n${next.stem}\n\nTake your time and talk me through it.` : done}` };
  }
  st.tries++;
  if (st.tries === 1) return { state: st, text: `Interesting — what makes you say that? Let's test the assumption behind it.\n\nHere's something to weigh it against: *${first}*\n\nDoes your answer still hold? Have another go (or tap **Hint**).` };
  if (st.tries === 2) return { state: st, text: `You're working at it, which is exactly right. Let's narrow it down — which of these fits best, and why?\n\n${optionList(cur)}` };
  st.idx++;
  st.tries = 0;
  return { state: st, text: `Not yet — and that's fine; this is precisely the kind of thing worth catching now. The answer is **${correctText(cur)}**. ${cur.explanation}\n\n${next ? `Let's try a fresh one with that in mind.\n\n${next.stem}` : done}` };
}

/** One tutor turn. Streams the reply and saves the exchange. */
export async function* tutorTurn(topic: Topic, user: User, sessionId: string, input: { content?: string; hint?: boolean }): AsyncGenerator<string> {
  const session = await db.tutorSession.findFirst({ where: { id: sessionId, topicId: topic.id } });
  if (!session || session.status !== "ACTIVE") return;
  const concept = await db.concept.findUniqueOrThrow({ where: { id: session.conceptId } });
  const messages = j<TutorMsg[]>(session.messagesJson, []);
  const start = messages.length === 0;
  let hintLevel = session.hintLevel;
  let userText = (input.content ?? "").slice(0, 2000).trim();
  if (input.hint) {
    hintLevel = Math.min(4, hintLevel + 1);
    userText = `[HINT level=${hintLevel}]`;
    messages.push({ role: "user", content: "💡 Hint, please", hint: hintLevel });
  } else if (!start) {
    if (!userText) return;
    hintLevel = 0;
    messages.push({ role: "user", content: userText });
  }
  let full = "";
  let mockState: MockState | null = null;
  if ((await aiStatus(user.id)).mode === "mock") {
    const r = await mockReply(session, concept, start ? null : userText, input.hint ? hintLevel : null);
    mockState = r.state;
    for await (const piece of streamChat({ purpose: "TUTOR", system: "", messages: [], forceMock: true, mock: () => r.text })) {
      full += piece;
      yield piece;
    }
  } else {
    const chunks = await retrieve(topic, concept, userText);
    const system = tutorSystem({ mode: session.style as "SOCRATIC" | "WORKED_EXAMPLE", fadingLevel: session.fadingLevel, concept, pKnown: concept.pKnown, misconceptions: [...j<string[]>(concept.commonMisconceptionsJson, []), ...j<string[]>(concept.misconceptionsJson, [])], strict: topic.sourceMode !== "OPEN", chunks });
    const history = messages.slice(-12).map((m) => ({ role: m.role, content: m.hint ? `[HINT level=${m.hint}]` : m.content }));
    for await (const piece of streamChat({ purpose: "TUTOR", topicId: topic.id, system, messages: start ? [{ role: "user", content: "[START] Begin the session now." }] : history, mock: () => "" })) {
      full += piece;
      yield piece;
    }
  }
  messages.push({ role: "assistant", content: full });
  await db.tutorSession.update({ where: { id: session.id }, data: { messagesJson: JSON.stringify(messages), hintLevel, hintsUsed: { increment: input.hint ? 1 : 0 }, ...(mockState ? { mockStateJson: JSON.stringify(mockState) } : {}) } });
}

/** Close the session: assess it, feed the evidence to the engine, save a summary to the notebook. */
export async function wrapUpTutor(topic: Topic, user: User, sessionId: string): Promise<TutorAssessment | null> {
  const session = await db.tutorSession.findFirst({ where: { id: sessionId, topicId: topic.id } });
  if (!session) return null;
  if (session.status !== "ACTIVE") return j<TutorAssessment | null>(session.assessmentJson, null);
  const concept = await db.concept.findUniqueOrThrow({ where: { id: session.conceptId } });
  const messages = j<TutorMsg[]>(session.messagesJson, []);
  const turns = messages.filter((m) => m.role === "user" && !m.hint).length;
  const ms: MockState = { qIds: [], idx: 0, tries: 0, successes: 0, attempts: 0, started: false, ...j<Partial<MockState>>(session.mockStateJson, {}) };
  const highHints = messages.filter((m) => (m.hint ?? 0) >= 3).length;
  const mock: TutorAssessment = {
    coverage: ms.qIds.length ? Math.min(1, ms.idx / ms.qIds.length) : Math.min(1, turns / 4),
    understanding: ms.attempts ? ms.successes / ms.attempts : 0.4,
    independentSuccesses: Math.max(0, ms.successes - highHints),
    misconceptions: [],
    summary: `**${concept.name}** — ${session.style === "SOCRATIC" ? "Socratic" : "worked-example"} session.\n\n- Worked through ${Math.max(ms.idx, 1)} ${ms.idx === 1 ? "problem" : "problems"}; ${ms.successes} solved${session.hintsUsed ? `, ${session.hintsUsed} ${session.hintsUsed === 1 ? "hint" : "hints"} used` : " without hints"}.\n- Core idea: ${concept.summary}\n- Next: take the quick quiz to lock it in.`,
  };
  const a = turns === 0 ? { ...mock, coverage: 0, understanding: 0, summary: "" } : await callJson(tutorAssessPrompt({ concept: concept.name, transcript: messages.map((m) => `${m.role === "user" ? "Learner" : "Tutor"}: ${m.content}`).join("\n\n"), topicId: topic.id, mock })).catch(() => mock);
  const now = nowFor(user);
  let fading = concept.fadingLevel;
  if (a.independentSuccesses >= 2 && highHints === 0) fading = Math.min(3, fading + 1);
  else if (highHints >= 2) fading = Math.max(0, fading - 1);
  const mis = [...new Set([...j<string[]>(concept.misconceptionsJson, []), ...a.misconceptions])].slice(-6);
  await db.concept.update({ where: { id: concept.id }, data: { pKnown: studyEvidence(concept.pKnown, a.coverage, 1 + Math.round(a.understanding * 4)), fadingLevel: fading, misconceptionsJson: JSON.stringify(mis) } });
  await db.tutorSession.update({ where: { id: session.id }, data: { status: "DONE", summary: a.summary, assessmentJson: JSON.stringify(a) } });
  if (turns > 0) {
    if (a.summary) await db.note.create({ data: { topicId: topic.id, conceptId: concept.id, kind: "TUTOR_SUMMARY", title: `Tutor session: ${concept.name}`, body: a.summary, createdAt: now } });
    await awardXp(user, topic.id, XP.TUTOR, "TUTOR");
    await bumpQuest(user, "TUTOR", 1);
    const n = await db.tutorSession.count({ where: { topic: { userId: user.id }, status: "DONE" } });
    if (n >= 3) await grantBadge(user, "deep-diver");
  }
  return a;
}
