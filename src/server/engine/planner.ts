import { CFG } from "./config";
import { addDays, diffDays, weekday } from "@/lib/dates";
import { schedule, isMastered, targetStability, provenGap, type Card, type RetainGoal } from "./srs";

/**
 * Deterministic day-by-day planner. It simulates the future (assuming reviews go well) and lays out
 * reviews first, then refreshers, then milestone tests, then new learning — inside each day's time budget.
 * It is re-run whenever anything changes, so the plan always reflects reality.
 */
export type PConcept = {
  id: string;
  milestoneId: string;
  msOrdinal: number;
  ordinal: number;
  estMinutes: number;
  inScope: boolean;
  prereqIds: string[];
  status: string; // LOCKED | AVAILABLE | LEARNING | REVIEWING | MASTERED
  pKnown: number;
  remainingFraction: number;
  needsRelearn: boolean;
  blockedToday?: boolean; // already worked on today (failed quiz / partial session): continue tomorrow
  card: (Omit<Card, "due" | "lastReview"> & { dueDate: string; lastReviewDate: string | null }) | null;
};
export type PMilestone = { id: string; ordinal: number; bossStatus: string; blockedToday?: boolean };
export type LockedTask = { type: string; conceptIds: string[]; milestoneId?: string | null; estMinutes: number; fraction?: number };

export type PlannerInput = {
  today: string;
  startDate: string;
  deadline: string | null;
  availability: number[]; // minutes Sun..Sat
  blackouts: Record<string, number>;
  concepts: PConcept[];
  milestones: PMilestone[];
  paceFactor: number;
  usedMinutesToday?: number; // minutes of tasks already completed today
  lockedToday?: LockedTask[]; // tasks in progress today: kept as they are and assumed to get finished
  uniformBudget?: number; // what-if: same minutes on every study day
  retain?: RetainGoal; // how long the knowledge must last; shapes the review gaps
  maintainUntil?: string | null; // keep scheduling reviews of mastered concepts until this date (never drop them from testing)
};

export type PTask = { date: string; type: "REVIEW" | "RELEARN" | "MILESTONE_TEST" | "LEARN"; conceptIds: string[]; milestoneId?: string; estMinutes: number; partLabel?: string; fraction: number };
export type Feasibility = "ON_TRACK" | "TIGHT" | "AT_RISK" | "INFEASIBLE";
export type PlannerOutput = {
  tasks: PTask[];
  projectedCompletion: string | null;
  allLearnedDate: string | null;
  feasibility: Feasibility;
  totalMinutes: number;
  learnMinutes: number;
  reviewMinutes: number;
  studyDays: number;
};

const noon = (d: string) => new Date(d + "T12:00:00Z");

export function budgetFor(date: string, input: Pick<PlannerInput, "availability" | "blackouts" | "uniformBudget">): number {
  if (date in input.blackouts) return input.blackouts[date];
  const base = input.availability[weekday(date)] ?? 0;
  if (input.uniformBudget != null) return base > 0 ? input.uniformBudget : 0;
  return base;
}

export function learnNeed(c: { estMinutes: number; pKnown: number; remainingFraction: number }, pace: number): number {
  return Math.max(5, Math.ceil(c.estMinutes * pace * (1 - 0.5 * c.pKnown) * c.remainingFraction));
}

type Sim = PConcept & { simCard: Card | null; learned: boolean; mastered: boolean; parts: number };

export function plan(input: PlannerInput): PlannerOutput {
  const windowDays = input.deadline ? Math.max(1, diffDays(input.startDate, input.deadline)) : null;
  const target = targetStability(windowDays);
  const minGap = provenGap(windowDays);
  const sim = new Map<string, Sim>();
  for (const c of input.concepts) {
    const learned = c.status === "REVIEWING" || c.status === "MASTERED";
    sim.set(c.id, {
      ...c,
      simCard: c.card ? { ...c.card, due: noon(c.card.dueDate), lastReview: c.card.lastReviewDate ? noon(c.card.lastReviewDate) : null } : null,
      learned,
      mastered: c.status === "MASTERED",
      parts: 0,
    });
  }
  const scoped = [...sim.values()].filter((c) => c.inScope).sort((a, b) => a.msOrdinal - b.msOrdinal || a.ordinal - b.ordinal);
  const bossDone = new Map(input.milestones.map((m) => [m.id, m.bossStatus === "PASSED"]));
  const tasks: PTask[] = [];
  let projectedCompletion: string | null = null;
  let allLearnedDate: string | null = null;
  let learnMinutes = 0;
  let reviewMinutes = 0;
  let studyDays = 0;

  const prereqsOk = (c: Sim) =>
    c.prereqIds.every((id) => {
      const p = sim.get(id);
      return !p || !p.inScope || p.learned || p.pKnown >= CFG.unlockThreshold;
    });
  const reviewSim = (c: Sim, date: string) => {
    const dtd = input.deadline ? diffDays(date, input.deadline) : null;
    const gapDays = c.simCard?.lastReview ? diffDays(c.simCard.lastReview.toISOString().slice(0, 10), date) : 0;
    const before = c.simCard;
    c.simCard = schedule(before, 3, noon(date), dtd, input.retain);
    c.pKnown = Math.min(0.99, c.pKnown + (1 - c.pKnown) * 0.5);
    c.mastered = c.mastered || isMastered({ pKnown: c.pKnown, reps: c.simCard.reps, stability: c.simCard.stability, gapDays }, target, minGap);
    // Long gaps are for upkeep. Until a concept is mastered it comes back within the proven gap.
    if (!c.mastered && c.simCard.scheduledDays > minGap) c.simCard = schedule(before, 3, noon(date), dtd, input.retain, minGap);
  };
  const learnSim = (c: Sim, date: string) => {
    const dtd = input.deadline ? diffDays(date, input.deadline) : null;
    c.learned = true;
    c.needsRelearn = false;
    c.remainingFraction = 0;
    c.pKnown = Math.max(c.pKnown, 0.85);
    c.simCard = schedule(null, 3, noon(date), dtd, input.retain);
  };
  const allDone = () => scoped.every((c) => c.mastered);

  // Mastered is not finished: recalled items stay in testing for as long as the learner needs the knowledge.
  const upkeep = (date: string) => !!input.maintainUntil && date <= input.maintainUntil;
  if (!scoped.length || (allDone() && !upkeep(input.today))) {
    return { tasks, projectedCompletion: input.today, allLearnedDate: input.today, feasibility: "ON_TRACK", totalMinutes: 0, learnMinutes: 0, reviewMinutes: 0, studyDays: 0 };
  }

  if (allDone()) projectedCompletion = input.today;
  for (let i = 0; i < CFG.plan.horizonDays; i++) {
    const date = addDays(input.today, i);
    const done = !!projectedCompletion; // everything is mastered: only upkeep reviews from here on
    if (done && (!upkeep(date) || i > CFG.plan.upkeepHorizonDays)) break;
    let budget = budgetFor(date, input);
    const dayTasks: PTask[] = [];
    const learnedToday = new Set<string>();
    if (i === 0) budget -= input.usedMinutesToday ?? 0;
    if (i === 0) for (const c of scoped) if (c.blockedToday) learnedToday.add(c.id);
    if (i === 0 && input.lockedToday?.length) {
      for (const t of input.lockedToday) {
        budget -= t.estMinutes;
        if (t.type === "REVIEW") t.conceptIds.forEach((id) => sim.get(id)?.simCard && reviewSim(sim.get(id)!, date));
        else if (t.type === "MILESTONE_TEST" && t.milestoneId) bossDone.set(t.milestoneId, true);
        else
          t.conceptIds.forEach((id) => {
            const c = sim.get(id);
            if (c && !c.learned) {
              if (t.fraction != null && t.fraction < c.remainingFraction - 0.01) c.remainingFraction -= t.fraction;
              else learnSim(c, date);
              learnedToday.add(id);
            }
          });
      }
    }
    if (budget <= 0) {
      if (i === 0 && allDone()) projectedCompletion = date;
      continue;
    }
    let used = 0;
    const learningLeft = scoped.some((c) => !c.learned);

    // 1. Reviews that are due (lowest stability first — the ones most at risk of being forgotten).
    const due = scoped
      .filter((c) => c.learned && c.simCard && !learnedToday.has(c.id) && diffDays(date, c.simCard.due.toISOString().slice(0, 10)) <= 0)
      .sort((a, b) => a.simCard!.due.getTime() - b.simCard!.due.getTime() || a.simCard!.stability - b.simCard!.stability);
    if (due.length) {
      const cap = learningLeft ? Math.max(3, budget * CFG.plan.reviewShare) : budget;
      const n = Math.max(1, Math.min(due.length, Math.floor(cap / CFG.plan.reviewMinutes)));
      const picked = due.slice(0, n);
      for (let k = 0; k < picked.length; k += CFG.plan.maxReviewPerTask) {
        const group = picked.slice(k, k + CFG.plan.maxReviewPerTask);
        const est = Math.max(1, Math.ceil(group.length * CFG.plan.reviewMinutes));
        dayTasks.push({ date, type: "REVIEW", conceptIds: group.map((c) => c.id), estMinutes: est, fraction: 1 });
        used += est;
        if (!done) reviewMinutes += est;
      }
      picked.forEach((c) => reviewSim(c, date));
    }

    // 2. Refreshers for concepts whose quiz or review did not go well.
    for (const c of done ? [] : scoped.filter((x) => x.needsRelearn && !x.learned && !learnedToday.has(x.id))) {
      if (used > 0 && used + CFG.plan.relearnMinutes > budget) break;
      dayTasks.push({ date, type: "RELEARN", conceptIds: [c.id], estMinutes: CFG.plan.relearnMinutes, fraction: 1 });
      used += CFG.plan.relearnMinutes;
      learnMinutes += CFG.plan.relearnMinutes;
      learnSim(c, date);
      learnedToday.add(c.id);
    }

    // 3. Milestone tests ("boss battles") once every concept of the milestone has been learned on an earlier day.
    for (const m of done ? [] : [...input.milestones].sort((a, b) => a.ordinal - b.ordinal)) {
      if (bossDone.get(m.id) || (i === 0 && m.blockedToday)) continue;
      const mc = scoped.filter((c) => c.milestoneId === m.id);
      if (!mc.length || !mc.every((c) => c.learned && !learnedToday.has(c.id))) continue;
      if (used > 0 && used + CFG.plan.bossMinutes > budget) break;
      dayTasks.push({ date, type: "MILESTONE_TEST", conceptIds: mc.map((c) => c.id), milestoneId: m.id, estMinutes: CFG.plan.bossMinutes, fraction: 1 });
      used += CFG.plan.bossMinutes;
      reviewMinutes += CFG.plan.bossMinutes;
      bossDone.set(m.id, true);
      break; // one boss battle per day
    }

    // 4. New learning, in prerequisite-respecting book order.
    for (const c of done ? [] : scoped) {
      const remaining = budget - used;
      if (remaining < 5) break;
      if (c.learned || learnedToday.has(c.id) || !prereqsOk(c)) continue;
      const need = learnNeed(c, input.paceFactor);
      if (need <= remaining || (used === 0 && need <= remaining * 1.25)) {
        c.parts++;
        dayTasks.push({ date, type: "LEARN", conceptIds: [c.id], estMinutes: need, fraction: c.remainingFraction, partLabel: c.parts > 1 || c.remainingFraction < 0.999 ? "final part" : undefined });
        used += need;
        learnMinutes += need;
        learnSim(c, date);
        learnedToday.add(c.id);
      } else if (remaining >= CFG.plan.minLearnSlice) {
        const share = remaining / need; // share of what is left
        const fraction = c.remainingFraction * share;
        c.parts++;
        dayTasks.push({ date, type: "LEARN", conceptIds: [c.id], estMinutes: remaining, fraction, partLabel: `part ${c.parts}` });
        used += remaining;
        learnMinutes += remaining;
        c.remainingFraction -= fraction;
        break;
      } else break;
    }

    if (dayTasks.length) {
      // Shown order: warm up with reviews, then refreshers, new learning, and finish with the boss battle.
      const rank = { REVIEW: 0, RELEARN: 1, LEARN: 2, MILESTONE_TEST: 3 } as const;
      dayTasks.sort((a, b) => rank[a.type] - rank[b.type]);
      if (!done) studyDays++;
      tasks.push(...dayTasks);
    }
    if (!allLearnedDate && scoped.every((c) => c.learned)) allLearnedDate = date;
    if (!projectedCompletion && allDone()) projectedCompletion = date;
  }

  let feasibility: Feasibility = "ON_TRACK";
  if (input.deadline) {
    const w = Math.max(1, diffDays(input.today, input.deadline));
    if (!projectedCompletion) feasibility = "INFEASIBLE";
    else {
      const slack = diffDays(projectedCompletion, input.deadline);
      feasibility = slack >= Math.ceil(w * 0.1) ? "ON_TRACK" : slack >= 0 ? "TIGHT" : -slack <= Math.ceil(w * 0.15) ? "AT_RISK" : "INFEASIBLE";
    }
  } else if (!projectedCompletion) feasibility = "AT_RISK";
  return { tasks, projectedCompletion, allLearnedDate, feasibility, totalMinutes: learnMinutes + reviewMinutes, learnMinutes, reviewMinutes, studyDays };
}

export type Estimate = {
  totalHours: number;
  learnHours: number;
  reviewHours: number;
  projectedCompletion: string | null;
  feasibility: Feasibility;
  daysNeeded: number | null;
  recommendedDailyMinutes: number | null; // to finish comfortably before the deadline
  avgDailyMinutes: number;
};

/** Time-to-mastery estimate plus, when there is a deadline, the daily minutes needed to make it. */
export function estimate(input: PlannerInput): Estimate {
  const out = plan(input);
  let recommended: number | null = null;
  if (input.deadline) {
    let lo = 5;
    let hi = 240;
    const ok = (m: number) => {
      const r = plan({ ...input, uniformBudget: m, blackouts: {} });
      return !!r.projectedCompletion && diffDays(r.projectedCompletion, input.deadline!) >= 0;
    };
    if (ok(hi)) {
      while (hi - lo > 5) {
        const mid = Math.round((lo + hi) / 2 / 5) * 5;
        if (ok(mid)) hi = mid;
        else lo = mid;
      }
      recommended = hi;
    }
  }
  const studyDaysPerWeek = input.availability.filter((m) => m > 0).length || 1;
  const avg = Math.round(input.availability.reduce((a, b) => a + b, 0) / studyDaysPerWeek);
  return {
    totalHours: round1(out.totalMinutes / 60),
    learnHours: round1(out.learnMinutes / 60),
    reviewHours: round1(out.reviewMinutes / 60),
    projectedCompletion: out.projectedCompletion,
    feasibility: out.feasibility,
    daysNeeded: out.projectedCompletion ? diffDays(input.today, out.projectedCompletion) + 1 : null,
    recommendedDailyMinutes: recommended,
    avgDailyMinutes: input.uniformBudget ?? avg,
  };
}
const round1 = (x: number) => Math.round(x * 10) / 10;
