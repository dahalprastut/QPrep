import type { Concept, Milestone, Topic, User } from "@prisma/client";
import { db, j } from "../db";
import { nowFor, todayFor } from "../clock";
import { plan, estimate, budgetFor, type PConcept, type PlannerInput, type Estimate } from "../engine/planner";
import { conceptProgress, targetStability, retrievability, retainGoalOf, provenGap } from "../engine/srs";
import { CFG } from "../engine/config";
import { generateQuests, streakOnDayEnd } from "../engine/gamification";
import { addDays, diffDays, localDate } from "@/lib/dates";
import { grantBadge, awardXp } from "./game";

export const inScope = (topic: Pick<Topic, "scope">, c: Pick<Concept, "isCore" | "isFocus">) => topic.scope !== "CORE" || c.isCore || c.isFocus;
export const targetFor = (topic: Pick<Topic, "startDate" | "deadline">) => targetStability(topic.deadline ? Math.max(1, diffDays(topic.startDate, topic.deadline)) : null);
export const provenGapFor = (topic: Pick<Topic, "startDate" | "deadline">) => provenGap(topic.deadline ? Math.max(1, diffDays(topic.startDate, topic.deadline)) : null);
export const daysToDeadline = (topic: Pick<Topic, "deadline">, today: string) => (topic.deadline ? diffDays(today, topic.deadline) : null);
/**
 * Until when mastered concepts stay in the review rota. Dropping an item from testing after it has been recalled
 * once is the classic mistake, so reviews continue for as long as the learner said the knowledge has to last.
 */
export function maintainUntil(topic: Pick<Topic, "retainGoal" | "deadline" | "completedAt">, today: string, tz: string): string | null {
  const goal = retainGoalOf(topic.retainGoal);
  if (goal === "EXAM") return topic.deadline;
  if (goal === "YEARS") return addDays(today, CFG.srs.retainDays.YEARS);
  const done = topic.completedAt ? localDate(topic.completedAt, tz) : today;
  const anchor = topic.deadline && topic.deadline > done ? topic.deadline : done;
  return addDays(anchor, CFG.srs.retainDays.MONTHS);
}

export function progressOf(topic: Pick<Topic, "scope" | "startDate" | "deadline">, concepts: Concept[]) {
  const scoped = concepts.filter((c) => inScope(topic, c));
  const target = targetFor(topic);
  const total = scoped.reduce((s, c) => s + conceptProgress(c, target), 0);
  const count = (st: string) => scoped.filter((c) => c.status === st).length;
  const allMastered = scoped.length > 0 && count("MASTERED") === scoped.length;
  // Rounded down so the bar only shows 100% once every concept is truly mastered.
  const pct = !scoped.length ? 0 : allMastered ? 100 : Math.min(99, Math.floor((total / scoped.length) * 100));
  return { pct, total: scoped.length, mastered: count("MASTERED"), reviewing: count("REVIEWING"), learning: count("LEARNING"), available: count("AVAILABLE"), locked: count("LOCKED"), allMastered };
}

/** Current recall probability of a learned concept (drives the Memory Garden). */
export function healthOf(c: Pick<Concept, "stability" | "lastReview" | "status">, now: Date): number | null {
  if (!c.stability || !c.lastReview || (c.status !== "REVIEWING" && c.status !== "MASTERED")) return null;
  return retrievability(c.stability, (now.getTime() - c.lastReview.getTime()) / 86400000);
}

/** Unlock concepts whose prerequisites are in place. */
export async function refreshLocks(topicId: string) {
  const concepts = await db.concept.findMany({ where: { topicId } });
  const byId = new Map(concepts.map((c) => [c.id, c]));
  for (const c of concepts) {
    if (c.status !== "LOCKED" && c.status !== "AVAILABLE") continue;
    const ok = j<string[]>(c.prereqIdsJson, []).every((id) => {
      const p = byId.get(id);
      return !p || p.status === "REVIEWING" || p.status === "MASTERED" || p.pKnown >= CFG.unlockThreshold;
    });
    const status = ok ? "AVAILABLE" : "LOCKED";
    if (status !== c.status) await db.concept.update({ where: { id: c.id }, data: { status } });
  }
}

function toPConcept(topic: Topic, c: Concept, ms: Map<string, Milestone>, tz: string, today: string): PConcept {
  const learned = c.status === "REVIEWING" || c.status === "MASTERED";
  return {
    id: c.id,
    milestoneId: c.milestoneId,
    msOrdinal: ms.get(c.milestoneId)?.ordinal ?? 0,
    ordinal: c.ordinal,
    estMinutes: c.estMinutes,
    inScope: inScope(topic, c),
    prereqIds: j<string[]>(c.prereqIdsJson, []),
    status: c.status,
    pKnown: c.pKnown,
    remainingFraction: learned ? 0 : Math.max(0.05, c.remainingFraction),
    needsRelearn: c.status === "LEARNING" && c.againStreak > 0,
    blockedToday: c.status === "LEARNING" && !!c.lastReview && localDate(c.lastReview, tz) === today,
    card:
      learned && c.due && c.stability != null
        ? { stability: c.stability, difficulty: c.fsrsDifficulty ?? 5, scheduledDays: c.scheduledDays ?? 1, reps: c.reps, lapses: c.lapses, state: c.fsrsState, learningSteps: c.learningSteps, dueDate: localDate(c.due, tz), lastReviewDate: c.lastReview ? localDate(c.lastReview, tz) : null }
        : null,
  };
}

export async function plannerInput(topic: Topic, user: User, over: Partial<PlannerInput> = {}): Promise<PlannerInput> {
  const today = todayFor(user);
  const [concepts, milestones, todays, bossRuns] = await Promise.all([
    db.concept.findMany({ where: { topicId: topic.id } }),
    db.milestone.findMany({ where: { topicId: topic.id } }),
    db.planTask.findMany({ where: { topicId: topic.id, date: today, status: { in: ["DONE", "IN_PROGRESS"] } } }),
    db.quizRun.findMany({ where: { topicId: topic.id, kind: "BOSS", status: "DONE" }, select: { milestoneId: true, completedAt: true } }),
  ]);
  const ms = new Map(milestones.map((m) => [m.id, m]));
  const bossToday = new Set(bossRuns.filter((r) => r.completedAt && localDate(r.completedAt, user.timezone) === today).map((r) => r.milestoneId));
  return {
    today,
    startDate: topic.startDate,
    deadline: topic.deadline,
    availability: j<number[]>(topic.availabilityJson, [30, 30, 30, 30, 30, 30, 30]),
    blackouts: j<Record<string, number>>(topic.blackoutsJson, {}),
    concepts: concepts.map((c) => toPConcept(topic, c, ms, user.timezone, today)),
    milestones: milestones.map((m) => ({ id: m.id, ordinal: m.ordinal, bossStatus: m.bossStatus, blockedToday: bossToday.has(m.id) })),
    paceFactor: topic.paceFactor,
    retain: retainGoalOf(topic.retainGoal),
    maintainUntil: maintainUntil(topic, today, user.timezone),
    usedMinutesToday: todays.filter((t) => t.status === "DONE").reduce((s, t) => s + t.estMinutes, 0),
    lockedToday: todays.filter((t) => t.status === "IN_PROGRESS").map((t) => ({ type: t.type, conceptIds: j<string[]>(t.conceptIdsJson, []), milestoneId: t.milestoneId, estMinutes: t.estMinutes, fraction: t.fraction })),
    ...over,
  };
}

export async function whatIf(topic: Topic, user: User, o: { dailyMinutes?: number; deadline?: string | null; scope?: string }): Promise<Estimate> {
  const t = { ...topic, deadline: o.deadline === undefined ? topic.deadline : o.deadline, scope: o.scope ?? topic.scope };
  const input = await plannerInput(t, user);
  return estimate({ ...input, uniformBudget: o.dailyMinutes });
}

export type PlanDiff = { projectedBefore: string | null; projectedAfter: string | null; feasibility: string; nextUp: { date: string; items: string[] } | null };

/** Rebuild the plan from today onward. Finished and in-progress work for today is never touched. */
export async function recomputePlan(topicId: string): Promise<PlanDiff | null> {
  const topic = await db.topic.findUniqueOrThrow({ where: { id: topicId }, include: { user: true } });
  if (topic.status !== "ACTIVE" && topic.status !== "COMPLETED") return null;
  const user = topic.user;
  const today = todayFor(user);
  await refreshLocks(topicId);
  const concepts = await db.concept.findMany({ where: { topicId } });
  const scoped = concepts.filter((c) => inScope(topic, c));

  // Boss battles unlock once every concept of the milestone has been learned.
  const milestones = await db.milestone.findMany({ where: { topicId } });
  for (const m of milestones) {
    if (m.bossStatus !== "LOCKED") continue;
    const mc = scoped.filter((c) => c.milestoneId === m.id);
    if (mc.length && mc.every((c) => c.status === "REVIEWING" || c.status === "MASTERED")) await db.milestone.update({ where: { id: m.id }, data: { bossStatus: "READY" } });
  }

  const input = await plannerInput(topic, user);
  const out = plan(input);
  const keep = await db.planTask.count({ where: { topicId, date: today, status: { in: ["DONE", "IN_PROGRESS"] } } });
  const horizon = addDays(today, 120);
  const perDay = new Map<string, number>();
  const rows = out.tasks
    .filter((t) => t.date <= horizon)
    .map((t) => {
      const n = perDay.get(t.date) ?? (t.date === today ? keep : 0);
      perDay.set(t.date, n + 1);
      return { topicId, date: t.date, ordinal: n, type: t.type, conceptIdsJson: JSON.stringify(t.conceptIds), milestoneId: t.milestoneId ?? null, estMinutes: t.estMinutes, partLabel: t.partLabel ?? null, fraction: t.fraction };
    });
  const p = progressOf(topic, concepts);
  const completedNow = p.allMastered && topic.status !== "COMPLETED";
  await db.$transaction([
    db.planTask.deleteMany({ where: { topicId, status: "PENDING", date: { gte: today } } }),
    db.planTask.createMany({ data: rows }),
    db.topic.update({
      where: { id: topicId },
      data: {
        projectedCompletion: out.projectedCompletion,
        feasibility: out.feasibility,
        planVersion: { increment: 1 },
        status: p.allMastered ? "COMPLETED" : "ACTIVE",
        ...(completedNow ? { completedAt: nowFor(user) } : {}),
      },
    }),
  ]);
  if (completedNow) {
    await grantBadge(user, "topic-master");
    await awardXp(user, topicId, 200, "TOPIC_MASTERED");
    await db.notification.create({ data: { userId: user.id, topicId, type: "CELEBRATION", title: `🏆 ${topic.title}: 100% mastered!`, body: "Every concept is in bloom. Keep your garden watered to stay sharp.", url: `/app/topics/${topicId}`, dedupeKey: `DONE:${topicId}`, sentAt: nowFor(user) } }).catch(() => {});
  }
  await snapshot(topicId);
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const msById = new Map(milestones.map((m) => [m.id, m]));
  const nextDate = out.tasks.find((t) => t.date > today)?.date;
  const label = (t: (typeof out.tasks)[number]) =>
    t.type === "REVIEW" ? `${t.conceptIds.length} quick ${t.conceptIds.length === 1 ? "review" : "reviews"}` : t.type === "MILESTONE_TEST" ? `Boss battle: ${msById.get(t.milestoneId ?? "")?.title ?? ""}` : `${t.type === "RELEARN" ? "Refresher: " : ""}${byId.get(t.conceptIds[0])?.name ?? ""}${t.partLabel ? ` (${t.partLabel})` : ""}`;
  return {
    projectedBefore: topic.projectedCompletion,
    projectedAfter: out.projectedCompletion,
    feasibility: out.feasibility,
    nextUp: nextDate ? { date: nextDate, items: out.tasks.filter((t) => t.date === nextDate).map(label) } : null,
  };
}

export async function snapshot(topicId: string) {
  const topic = await db.topic.findUniqueOrThrow({ where: { id: topicId }, include: { user: true, concepts: true } });
  const p = progressOf(topic, topic.concepts);
  const date = todayFor(topic.user);
  const data = { progress: p.pct, mastered: p.mastered, reviewing: p.reviewing, learning: p.learning };
  await db.progressSnapshot.upsert({ where: { topicId_date: { topicId, date } }, create: { topicId, date, ...data }, update: data });
}

export async function makeQuests(user: User) {
  const today = todayFor(user);
  if (await db.dailyQuest.count({ where: { userId: user.id, date: today } })) return;
  const topics = await db.topic.findMany({ where: { userId: user.id, status: "ACTIVE" } });
  const tasks = await db.planTask.findMany({ where: { topicId: { in: topics.map((t) => t.id) }, date: today } });
  const budget = topics.reduce((s, t) => s + budgetFor(today, { availability: j<number[]>(t.availabilityJson, []), blackouts: j<Record<string, number>>(t.blackoutsJson, {}) }), 0);
  const quests = generateQuests({ tasks: tasks.length, reviewConcepts: tasks.filter((t) => t.type === "REVIEW").reduce((s, t) => s + j<string[]>(t.conceptIdsJson, []).length, 0), budgetMinutes: budget, seed: diffDays("2026-01-01", today) });
  for (const q of quests) await db.dailyQuest.create({ data: { userId: user.id, date: today, ...q } }).catch(() => {});
}

/**
 * Day rollover, run lazily on the first request of a new local day (and by the background ticker):
 * closes out past days (missed tasks, streak/freeze), rebuilds plans and prepares today's quests.
 */
export async function ensureFresh(userIn: User): Promise<User> {
  const today = todayFor(userIn);
  if (userIn.lastRolloverDate === today) return userIn;
  let user = await db.user.findUniqueOrThrow({ where: { id: userIn.id } });
  if (user.lastRolloverDate === today) return user;
  const claimed = await db.user.updateMany({ where: { id: user.id, lastRolloverDate: user.lastRolloverDate }, data: { lastRolloverDate: today } });
  if (!claimed.count) return db.user.findUniqueOrThrow({ where: { id: user.id } });
  const topics = await db.topic.findMany({ where: { userId: user.id, status: { in: ["ACTIVE", "COMPLETED"] } } });
  const topicIds = topics.map((t) => t.id);
  if (user.lastRolloverDate && user.lastRolloverDate < today) {
    let s = { currentStreak: user.currentStreak, longestStreak: user.longestStreak, streakFreezes: user.streakFreezes, lastActiveDate: user.lastActiveDate };
    const frozen = j<string[]>(user.freezeUsedDatesJson, []);
    const span = Math.min(60, diffDays(user.lastRolloverDate, today));
    for (let i = span; i >= 1; i--) {
      const d = addDays(today, -i);
      const [planned, act] = await Promise.all([db.planTask.count({ where: { topicId: { in: topicIds }, date: d } }), db.dayActivity.findUnique({ where: { userId_date: { userId: user.id, date: d } } })]);
      const r = streakOnDayEnd(s, { wasStudyDay: planned > 0, wasActive: (act?.tasksDone ?? 0) > 0 });
      if (r.usedFreeze) frozen.push(d);
      s = { currentStreak: r.currentStreak, longestStreak: r.longestStreak, streakFreezes: r.streakFreezes, lastActiveDate: r.lastActiveDate };
    }
    await db.user.update({ where: { id: user.id }, data: { currentStreak: s.currentStreak, streakFreezes: s.streakFreezes, freezeUsedDatesJson: JSON.stringify(frozen.slice(-30)) } });
    await db.planTask.updateMany({ where: { topicId: { in: topicIds }, date: { lt: today }, status: { in: ["PENDING", "IN_PROGRESS"] } }, data: { status: "MISSED" } });
  }
  for (const t of topics) await recomputePlan(t.id);
  user = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  await makeQuests(user);
  return user;
}
