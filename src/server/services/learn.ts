import type { Concept, Topic, User } from "@prisma/client";
import { db, j } from "../db";
import { nowFor, todayFor } from "../clock";
import { CFG, type Rating } from "../engine/config";
import { bktUpdate, classifyError, studyEvidence } from "../engine/mastery";
import { schedule, rateReview, ratePostLearn, rateRecall, isMastered, retainGoalOf, type Card } from "../engine/srs";
import { XP, levelInfo } from "../engine/gamification";
import { callJson } from "../llm/gateway";
import { feedbackPrompt, templateFeedback, guidePrompt, recallGradePrompt } from "../llm/prompts";
import { mockKeyPoints } from "../llm/mock";
import { localDate, relativeDay } from "@/lib/dates";
import { awardXp, grantBadge, recordActivity, bumpQuest } from "./game";
import { recomputePlan, progressOf, targetFor, provenGapFor, daysToDeadline, inScope, type PlanDiff } from "./plan";
import { viewOf, type QuestionView } from "./diagnostic";

type AttemptRec = { questionId: string; correct: boolean; confidence: number | null; idk: boolean; latencyMs: number };
/** mode "RECALL": this concept is reviewed by explaining it from memory instead of answering a question. */
type Item = { conceptId: string; name: string; attempts: AttemptRec[]; done: boolean; rating?: number; nextDue?: string; passed?: boolean; mode?: "RECALL"; recallScore?: number };
const RECALL = "RECALL"; // stands in for a question id while a recall card is on screen
export type RunState = {
  items: Item[];
  order: string[]; // concept queue; the first entry is asked next
  current: { conceptId: string; questionId: string } | null;
  boss?: { questions: { conceptId: string; questionId: string }[]; idx: number };
  xp: number;
  correct: number;
  answered: number;
  mastered: string[];
  badges: string[];
  progressBefore: number;
  levelBefore: number;
  minutes?: number;
};

export type RunResult = {
  kind: string;
  title: string;
  xp: number;
  levelBefore: number;
  levelAfter: number;
  streak: number;
  streakExtended: boolean;
  earnedFreeze: boolean;
  comeback: boolean;
  questsDone: string[];
  badges: string[];
  message: string;
  correct: number;
  answered: number;
  passed: boolean;
  items: { name: string; rating?: number; nextDue?: string; passed?: boolean }[];
  mastered: string[];
  progressBefore: number;
  progressAfter: number;
  plan: PlanDiff | null;
  topicCompleted: boolean;
};

const cardOf = (c: Concept): Card | null =>
  c.stability != null && c.due ? { due: c.due, stability: c.stability, difficulty: c.fsrsDifficulty ?? 5, scheduledDays: c.scheduledDays ?? 1, reps: c.reps, lapses: c.lapses, state: c.fsrsState, learningSteps: c.learningSteps, lastReview: c.lastReview } : null;
const cardData = (card: Card) => ({ due: card.due, stability: card.stability, fsrsDifficulty: card.difficulty, scheduledDays: card.scheduledDays, reps: card.reps, lapses: card.lapses, fsrsState: card.state, learningSteps: card.learningSteps, lastReview: card.lastReview });

async function baseState(topic: Topic, user: User, concepts: { id: string; name: string }[]): Promise<RunState> {
  const all = await db.concept.findMany({ where: { topicId: topic.id } });
  return { items: concepts.map((c) => ({ conceptId: c.id, name: c.name, attempts: [], done: false })), order: concepts.map((c) => c.id), current: null, xp: 0, correct: 0, answered: 0, mastered: [], badges: [], progressBefore: progressOf(topic, all).pct, levelBefore: levelInfo(user.xp).level };
}

// ── Starting work ──────────────────────────────────────────────────────────────
export async function startTask(topic: Topic, user: User, taskId: string): Promise<{ url: string }> {
  const task = await db.planTask.findFirst({ where: { id: taskId, topicId: topic.id } });
  if (!task || task.status === "DONE" || task.status === "MISSED") return { url: `/app/topics/${topic.id}` };
  const ids = j<string[]>(task.conceptIdsJson, []);
  const now = nowFor(user);
  if (task.type === "LEARN" || task.type === "RELEARN") {
    let s = await db.studySession.findFirst({ where: { taskId: task.id, status: { not: "DONE" } } });
    if (!s) s = await db.studySession.create({ data: { topicId: topic.id, taskId: task.id, conceptId: ids[0], startedAt: now } });
    await db.planTask.update({ where: { id: task.id }, data: { status: "IN_PROGRESS" } });
    await db.concept.updateMany({ where: { id: ids[0], status: "AVAILABLE" }, data: { status: "LEARNING" } });
    if (s.status === "REPORTED") {
      const run = await db.quizRun.findFirst({ where: { sessionId: s.id, status: "ACTIVE" } });
      if (run) return { url: `/app/topics/${topic.id}/quiz/${run.id}` };
    }
    return { url: `/app/topics/${topic.id}/study/${s.id}` };
  }
  const existing = await db.quizRun.findFirst({ where: { taskId: task.id, status: "ACTIVE" } });
  if (existing) return { url: `/app/topics/${topic.id}/quiz/${existing.id}` };
  await db.planTask.update({ where: { id: task.id }, data: { status: "IN_PROGRESS" } });
  const run = task.type === "MILESTONE_TEST" ? await createBossRun(topic, user, task.milestoneId!, task.id) : await createReviewRun(topic, user, ids, task.id);
  return { url: `/app/topics/${topic.id}/quiz/${run.id}` };
}

export async function createReviewRun(topic: Topic, user: User, conceptIds: string[], taskId: string | null) {
  const concepts = await db.concept.findMany({ where: { id: { in: conceptIds }, topicId: topic.id, stability: { not: null } }, include: { milestone: true } });
  // Interleave: avoid two neighbours from the same milestone where possible.
  const groups = new Map<string, typeof concepts>();
  for (const c of concepts) groups.set(c.milestoneId, [...(groups.get(c.milestoneId) ?? []), c]);
  const lists = [...groups.values()];
  let mixed: typeof concepts = [];
  while (lists.some((l) => l.length)) for (const l of lists) if (l.length) mixed.push(l.shift()!);
  // Vocabulary-like material is the exception: there, mixing hurts, so it stays in book order.
  if (!topic.interleave) mixed = [...concepts].sort((a, b) => a.milestone.ordinal - b.milestone.ordinal || a.ordinal - b.ordinal);
  const state = await baseState(topic, user, mixed);
  // Recall beats recognition: the best-established concept of the round is reviewed by explaining it from memory.
  const deep = [...concepts].filter((c) => c.reps - c.lapses >= CFG.recall.minRepsForReview).sort((a, b) => (b.stability ?? 0) - (a.stability ?? 0))[0];
  if (deep) state.items.find((i) => i.conceptId === deep.id)!.mode = "RECALL";
  return db.quizRun.create({ data: { topicId: topic.id, kind: "REVIEW", taskId, stateJson: JSON.stringify(state), createdAt: nowFor(user) } });
}

export async function createBossRun(topic: Topic, user: User, milestoneId: string, taskId: string | null) {
  const concepts = (await db.concept.findMany({ where: { milestoneId, topicId: topic.id }, include: { questions: { where: { retired: false } } }, orderBy: { ordinal: "asc" } })).filter((c) => inScope(topic, c));
  const per = Math.max(1, Math.min(CFG.quiz.boss.perConcept, Math.floor(CFG.quiz.boss.max / Math.max(1, concepts.length))));
  const rounds: { conceptId: string; questionId: string }[][] = Array.from({ length: per + 2 }, () => []);
  for (const c of concepts) {
    const qs = [...c.questions].sort((a, b) => b.difficulty - a.difficulty || (a.lastShownAt?.getTime() ?? 0) - (b.lastShownAt?.getTime() ?? 0));
    qs.slice(0, per + 2).forEach((q, i) => rounds[i].push({ conceptId: c.id, questionId: q.id }));
  }
  let questions = rounds.slice(0, per).flat();
  for (let i = per; questions.length < CFG.quiz.boss.min && i < rounds.length; i++) questions = [...questions, ...rounds[i]];
  questions = questions.slice(0, CFG.quiz.boss.max);
  const state = await baseState(topic, user, concepts);
  state.boss = { questions, idx: 0 };
  return db.quizRun.create({ data: { topicId: topic.id, kind: "BOSS", taskId, milestoneId, stateJson: JSON.stringify(state), createdAt: nowFor(user) } });
}

// ── Study report ───────────────────────────────────────────────────────────────
export async function submitReport(topic: Topic, user: User, sessionId: string, r: { minutes: number; coveragePct: number; difficulty: number; confidence: number; notes: string; recall?: { text: string; covered: number; total: number } }): Promise<{ url: string }> {
  const s = await db.studySession.findFirst({ where: { id: sessionId, topicId: topic.id } });
  if (!s || s.status === "DONE") return { url: `/app/topics/${topic.id}` };
  const now = nowFor(user);
  const concept = await db.concept.findUniqueOrThrow({ where: { id: s.conceptId } });
  const task = s.taskId ? await db.planTask.findUnique({ where: { id: s.taskId } }) : null;
  const isRelearn = task?.type === "RELEARN" || concept.againStreak > 0;
  const cov = Math.min(1, Math.max(0, r.coveragePct / 100));
  // The closed-book explanation is better evidence than a self-rated confidence, so it replaces it.
  const recallScore = r.recall && r.recall.total > 0 ? Math.min(1, Math.max(0, r.recall.covered / r.recall.total)) : null;
  if (recallScore != null) r = { ...r, confidence: 1 + Math.round(recallScore * 4) };
  const minutes = Math.min(600, Math.max(0, Math.round(r.minutes)));
  const taskFraction = Math.min(concept.remainingFraction, task?.fraction ?? concept.remainingFraction) || concept.remainingFraction;
  const covered = taskFraction * cov;
  let remaining = Math.max(0, concept.remainingFraction - covered);
  if (remaining < 0.06 || isRelearn) remaining = isRelearn && cov < 0.25 ? concept.remainingFraction : 0;

  // Learn the learner's real pace, and how hard this part of the book feels to them.
  if (cov >= 0.25 && minutes > 0 && task) {
    const ratio = minutes / Math.max(5, task.estMinutes * cov);
    await db.topic.update({ where: { id: topic.id }, data: { paceFactor: Math.min(2.5, Math.max(0.5, 0.7 * topic.paceFactor + 0.3 * ratio)) } });
  }
  if (r.difficulty !== 3) {
    const factor = r.difficulty > 3 ? 1 + 0.08 * (r.difficulty - 3) : 1 - 0.05 * (3 - r.difficulty);
    const siblings = await db.concept.findMany({ where: { milestoneId: concept.milestoneId, id: { not: concept.id }, status: { in: ["LOCKED", "AVAILABLE"] } } });
    for (const sib of siblings) await db.concept.update({ where: { id: sib.id }, data: { estMinutes: Math.min(120, Math.max(5, Math.round(sib.estMinutes * factor))) } });
  }
  await db.concept.update({ where: { id: concept.id }, data: { pKnown: studyEvidence(concept.pKnown, Math.max(covered, isRelearn ? cov * 0.5 : 0), r.confidence), remainingFraction: remaining, status: concept.status === "AVAILABLE" || concept.status === "LOCKED" ? "LEARNING" : concept.status, ...(remaining > 0 ? { lastReview: now } : {}) } });
  await db.studySession.update({ where: { id: s.id }, data: { status: "REPORTED", endedAt: now, reportedMinutes: minutes, coveragePct: r.coveragePct, difficulty: r.difficulty, confidence: r.confidence, notes: r.notes || null, recallText: r.recall?.text.slice(0, 6000) ?? null, recallScore } });
  let recallXp = 0;
  const recallBadges: string[] = [];
  if (r.recall && recallScore != null) {
    const out = await recordRecall(topic, user, concept, { text: r.recall.text, score: recallScore, context: "POST_LEARN", contextId: s.id, latencyMs: 0 });
    recallXp = out.xp;
    recallBadges.push(...out.badges);
    if (r.recall.text.trim()) await db.note.create({ data: { topicId: topic.id, conceptId: concept.id, kind: "SESSION_NOTE", title: `In my own words: ${concept.name}`, body: r.recall.text.trim().slice(0, 6000), createdAt: now } });
  }
  if (r.notes.trim()) {
    await db.note.create({ data: { topicId: topic.id, conceptId: concept.id, kind: "SESSION_NOTE", title: `Study notes: ${concept.name}`, body: r.notes.trim(), createdAt: now } });
    await bumpQuest(user, "NOTE", 1);
  }
  const reports = await db.studySession.count({ where: { topic: { userId: user.id }, status: { in: ["REPORTED", "DONE"] } } });
  if (reports >= 10) await grantBadge(user, "honest-reporter");

  const state = await baseState(topic, user, [concept]);
  state.minutes = minutes;
  state.xp += recallXp;
  state.badges.push(...recallBadges);
  if (remaining > 0) {
    // Not finished yet: no quiz. Bank the effort and let the planner place the rest.
    const run = await db.quizRun.create({ data: { topicId: topic.id, kind: "SESSION", taskId: s.taskId, sessionId: s.id, stateJson: JSON.stringify(state), createdAt: now } });
    await completeRun(topic, user, run.id);
    return { url: `/app/topics/${topic.id}/quiz/${run.id}` };
  }
  const run = await db.quizRun.create({ data: { topicId: topic.id, kind: "POST_LEARN", taskId: s.taskId, sessionId: s.id, stateJson: JSON.stringify(state), createdAt: now } });
  return { url: `/app/topics/${topic.id}/quiz/${run.id}` };
}

// ── Quiz runner ────────────────────────────────────────────────────────────────
async function pickQuestion(conceptId: string, exclude: string[], prefer: number) {
  const qs = await db.question.findMany({ where: { conceptId, retired: false } });
  const fresh = qs.filter((q) => !exclude.includes(q.id));
  return [...(fresh.length ? fresh : qs)].sort((a, b) => (a.lastShownAt?.getTime() ?? 0) - (b.lastShownAt?.getTime() ?? 0) || Math.abs(a.difficulty - prefer) - Math.abs(b.difficulty - prefer) || a.timesShown - b.timesShown)[0];
}

export type RunView = {
  id: string;
  kind: string;
  status: string;
  title: string;
  question: QuestionView | null;
  /** Set instead of `question` when the next card is "explain it from memory". */
  recall: { conceptId: string; name: string } | null;
  progress: { done: number; total: number; label: string; correct: number; answered: number; need?: number };
  result: RunResult | null;
};

function progressOfRun(kind: string, st: RunState): RunView["progress"] {
  if (kind === "BOSS") return { done: st.boss!.idx, total: st.boss!.questions.length, label: "questions", correct: st.correct, answered: st.answered };
  if (kind === "POST_LEARN") {
    const c = st.items[0].attempts.filter((a) => a.correct).length;
    return { done: c, total: CFG.quiz.postLearn.needCorrect, label: "correct to lock it in", correct: st.correct, answered: st.answered, need: CFG.quiz.postLearn.needCorrect };
  }
  return { done: st.items.filter((i) => i.done).length, total: st.items.length, label: "plants watered", correct: st.correct, answered: st.answered };
}

export async function runView(topic: Topic, runId: string): Promise<RunView | null> {
  const run = await db.quizRun.findFirst({ where: { id: runId, topicId: topic.id } });
  if (!run) return null;
  const st = j<RunState>(run.stateJson, null as unknown as RunState);
  const ms = run.milestoneId ? await db.milestone.findUnique({ where: { id: run.milestoneId } }) : null;
  const title = run.kind === "BOSS" ? `Boss battle: ${ms?.title ?? ""}` : run.kind === "REVIEW" ? "Water your garden" : st.items[0]?.name ?? "Quiz";
  if (run.status === "DONE") return { id: run.id, kind: run.kind, status: run.status, title, question: null, recall: null, progress: progressOfRun(run.kind === "SESSION" ? "POST_LEARN" : run.kind, st), result: j<RunResult | null>(run.resultJson, null) };
  if (!st.current) {
    const conceptId = run.kind === "BOSS" ? st.boss!.questions[st.boss!.idx].conceptId : st.order[0];
    const item = st.items.find((i) => i.conceptId === conceptId)!;
    if (run.kind === "REVIEW" && item.mode === "RECALL" && !item.done) {
      st.current = { conceptId, questionId: RECALL };
      await db.quizRun.update({ where: { id: run.id }, data: { stateJson: JSON.stringify(st) } });
      return { id: run.id, kind: run.kind, status: run.status, title, question: null, recall: { conceptId, name: item.name }, progress: progressOfRun(run.kind, st), result: null };
    }
    const q = run.kind === "BOSS" ? await db.question.findUniqueOrThrow({ where: { id: st.boss!.questions[st.boss!.idx].questionId } }) : await pickQuestion(conceptId, item.attempts.map((a) => a.questionId), run.kind === "POST_LEARN" ? Math.min(3, 1 + Math.floor(item.attempts.length / 2)) : 2);
    st.current = { conceptId, questionId: q.id };
    await db.quizRun.update({ where: { id: run.id }, data: { stateJson: JSON.stringify(st) } });
  }
  if (st.current.questionId === RECALL) return { id: run.id, kind: run.kind, status: run.status, title, question: null, recall: { conceptId: st.current.conceptId, name: st.items.find((i) => i.conceptId === st.current!.conceptId)?.name ?? "" }, progress: progressOfRun(run.kind, st), result: null };
  const q = await db.question.findUniqueOrThrow({ where: { id: st.current.questionId }, include: { concept: true } });
  return { id: run.id, kind: run.kind, status: run.status, title, question: viewOf(q, q.concept.name), recall: null, progress: progressOfRun(run.kind, st), result: null };
}

export type AnswerFeedback = {
  correct: boolean;
  correctOptionId: string;
  explanation: string;
  pages: string | null;
  misconception: string | null;
  itemDone: boolean;
  itemNote: string | null;
  xp: number;
  finished: boolean;
  progress: RunView["progress"];
};

export async function answerRun(topic: Topic, user: User, runId: string, a: { questionId: string; optionId: string | null; idk: boolean; confidence: number | null; latencyMs: number }): Promise<AnswerFeedback | null> {
  const run = await db.quizRun.findFirst({ where: { id: runId, topicId: topic.id, status: "ACTIVE" } });
  if (!run) return null;
  const st = j<RunState>(run.stateJson, null as unknown as RunState);
  if (!st.current || st.current.questionId !== a.questionId) return null;
  const now = nowFor(user);
  const q = await db.question.findUniqueOrThrow({ where: { id: a.questionId } });
  const concept = await db.concept.findUniqueOrThrow({ where: { id: q.conceptId } });
  const item = st.items.find((i) => i.conceptId === q.conceptId)!;
  const correct = !a.idk && a.optionId === q.correctOptionId;
  const chosen = j<{ id: string; misconception?: string | null }[]>(q.optionsJson, []).find((o) => o.id === a.optionId);
  const errorType = correct ? null : classifyError({ idk: a.idk, confidence: a.confidence, distractorMisconception: chosen?.misconception, pKnownBefore: concept.pKnown });
  await db.attempt.create({ data: { userId: user.id, topicId: topic.id, conceptId: q.conceptId, questionId: q.id, context: run.kind, contextId: run.id, selectedOptionId: a.optionId, idk: a.idk, confidence: a.confidence, correct, errorType, latencyMs: a.latencyMs, createdAt: now } });
  await db.question.update({ where: { id: q.id }, data: { timesShown: { increment: 1 }, timesCorrect: { increment: correct ? 1 : 0 }, lastShownAt: now } });
  const misconceptions = j<string[]>(concept.misconceptionsJson, []);
  if (errorType === "MISCONCEPTION" && chosen?.misconception && !misconceptions.includes(chosen.misconception)) misconceptions.push(chosen.misconception);
  await db.concept.update({ where: { id: concept.id }, data: { pKnown: bktUpdate(concept.pKnown, { correct, idk: a.idk, confidence: a.confidence, learning: true }), misconceptionsJson: JSON.stringify(misconceptions.slice(-6)) } });

  let xp = 0;
  if (correct) {
    xp += XP.CORRECT + (a.confidence === 3 ? XP.CALIBRATED_BONUS : 0);
    if (item.attempts.some((x) => !x.correct) && !item.attempts.some((x) => x.correct)) {
      xp += XP.BOUNCE_BACK; // effort XP: got it right straight after getting it wrong
      if (await grantBadge(user, "bounce-back")) st.badges.push("bounce-back");
    }
    const wasSure = await db.attempt.findFirst({ where: { conceptId: concept.id, correct: false, confidence: 3, createdAt: { lt: now } } });
    if (wasSure && (await grantBadge(user, "misconception-slayer"))) st.badges.push("misconception-slayer");
  }
  item.attempts.push({ questionId: q.id, correct, confidence: a.confidence, idk: a.idk, latencyMs: a.latencyMs });
  st.answered++;
  if (correct) st.correct++;
  st.xp += xp;
  st.current = null;

  let itemNote: string | null = null;
  let finished = false;
  if (run.kind === "BOSS") {
    st.boss!.idx++;
    finished = st.boss!.idx >= st.boss!.questions.length;
  } else if (run.kind === "POST_LEARN") {
    const c = item.attempts.filter((x) => x.correct).length;
    const left = CFG.quiz.postLearn.maxQuestions - item.attempts.length;
    if (c >= CFG.quiz.postLearn.needCorrect || left < CFG.quiz.postLearn.needCorrect - c) {
      item.done = true;
      finished = true;
    }
  } else {
    if (correct || item.attempts.length >= CFG.quiz.review.maxQuestions) {
      item.done = true;
      st.order = st.order.filter((id) => id !== item.conceptId);
      const out = await applyReview(topic, user, concept.id, item, st);
      itemNote = out;
    } else {
      // Relearn to criterion: this concept comes back at the end of the round.
      st.order = [...st.order.filter((id) => id !== item.conceptId), item.conceptId];
      itemNote = "This one will come back in a moment — you'll get another go.";
    }
    finished = st.order.length === 0;
  }
  if (xp) await awardXp(user, topic.id, xp, "QUIZ_CORRECT");
  await db.quizRun.update({ where: { id: run.id }, data: { stateJson: JSON.stringify(st) } });
  if (finished) await completeRun(topic, user, run.id);
  return { correct, correctOptionId: q.correctOptionId, explanation: q.explanation, pages: q.pages, misconception: !correct ? (chosen?.misconception ?? null) : null, itemDone: item.done, itemNote, xp, finished, progress: progressOfRun(run.kind, st) };
}

// ── Recall from memory ─────────────────────────────────────────────────────────
export type RecallPoint = { text: string; status: "covered" | "missed" | "wrong" | null; note: string | null };
/** `graded: false` means no model checked it: the learner ticks off the points themselves. */
export type RecallCheck = { points: RecallPoint[]; graded: boolean; feedback: string | null };

/** What a from-memory explanation of the concept should contain. Older quests get theirs worked out on first use. */
export async function keyPointsOf(c: Concept): Promise<string[]> {
  const saved = j<string[]>(c.keyPointsJson, []).filter((x) => typeof x === "string" && x.trim());
  if (saved.length >= 2) return saved.slice(0, 6);
  const points = mockKeyPoints(c.summary, (await conceptChunks(c)).map((r) => r.text).join(" "));
  await db.concept.update({ where: { id: c.id }, data: { keyPointsJson: JSON.stringify(points) } });
  return points;
}

/** Feedback on a closed-book explanation: which key points it had, which it missed, which it got wrong. */
export async function checkRecall(topic: Topic, conceptId: string, text: string): Promise<RecallCheck> {
  const c = await db.concept.findFirstOrThrow({ where: { id: conceptId, topicId: topic.id } });
  const points = await keyPointsOf(c);
  const self: RecallCheck = { points: points.map((p) => ({ text: p, status: null, note: null })), graded: false, feedback: null };
  if (text.trim().split(/\s+/).filter(Boolean).length < 3) {
    return { points: points.map((p) => ({ text: p, status: "missed", note: null })), graded: true, feedback: "Nothing came back yet, and now you know exactly what to look at. Read the points below, then you will meet them again in the questions." };
  }
  try {
    const r = await callJson(recallGradePrompt({ concept: c, points, answer: text.slice(0, 4000), misconceptions: [...j<string[]>(c.commonMisconceptionsJson, []), ...j<string[]>(c.misconceptionsJson, [])], topicId: topic.id }));
    if (!r.graded || !r.points.length) return self;
    return { points: points.map((p, i) => { const g = r.points.find((x) => x.index === i); return { text: p, status: g?.status ?? "missed", note: g?.note || null }; }), graded: true, feedback: r.feedback || null };
  } catch {
    return self; // no model, no credit, or a bad reply: fall back to checking it yourself
  }
}

/** Books a from-memory explanation: evidence for the mastery model, effort XP, badges and the daily quest. */
async function recordRecall(topic: Topic, user: User, c: Concept, a: { text: string; score: number; context: string; contextId: string; latencyMs: number }): Promise<{ xp: number; badges: string[]; passed: boolean }> {
  const now = nowFor(user);
  const passed = a.score >= CFG.recall.pass;
  await db.attempt.create({ data: { userId: user.id, topicId: topic.id, conceptId: c.id, questionId: RECALL, context: "RECALL", contextId: a.contextId, selectedOptionId: null, idk: !a.text.trim(), confidence: null, correct: passed, errorType: passed ? null : "MISSING_KNOWLEDGE", latencyMs: a.latencyMs, createdAt: now } });
  await db.concept.update({ where: { id: c.id }, data: { pKnown: bktUpdate(c.pKnown, { correct: passed, idk: !a.text.trim(), confidence: a.score >= CFG.recall.good ? 3 : 2, learning: true }) } });
  const xp = XP.RECALL + (a.score >= CFG.recall.good ? XP.RECALL_STRONG : 0);
  await awardXp(user, topic.id, xp, "RECALL");
  const badges: string[] = [];
  if (await grantBadge(user, "first-recall")) badges.push("first-recall");
  if ((await db.attempt.count({ where: { userId: user.id, context: "RECALL" } })) >= 10 && (await grantBadge(user, "teacher"))) badges.push("teacher");
  await bumpQuest(user, "RECALL", 1);
  return { xp, badges, passed };
}

export type RecallFeedback = { rating: number; passed: boolean; itemNote: string; xp: number; finished: boolean; progress: RunView["progress"] };

/** A review answered by explaining the concept from memory. The share of key points recalled sets the next gap. */
export async function answerRecall(topic: Topic, user: User, runId: string, a: { conceptId: string; text: string; covered: number; total: number; latencyMs: number }): Promise<RecallFeedback | null> {
  const run = await db.quizRun.findFirst({ where: { id: runId, topicId: topic.id, status: "ACTIVE" } });
  if (!run) return null;
  const st = j<RunState>(run.stateJson, null as unknown as RunState);
  if (!st.current || st.current.questionId !== RECALL || st.current.conceptId !== a.conceptId) return null;
  const concept = await db.concept.findUniqueOrThrow({ where: { id: a.conceptId } });
  const item = st.items.find((i) => i.conceptId === a.conceptId)!;
  const score = a.total > 0 ? Math.min(1, Math.max(0, a.covered / a.total)) : 0;
  const out = await recordRecall(topic, user, concept, { text: a.text, score, context: "REVIEW", contextId: run.id, latencyMs: a.latencyMs });
  item.attempts.push({ questionId: RECALL, correct: out.passed, confidence: null, idk: false, latencyMs: a.latencyMs });
  item.recallScore = score;
  item.done = true;
  st.answered++;
  if (out.passed) st.correct++;
  st.xp += out.xp;
  st.badges.push(...out.badges);
  st.current = null;
  st.order = st.order.filter((id) => id !== item.conceptId);
  const rating = rateRecall(score);
  const itemNote = await applyReview(topic, user, concept.id, item, st, rating);
  const finished = st.order.length === 0;
  await db.quizRun.update({ where: { id: run.id }, data: { stateJson: JSON.stringify(st) } });
  if (finished) await completeRun(topic, user, run.id);
  return { rating, passed: out.passed, itemNote, xp: out.xp, finished, progress: progressOfRun(run.kind, st) };
}

/** Apply the outcome of one concept's review to its memory model. */
async function applyReview(topic: Topic, user: User, conceptId: string, item: Item, st: RunState, forced?: Rating): Promise<string> {
  const c = await db.concept.findUniqueOrThrow({ where: { id: conceptId } });
  const now = nowFor(user);
  const today = todayFor(user);
  const rating = forced ?? rateReview(item.attempts);
  // The first recall, on the day it falls due (the day after learning), is the most valuable review there is.
  if (c.reps === 1 && c.lapses === 0 && c.due && localDate(c.due, user.timezone) === today) {
    await awardXp(user, topic.id, 3, "DAY1_RECALL");
    st.xp += 3;
    if ((await db.xpEvent.count({ where: { userId: user.id, reason: "DAY1_RECALL" } })) >= 5 && (await grantBadge(user, "slept-on-it"))) st.badges.push("slept-on-it");
  }
  let card = schedule(cardOf(c), rating as Rating, now, daysToDeadline(topic, today), retainGoalOf(topic.retainGoal));
  const againStreak = rating === 1 ? c.againStreak + 1 : 0;
  let status = c.status;
  const target = targetFor(topic);
  const gapDays = c.lastReview ? (now.getTime() - c.lastReview.getTime()) / 86400000 + 0.5 : 0; // +0.5: a morning review after an evening one still counts as the next day
  const mastered = rating >= 3 && isMastered({ pKnown: c.pKnown, reps: card.reps, stability: card.stability, gapDays }, target, provenGapFor(topic));
  // Long gaps are for upkeep. Until a concept is mastered it comes back within the proven gap.
  if (!mastered && c.status !== "MASTERED" && card.scheduledDays > provenGapFor(topic)) card = schedule(cardOf(c), rating as Rating, now, daysToDeadline(topic, today), retainGoalOf(topic.retainGoal), provenGapFor(topic));
  if (rating === 1) status = againStreak >= 2 ? "LEARNING" : "REVIEWING";
  else if (mastered) status = "MASTERED";
  else if (status !== "MASTERED") status = "REVIEWING";
  await db.concept.update({ where: { id: c.id }, data: { ...cardData(card), againStreak, status, ...(mastered && c.status !== "MASTERED" ? { masteredAt: now } : {}) } });
  await db.reviewLog.create({ data: { topicId: topic.id, conceptId: c.id, rating, stability: card.stability, scheduledDays: card.scheduledDays, reviewedAt: now } });
  item.rating = rating;
  item.nextDue = localDate(card.due, user.timezone);
  if (mastered && c.status !== "MASTERED") {
    st.mastered.push(c.name);
    st.xp += XP.MASTERED;
    await awardXp(user, topic.id, XP.MASTERED, "MASTERED");
    if (await grantBadge(user, "first-mastery")) st.badges.push("first-mastery");
  }
  const when = relativeDay(item.nextDue, today);
  if (rating === 1) return againStreak >= 2 ? "This one needs a proper refresher — a short re-learn is going into your plan." : `Not yet — and that's useful to know. It comes back ${when}.`;
  return mastered && c.status !== "MASTERED" ? `Mastered! 🌸 Next check-in ${when}.` : `Watered. See it again ${when}.`;
}

async function completeRun(topic: Topic, userIn: User, runId: string) {
  const run = await db.quizRun.findUniqueOrThrow({ where: { id: runId } });
  const st = j<RunState>(run.stateJson, null as unknown as RunState);
  const user = await db.user.findUniqueOrThrow({ where: { id: userIn.id } });
  const now = nowFor(user);
  const today = todayFor(user);
  let extraXp = 0;
  let passed = true;
  let message = "";
  let title = "";
  let minutes = 0;
  const session = run.sessionId ? await db.studySession.findUnique({ where: { id: run.sessionId } }) : null;

  if (run.kind === "POST_LEARN" || run.kind === "SESSION") {
    const item = st.items[0];
    const c = await db.concept.findUniqueOrThrow({ where: { id: item.conceptId } });
    minutes = session?.reportedMinutes ?? st.minutes ?? 0;
    title = c.name;
    extraXp += XP.LEARN_TASK + Math.min(XP.LEARN_PER_MIN_CAP, minutes);
    if (run.kind === "SESSION") {
      message = `Progress banked: ${Math.round((1 - c.remainingFraction) * 100)}% of ${c.name} covered. The rest is already in your plan — steady steps like this are how it sticks.`;
    } else {
      const correct = item.attempts.filter((x) => x.correct).length;
      const rating = ratePostLearn(correct, item.attempts.length);
      passed = rating > 1;
      item.passed = passed;
      item.rating = rating;
      if (passed) {
        const card = schedule(cardOf(c), rating as Rating, now, daysToDeadline(topic, today), retainGoalOf(topic.retainGoal));
        await db.concept.update({ where: { id: c.id }, data: { ...cardData(card), status: "REVIEWING", againStreak: 0, remainingFraction: 0, learnedAt: c.learnedAt ?? now } });
        await db.reviewLog.create({ data: { topicId: topic.id, conceptId: c.id, rating, stability: card.stability, scheduledDays: card.scheduledDays, reviewedAt: now } });
        item.nextDue = localDate(card.due, user.timezone);
        if (await grantBadge(user, "first-lesson")) st.badges.push("first-lesson");
      } else {
        await db.concept.update({ where: { id: c.id }, data: { status: "LEARNING", againStreak: Math.max(1, c.againStreak + 1), remainingFraction: 0, lastReview: now } });
      }
      const facts = { concept: c.name, minutes, coveragePct: session?.coveragePct ?? 100, difficulty: session?.difficulty ?? 3, correct, asked: item.attempts.length, passed, streak: user.currentStreak };
      message = await callJson(feedbackPrompt({ ...facts, topicId: topic.id })).then((r) => r.message).catch(() => templateFeedback(facts));
    }
    if (session) await db.studySession.update({ where: { id: session.id }, data: { status: "DONE", quizScore: st.answered ? st.correct / st.answered : null, feedbackMsg: message } });
  } else if (run.kind === "REVIEW") {
    title = "Garden watered";
    extraXp += XP.REVIEW_TASK;
    const good = st.items.filter((i) => (i.rating ?? 1) > 1).length;
    message = good === st.items.length ? `All ${good} recalled. Every successful recall makes the memory last longer — that is the whole trick.` : `${good} of ${st.items.length} recalled. The ones that slipped come back sooner; forgetting a little and retrieving again is exactly how memory gets stronger.`;
  } else if (run.kind === "BOSS") {
    const ms = await db.milestone.findUniqueOrThrow({ where: { id: run.milestoneId! } });
    const score = st.answered ? st.correct / st.answered : 0;
    passed = score >= CFG.quiz.boss.pass;
    title = ms.title;
    extraXp += passed ? XP.BOSS_PASS : XP.BOSS_TRY;
    await db.milestone.update({ where: { id: ms.id }, data: { bossStatus: passed ? "PASSED" : "READY", bossBest: Math.max(ms.bossBest ?? 0, score), ...(passed ? { bossPassedAt: now } : {}) } });
    if (passed && (await grantBadge(user, "boss-slayer"))) st.badges.push("boss-slayer");
    if (score === 1 && (await grantBadge(user, "untouchable"))) st.badges.push("untouchable");
    // Concepts that went badly get their next review pulled forward.
    for (const it of st.items) {
      const mine = st.boss!.questions.filter((b) => b.conceptId === it.conceptId).length;
      const right = it.attempts.filter((x) => x.correct).length;
      it.passed = mine === 0 || right / mine >= 0.5;
      if (!it.passed) await db.concept.updateMany({ where: { id: it.conceptId, stability: { not: null } }, data: { due: now } });
    }
    message = passed ? `Boss defeated with ${Math.round(score * 100)}%. You earned that through every review along the way.` : `The boss retreats for now (${Math.round(score * 100)}%). The shaky concepts get an early refresher and you can rematch tomorrow — not yet is not never.`;
  }

  if (extraXp) await awardXp(user, topic.id, extraXp, run.kind);
  if (run.taskId) await db.planTask.updateMany({ where: { id: run.taskId }, data: { status: "DONE", completedAt: now } });
  await db.quizRun.update({ where: { id: run.id }, data: { status: "DONE", completedAt: now } }); // before re-planning, so today's boss attempt is visible to the planner
  const act = await recordActivity(user, { minutes: minutes || Math.max(1, Math.round(st.answered * 0.7)), tasksDone: 1, reviews: run.kind === "REVIEW" ? st.items.length : 0, correct: st.correct, answered: st.answered });
  const diff = await recomputePlan(topic.id);
  const fresh = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  const freshTopic = await db.topic.findUniqueOrThrow({ where: { id: topic.id }, include: { concepts: true } });
  const result: RunResult = {
    kind: run.kind, title, xp: st.xp + extraXp, levelBefore: st.levelBefore, levelAfter: levelInfo(fresh.xp).level,
    streak: act.streak, streakExtended: act.extended, earnedFreeze: act.earnedFreeze, comeback: act.comeback, questsDone: act.questsDone,
    badges: [...new Set([...st.badges, ...act.badges, ...(freshTopic.status === "COMPLETED" && topic.status !== "COMPLETED" ? ["topic-master"] : [])])],
    message, correct: st.correct, answered: st.answered, passed,
    items: st.items.map((i) => ({ name: i.name, rating: i.rating, nextDue: i.nextDue, passed: i.passed })),
    mastered: st.mastered, progressBefore: st.progressBefore, progressAfter: progressOf(freshTopic, freshTopic.concepts).pct, plan: diff,
    topicCompleted: freshTopic.status === "COMPLETED" && topic.status !== "COMPLETED",
  };
  await db.quizRun.update({ where: { id: run.id }, data: { status: "DONE", completedAt: now, stateJson: JSON.stringify(st), resultJson: JSON.stringify(result) } });
}

// ── Study material ─────────────────────────────────────────────────────────────
export async function conceptChunks(c: Pick<Concept, "chunkIdsJson">) {
  const ids = j<string[]>(c.chunkIdsJson, []);
  const rows = await db.chunk.findMany({ where: { id: { in: ids } }, orderBy: { ordinal: "asc" } });
  return rows;
}

export async function getGuide(topic: Topic, conceptId: string): Promise<string> {
  const c = await db.concept.findFirstOrThrow({ where: { id: conceptId, topicId: topic.id } });
  if (c.studyGuide) return c.studyGuide;
  const chunks = (await conceptChunks(c)).map((r) => ({ id: r.id, text: r.text, section: r.section, pages: r.pageStart ? String(r.pageStart) : null }));
  const res = await callJson(guidePrompt({ concept: c, chunks, misconceptions: [...j<string[]>(c.commonMisconceptionsJson, []), ...j<string[]>(c.misconceptionsJson, [])], strict: topic.sourceMode !== "OPEN", topicId: topic.id }));
  await db.concept.update({ where: { id: c.id }, data: { studyGuide: res.markdown } });
  return res.markdown;
}
