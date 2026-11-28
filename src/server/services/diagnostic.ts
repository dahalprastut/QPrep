import type { Topic, User, Question } from "@prisma/client";
import { db, j } from "../db";
import { nowFor, todayFor } from "../clock";
import { initState, pickNext, applyAnswer, shouldStop, evidence, buildResult, type DConcept, type DState, type DiagnosticResult } from "../engine/diagnostic";
import { classifyError } from "../engine/mastery";
import { schedule, retainGoalOf, maxIntervalFor } from "../engine/srs";
import { plan, type Estimate } from "../engine/planner";
import { XP } from "../engine/gamification";
import { callJson } from "../llm/gateway";
import { diagnosticNarrativePrompt } from "../llm/prompts";
import { plannerInput, whatIf, refreshLocks, recomputePlan, makeQuests, daysToDeadline } from "./plan";
import { awardXp, grantBadge } from "./game";

export type QuestionView = { id: string; stem: string; options: { id: string; text: string }[]; conceptName: string; difficulty: number };
export const viewOf = (q: Question, conceptName: string): QuestionView => ({ id: q.id, stem: q.stem, options: j<{ id: string; text: string }[]>(q.optionsJson, []).map((o) => ({ id: o.id, text: o.text })), conceptName, difficulty: q.difficulty });

async function dConcepts(topicId: string): Promise<DConcept[]> {
  const concepts = await db.concept.findMany({ where: { topicId }, include: { questions: { where: { retired: false }, select: { difficulty: true } } }, orderBy: { ordinal: "asc" } });
  return concepts.map((c) => ({ id: c.id, name: c.name, milestoneId: c.milestoneId, ordinal: c.ordinal, prereqIds: j<string[]>(c.prereqIdsJson, []), isFocus: c.isFocus, isCore: c.isCore, difficulties: [...new Set(c.questions.map((q) => q.difficulty))] }));
}

async function chooseQuestion(conceptId: string, difficulty: number, asked: string[]) {
  const qs = await db.question.findMany({ where: { conceptId, retired: false } });
  const fresh = qs.filter((q) => !asked.includes(q.id));
  return [...(fresh.length ? fresh : qs)].sort((a, b) => Math.abs(a.difficulty - difficulty) - Math.abs(b.difficulty - difficulty) || a.timesShown - b.timesShown)[0];
}

export async function startDiagnostic(topic: Topic, user: User) {
  const existing = await db.diagnostic.findFirst({ where: { topicId: topic.id, status: "IN_PROGRESS" } });
  if (existing) return existing;
  const concepts = await dConcepts(topic.id);
  const state = initState(concepts);
  const next = pickNext(state, concepts)!;
  const q = await chooseQuestion(next.conceptId, next.difficulty, []);
  await db.topic.update({ where: { id: topic.id }, data: { status: "DIAGNOSING" } });
  return db.diagnostic.create({ data: { topicId: topic.id, stateJson: JSON.stringify(state), currentQuestionId: q.id, currentConceptId: next.conceptId, startedAt: nowFor(user) } });
}

export async function diagnosticView(topicId: string) {
  const d = await db.diagnostic.findFirst({ where: { topicId, status: "IN_PROGRESS" } });
  if (!d || !d.currentQuestionId) return null;
  const q = await db.question.findUniqueOrThrow({ where: { id: d.currentQuestionId }, include: { concept: true } });
  const concepts = await dConcepts(topicId);
  const state = j<DState>(d.stateJson, initState(concepts));
  return { id: d.id, asked: d.askedCount, evidence: evidence(state, concepts), question: viewOf(q, q.concept.name) };
}

export type DiagnosticReport = DiagnosticResult & { headline: string; summary: string; objectives: string[]; studyFirst: string[]; estimate: Estimate };

export async function answerDiagnostic(topic: Topic, user: User, a: { questionId: string; optionId: string | null; idk: boolean; confidence: number | null; latencyMs: number }): Promise<{ done: boolean }> {
  const d = await db.diagnostic.findFirst({ where: { topicId: topic.id, status: "IN_PROGRESS" } });
  if (!d || d.currentQuestionId !== a.questionId) return { done: !d };
  const q = await db.question.findUniqueOrThrow({ where: { id: a.questionId } });
  const concepts = await dConcepts(topic.id);
  let state = j<DState>(d.stateJson, initState(concepts));
  const correct = !a.idk && a.optionId === q.correctOptionId;
  const chosen = j<{ id: string; misconception?: string | null }[]>(q.optionsJson, []).find((o) => o.id === a.optionId);
  const errorType = correct ? null : classifyError({ idk: a.idk, confidence: a.confidence, distractorMisconception: chosen?.misconception, pKnownBefore: state.p[q.conceptId] });
  await db.attempt.create({ data: { userId: user.id, topicId: topic.id, conceptId: q.conceptId, questionId: q.id, context: "DIAGNOSTIC", contextId: d.id, selectedOptionId: a.optionId, idk: a.idk, confidence: a.confidence, correct, errorType, latencyMs: a.latencyMs, createdAt: nowFor(user) } });
  await db.question.update({ where: { id: q.id }, data: { timesShown: { increment: 1 }, timesCorrect: { increment: correct ? 1 : 0 }, lastShownAt: nowFor(user) } });
  state = applyAnswer(state, concepts, { conceptId: q.conceptId, questionId: q.id, difficulty: q.difficulty, correct, idk: a.idk, confidence: a.confidence, errorType, misconception: errorType === "MISCONCEPTION" ? (chosen?.misconception ?? null) : null });
  if (shouldStop(state, concepts)) {
    await db.diagnostic.update({ where: { id: d.id }, data: { stateJson: JSON.stringify(state), askedCount: state.asked, currentQuestionId: null, currentConceptId: null } });
    await finishDiagnostic(topic, user, d.id, state, concepts);
    return { done: true };
  }
  const next = pickNext(state, concepts)!;
  const nq = await chooseQuestion(next.conceptId, next.difficulty, state.askedQuestionIds);
  await db.diagnostic.update({ where: { id: d.id }, data: { stateJson: JSON.stringify(state), askedCount: state.asked, currentQuestionId: nq.id, currentConceptId: next.conceptId } });
  return { done: false };
}

async function finishDiagnostic(topic: Topic, user: User, diagId: string, state: DState, concepts: DConcept[]) {
  const now = nowFor(user);
  const result = buildResult(state, concepts);
  const dtd = daysToDeadline(topic, todayFor(user));
  let k = 0;
  for (const c of result.concepts) {
    const pr = state.probes[c.id];
    const known = c.diagnosed === "KNOWN" && !!pr && pr.correct > 0 && c.p >= 0.85;
    if (known) {
      // Already known: skip teaching, but confirm with a couple of spaced reviews.
      // These were not learned today, so they skip the next-day review and are spread over the coming days.
      const card = schedule(null, 4, now, dtd, retainGoalOf(topic.retainGoal));
      const due = new Date(now.getTime() + Math.min(maxIntervalFor(dtd, retainGoalOf(topic.retainGoal), 2), 2 + (k++ % 4)) * 86400000);
      await db.concept.update({ where: { id: c.id }, data: { pKnown: c.p, diagnosed: c.diagnosed, misconceptionsJson: JSON.stringify(c.misconceptions), status: "REVIEWING", remainingFraction: 0, learnedAt: now, due, stability: card.stability, fsrsDifficulty: card.difficulty, scheduledDays: card.scheduledDays, reps: 2, lapses: 0, fsrsState: card.state, learningSteps: card.learningSteps, lastReview: now } });
    } else {
      await db.concept.update({ where: { id: c.id }, data: { pKnown: c.p, diagnosed: c.diagnosed, misconceptionsJson: JSON.stringify(c.misconceptions), status: "LOCKED", remainingFraction: 1 } });
    }
  }
  await refreshLocks(topic.id);
  const input = await plannerInput(topic, user);
  const firstLearn = plan(input).tasks.filter((t) => t.type === "LEARN").map((t) => t.conceptIds[0]);
  const studyFirst = [...new Set(firstLearn)].slice(0, 3).map((id) => concepts.find((c) => c.id === id)!.name);
  const est = await whatIf(topic, user, {});
  const spec = diagnosticNarrativePrompt({ topic: topic.title, level: result.level, asked: result.asked, correct: result.correct, strengths: result.strengths, gaps: result.gaps, misconceptions: result.misconceptions, missing: result.missing, studyFirst, topicId: topic.id });
  const narrative = await callJson(spec).catch(() => spec.mock());
  const report: DiagnosticReport = { ...result, ...(await narrative), studyFirst, estimate: est };
  await db.diagnostic.update({ where: { id: diagId }, data: { status: "COMPLETED", completedAt: now, reportJson: JSON.stringify(report) } });
  await db.topic.update({ where: { id: topic.id }, data: { status: "AWAITING_CONFIRMATION", ability: state.ability } });
  await awardXp(user, topic.id, XP.DIAGNOSTIC, "DIAGNOSTIC");
  await grantBadge(user, "first-steps");
}

export async function latestReport(topicId: string): Promise<DiagnosticReport | null> {
  const d = await db.diagnostic.findFirst({ where: { topicId, status: "COMPLETED" }, orderBy: { completedAt: "desc" } });
  return d?.reportJson ? j<DiagnosticReport | null>(d.reportJson, null) : null;
}

export async function acceptPlan(topic: Topic, user: User, o: { deadline: string | null; dailyMinutes?: number; scope: string }) {
  const today = todayFor(user);
  let availability = j<number[]>(topic.availabilityJson, [30, 30, 30, 30, 30, 30, 30]);
  if (o.dailyMinutes) availability = availability.map((m) => (m > 0 ? o.dailyMinutes! : 0));
  const report = await latestReport(topic.id);
  const welcome = report ? `You're starting at **${report.level}** — a starting point, not a verdict. ${report.studyFirst.length ? `First up: **${report.studyFirst[0]}**.` : ""} Show up for your short daily quest and the spacing does the rest. You are fully capable of this.` : null;
  await db.topic.update({ where: { id: topic.id }, data: { status: "ACTIVE", deadline: o.deadline, scope: o.scope, availabilityJson: JSON.stringify(availability), startDate: today, welcome } });
  await recomputePlan(topic.id);
  await db.dailyQuest.deleteMany({ where: { userId: user.id, date: today, done: false, progress: 0 } });
  await makeQuests(user);
}
