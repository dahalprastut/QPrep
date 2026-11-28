import { describe, it, expect } from "vitest";
import { bktUpdate, classifyError, studyEvidence } from "@/server/engine/mastery";
import { schedule, retrievability, rateReview, ratePostLearn, rateRecall, gapShare, maxIntervalFor, targetStability, isMastered, conceptProgress } from "@/server/engine/srs";
import { initState, pickNext, applyAnswer, shouldStop, buildResult, minQuestions, type DConcept } from "@/server/engine/diagnostic";
import { plan, estimate, type PConcept, type PlannerInput } from "@/server/engine/planner";
import { levelInfo, streakOnActivity, streakOnDayEnd, generateQuests, pickSlot, seededRandom } from "@/server/engine/gamification";
import { decide, inQuietHours, type NotifyInput } from "@/server/engine/notify";
import { addDays, diffDays, weekday } from "@/lib/dates";

describe("mastery (BKT)", () => {
  it("moves up on correct, down on wrong", () => {
    expect(bktUpdate(0.5, { correct: true })).toBeGreaterThan(0.7);
    expect(bktUpdate(0.5, { correct: false })).toBeLessThan(0.2);
  });
  it("treats 'I don't know' as stronger evidence than a wrong guess", () => {
    expect(bktUpdate(0.5, { correct: false, idk: true })).toBeLessThan(bktUpdate(0.5, { correct: false }));
  });
  it("discounts a correct answer that was a guess", () => {
    expect(bktUpdate(0.5, { correct: true, confidence: 1 })).toBeLessThan(bktUpdate(0.5, { correct: true, confidence: 3 }));
  });
  it("adds a learning step during practice", () => {
    expect(bktUpdate(0.5, { correct: true, learning: true })).toBeGreaterThan(bktUpdate(0.5, { correct: true }));
  });
  it("study report is weak evidence", () => {
    const p = studyEvidence(0.3, 1, 5);
    expect(p).toBeGreaterThan(0.3);
    expect(p).toBeLessThan(0.6);
  });
  it("separates misconceptions from missing knowledge and slips", () => {
    expect(classifyError({ idk: true, pKnownBefore: 0.4 })).toBe("MISSING_KNOWLEDGE");
    expect(classifyError({ idk: false, confidence: 1, pKnownBefore: 0.4 })).toBe("MISSING_KNOWLEDGE");
    expect(classifyError({ idk: false, confidence: 3, pKnownBefore: 0.4 })).toBe("MISCONCEPTION");
    expect(classifyError({ idk: false, confidence: 2, pKnownBefore: 0.9 })).toBe("SLIP");
  });
});

describe("spaced repetition (FSRS)", () => {
  const t0 = new Date("2026-01-01T12:00:00Z");
  it("expands intervals while recall succeeds", () => {
    let c = schedule(null, 3, t0);
    const gaps = [c.scheduledDays];
    for (let i = 0; i < 3; i++) {
      c = schedule(c, 3, c.due);
      gaps.push(c.scheduledDays);
    }
    expect(gaps[0]).toBe(1);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThan(gaps[i - 1]);
  });
  it("brings a forgotten concept back sooner", () => {
    let c = schedule(null, 3, t0);
    c = schedule(c, 3, c.due);
    const good = schedule(c, 3, c.due);
    const again = schedule(c, 1, c.due);
    expect(again.scheduledDays).toBeLessThan(good.scheduledDays);
    expect(again.stability).toBeLessThan(c.stability);
    expect(again.lapses).toBe(1);
  });
  it("puts the first review on the next day, after a night's sleep", () => {
    for (const rating of [2, 3, 4] as const) expect(schedule(null, rating, t0).scheduledDays).toBe(1);
    expect(schedule(null, 3, t0, null, "YEARS").scheduledDays).toBe(1);
  });
  it("keeps early gaps on the ladder (about day 1, 3, 7, 14, 30), never longer", () => {
    let c = schedule(null, 3, t0);
    const gaps = [c.scheduledDays];
    for (let i = 0; i < 4; i++) {
      c = schedule(c, 4, c.due, null, "YEARS"); // even "easy" recalls cannot jump the ladder
      gaps.push(c.scheduledDays);
    }
    [1, 3, 7, 14, 30].forEach((cap, i) => expect(gaps[i]).toBeLessThanOrEqual(cap));
    expect(gaps[1]).toBeGreaterThanOrEqual(2);
  });
  it("sets the gap as a share of how long the knowledge must last (Cepeda 2008)", () => {
    expect(gapShare(7)).toBeCloseTo(0.25, 2);
    expect(gapShare(35)).toBeCloseTo(0.3, 2);
    expect(gapShare(70)).toBeCloseTo(0.3, 2);
    expect(gapShare(365)).toBeCloseTo(0.07, 2);
    expect(gapShare(150)).toBeLessThan(gapShare(70)); // the share shrinks as the horizon grows
    expect(gapShare(150)).toBeGreaterThan(gapShare(365));
    // A flat 20% rule would give ~10 weeks for a year: the cap stays near 3-4 weeks instead.
    expect(maxIntervalFor(null, "YEARS")).toBeGreaterThanOrEqual(21);
    expect(maxIntervalFor(null, "YEARS")).toBeLessThanOrEqual(30);
  });
  it("compresses gaps near a deadline and saves a final recall for two days before it", () => {
    expect(maxIntervalFor(10, "EXAM")).toBeLessThanOrEqual(3);
    expect(maxIntervalFor(7, "EXAM")).toBeLessThanOrEqual(2);
    expect(maxIntervalFor(20, "MONTHS")).toBeLessThanOrEqual(18); // never jumps past deadline − 2
    expect(maxIntervalFor(5, "YEARS")).toBeLessThanOrEqual(3);
    let c = schedule(null, 3, t0, 10, "EXAM");
    c = schedule(c, 3, c.due, 9, "EXAM");
    expect(c.scheduledDays).toBeLessThanOrEqual(3);
  });
  it("long-term upkeep is at most every two months", () => {
    for (const goal of ["EXAM", "MONTHS", "YEARS"] as const) for (const d of [null, 30, 400]) expect(maxIntervalFor(d, goal)).toBeLessThanOrEqual(60);
  });
  it("rates an explanation from memory by the share of key points recalled", () => {
    expect(rateRecall(0)).toBe(1);
    expect(rateRecall(0.25)).toBe(1);
    expect(rateRecall(0.5)).toBe(2); // partial free recall is still a (hard-won) success
    expect(rateRecall(0.8)).toBe(3);
    expect(rateRecall(1)).toBe(4);
  });
  it("retrievability is 0.9 at t = stability and decays", () => {
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 2);
    expect(retrievability(10, 0)).toBe(1);
    expect(retrievability(10, 30)).toBeLessThan(0.85);
  });
  it("maps quiz outcomes to ratings", () => {
    expect(rateReview([{ correct: true, confidence: 3, latencyMs: 5000 }])).toBe(4);
    expect(rateReview([{ correct: true, confidence: 2 }])).toBe(3);
    expect(rateReview([{ correct: false }, { correct: true }])).toBe(2);
    expect(rateReview([{ correct: false }, { correct: false }, { correct: false }])).toBe(1);
    expect(ratePostLearn(3, 3)).toBe(3);
    expect(ratePostLearn(3, 5)).toBe(2);
    expect(ratePostLearn(2, 6)).toBe(1);
  });
  it("mastery needs knowledge, repetitions and stability", () => {
    expect(targetStability(null)).toBe(21);
    expect(targetStability(14)).toBe(4);
    expect(isMastered({ pKnown: 0.97, reps: 3, stability: 30 }, 21)).toBe(true);
    expect(isMastered({ pKnown: 0.97, reps: 2, stability: 30 }, 21)).toBe(false);
    expect(isMastered({ pKnown: 0.97, reps: 4, stability: 10 }, 21)).toBe(false);
    expect(isMastered({ pKnown: 0.5, reps: 4, stability: 30 }, 21)).toBe(false);
    expect(conceptProgress({ status: "MASTERED" }, 21)).toBe(1);
    expect(conceptProgress({ status: "REVIEWING", stability: 30, reps: 5 }, 21)).toBeLessThan(1);
    expect(conceptProgress({ status: "LOCKED" }, 21)).toBe(0);
  });
});

function chain(n: number): DConcept[] {
  return Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `C${i}`, milestoneId: `m${Math.floor(i / 4)}`, ordinal: i, prereqIds: i ? [`c${i - 1}`] : [], isFocus: false, isCore: true, difficulties: [1, 2, 3] }));
}
function runDiagnostic(concepts: DConcept[], knows: (c: DConcept) => boolean) {
  let s = initState(concepts);
  while (!shouldStop(s, concepts)) {
    const n = pickNext(s, concepts)!;
    const c = concepts.find((x) => x.id === n.conceptId)!;
    const correct = knows(c);
    s = applyAnswer(s, concepts, { conceptId: c.id, questionId: `q${s.asked}`, difficulty: n.difficulty, correct, idk: !correct, confidence: correct ? 3 : null, errorType: correct ? null : "MISSING_KNOWLEDGE" });
  }
  return s;
}

describe("adaptive diagnostic", () => {
  const concepts = chain(20);
  it("asks between 16 and 30 questions and never over-probes a concept", () => {
    const s = runDiagnostic(concepts, (c) => c.ordinal < 10);
    expect(s.asked).toBeGreaterThanOrEqual(16);
    expect(s.asked).toBeLessThanOrEqual(30);
    for (const p of Object.values(s.probes)) expect(p.correct + p.wrong).toBeLessThanOrEqual(2);
  });
  it("finds the knowledge boundary", () => {
    const s = runDiagnostic(concepts, (c) => c.ordinal < 10);
    const r = buildResult(s, concepts);
    const known = r.concepts.filter((c) => c.diagnosed === "KNOWN").map((c) => c.id);
    expect(known).toContain("c2");
    expect(known).not.toContain("c15");
    expect(["Beginner", "Intermediate"]).toContain(r.level);
  });
  it("rates an expert Advanced and a beginner Novice", () => {
    expect(buildResult(runDiagnostic(concepts, () => true), concepts).level).toBe("Advanced");
    expect(buildResult(runDiagnostic(concepts, () => false), concepts).level).toBe("Novice");
  });
  it("handles tiny topics", () => {
    const small = chain(4);
    expect(minQuestions(small)).toBeLessThanOrEqual(8);
    const s = runDiagnostic(small, () => true);
    expect(s.asked).toBeLessThanOrEqual(8);
  });
  it("adapts difficulty upward for strong learners", () => {
    let s = initState(concepts);
    const diffs: number[] = [];
    for (let i = 0; i < 6; i++) {
      const n = pickNext(s, concepts)!;
      diffs.push(n.difficulty);
      s = applyAnswer(s, concepts, { conceptId: n.conceptId, questionId: `q${i}`, difficulty: n.difficulty, correct: true, idk: false, confidence: 3 });
    }
    expect(diffs[0]).toBe(2);
    expect(diffs[diffs.length - 1]).toBe(3);
  });
});

function pc(n: number, est = 20): PConcept[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `c${i}`, milestoneId: `m${Math.floor(i / 3)}`, msOrdinal: Math.floor(i / 3), ordinal: i, estMinutes: est, inScope: true,
    prereqIds: i ? [`c${i - 1}`] : [], status: i === 0 ? "AVAILABLE" : "LOCKED", pKnown: 0.2, remainingFraction: 1, needsRelearn: false, card: null,
  }));
}
function input(over: Partial<PlannerInput> = {}): PlannerInput {
  const concepts = over.concepts ?? pc(6);
  const ms = [...new Set(concepts.map((c) => c.milestoneId))].map((id, i) => ({ id, ordinal: i, bossStatus: "LOCKED" }));
  return { today: "2026-03-02", startDate: "2026-03-02", deadline: "2026-04-30", availability: [0, 30, 30, 30, 30, 30, 0], blackouts: {}, concepts, milestones: ms, paceFactor: 1, ...over };
}

describe("planner", () => {
  it("respects daily budgets and rest days", () => {
    const out = plan(input());
    const byDay = new Map<string, number>();
    for (const t of out.tasks) byDay.set(t.date, (byDay.get(t.date) ?? 0) + t.estMinutes);
    for (const [d, m] of byDay) {
      expect([0, 6]).not.toContain(weekday(d));
      expect(m).toBeLessThanOrEqual(30 * 1.25 + 10);
    }
  });
  it("teaches prerequisites before dependents and schedules spaced reviews", () => {
    const out = plan(input());
    const firstLearn = new Map<string, string>();
    for (const t of out.tasks) if (t.type === "LEARN" && t.fraction > 0 && !firstLearn.has(t.conceptIds[0])) firstLearn.set(t.conceptIds[0], t.date);
    for (let i = 1; i < 6; i++) expect(firstLearn.get(`c${i}`)! >= firstLearn.get(`c${i - 1}`)!).toBe(true);
    const reviewsOfC0 = out.tasks.filter((t) => t.type === "REVIEW" && t.conceptIds.includes("c0")).map((t) => t.date);
    expect(reviewsOfC0.length).toBeGreaterThanOrEqual(2);
    const gaps = reviewsOfC0.map((d, i) => diffDays(i ? reviewsOfC0[i - 1] : firstLearn.get("c0")!, d));
    expect(gaps[0]).toBeGreaterThanOrEqual(1);
    expect(gaps[1]).toBeGreaterThanOrEqual(gaps[0]);
  });
  it("puts reviews before new learning within a day and adds milestone tests", () => {
    const out = plan(input());
    const days = new Map<string, string[]>();
    for (const t of out.tasks) days.set(t.date, [...(days.get(t.date) ?? []), t.type]);
    for (const types of days.values()) {
      const r = types.lastIndexOf("REVIEW");
      const l = types.indexOf("LEARN");
      if (r !== -1 && l !== -1) expect(r).toBeLessThan(l);
    }
    expect(out.tasks.filter((t) => t.type === "MILESTONE_TEST").length).toBe(2);
  });
  it("splits a long concept across days", () => {
    const out = plan(input({ concepts: pc(2, 90) }));
    const parts = out.tasks.filter((t) => t.type === "LEARN" && t.conceptIds[0] === "c0");
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.reduce((s, t) => s + t.fraction, 0)).toBeCloseTo(1, 5);
  });
  it("reaches a projected completion and reports feasibility", () => {
    const ok = plan(input());
    expect(ok.projectedCompletion).not.toBeNull();
    expect(["ON_TRACK", "TIGHT"]).toContain(ok.feasibility);
    const tight = plan(input({ concepts: pc(40, 60), deadline: "2026-03-20" }));
    expect(tight.feasibility).toBe("INFEASIBLE");
  });
  it("more daily time never finishes later, and recommends minutes for a deadline", () => {
    const a = plan(input({ uniformBudget: 20 }));
    const b = plan(input({ uniformBudget: 60 }));
    expect(b.projectedCompletion! <= a.projectedCompletion!).toBe(true);
    const e = estimate(input({ concepts: pc(12, 30), deadline: "2026-04-15" }));
    expect(e.recommendedDailyMinutes).not.toBeNull();
    expect(e.totalHours).toBeGreaterThan(3);
  });
  it("is deterministic", () => {
    expect(JSON.stringify(plan(input()))).toBe(JSON.stringify(plan(input())));
  });
  it("reflows after missed days: overdue reviews come first without flooding the day", () => {
    const cs = pc(12).map((c, i) => (i < 8 ? { ...c, status: "REVIEWING", pKnown: 0.9, card: { stability: 3, difficulty: 5, scheduledDays: 3, reps: 1, lapses: 0, state: 2, learningSteps: 0, dueDate: "2026-02-25", lastReviewDate: "2026-02-22" } } : { ...c, status: i === 8 ? "AVAILABLE" : "LOCKED" }));
    const out = plan(input({ concepts: cs, milestones: [0, 1, 2, 3].map((i) => ({ id: `m${i}`, ordinal: i, bossStatus: i < 2 ? "PASSED" : "LOCKED" })) }));
    const day1 = out.tasks.filter((t) => t.date === "2026-03-02");
    expect(day1[0].type).toBe("REVIEW");
    const reviewMin = day1.filter((t) => t.type === "REVIEW").reduce((s, t) => s + t.estMinutes, 0);
    expect(reviewMin).toBeLessThanOrEqual(13);
    expect(day1.some((t) => t.type === "LEARN")).toBe(true);
  });
  it("keeps work that is already locked in for today", () => {
    const out = plan(input({ lockedToday: [{ type: "LEARN", conceptIds: ["c0"], estMinutes: 20 }] }));
    expect(out.tasks.some((t) => t.type === "LEARN" && t.conceptIds[0] === "c0")).toBe(false);
    expect(out.tasks.some((t) => t.type === "REVIEW" && t.conceptIds.includes("c0"))).toBe(true);
  });
  it("honours CORE scope and one-off day overrides", () => {
    const cs = pc(6).map((c, i) => ({ ...c, inScope: i < 3 }));
    const out = plan(input({ concepts: cs, blackouts: { "2026-03-02": 0 } }));
    expect(out.tasks.every((t) => t.conceptIds.every((id) => ["c0", "c1", "c2"].includes(id)))).toBe(true);
    expect(out.tasks.some((t) => t.date === "2026-03-02")).toBe(false);
  });
});

describe("upkeep after mastery", () => {
  const mastered = (n: number): PConcept[] =>
    pc(n).map((c) => ({ ...c, status: "MASTERED", pKnown: 0.95, remainingFraction: 0, card: { stability: 30, difficulty: 5, scheduledDays: 14, reps: 4, lapses: 0, state: 2, learningSteps: 0, dueDate: "2026-03-05", lastReviewDate: "2026-02-19" } }));
  it("stops when nothing has to be remembered any longer", () => {
    expect(plan(input({ concepts: mastered(4), maintainUntil: null })).tasks).toHaveLength(0);
    expect(plan(input({ concepts: mastered(4), maintainUntil: "2026-03-01" })).tasks).toHaveLength(0);
  });
  it("keeps recalled concepts in the review rota until the retention goal is met", () => {
    const out = plan(input({ concepts: mastered(4), retain: "MONTHS", maintainUntil: "2026-06-30" }));
    expect(out.projectedCompletion).toBe("2026-03-02");
    expect(out.tasks.length).toBeGreaterThan(2);
    expect(out.tasks.every((t) => t.type === "REVIEW")).toBe(true);
    expect(out.tasks[0].date).toBe("2026-03-05");
    expect(out.tasks.every((t) => t.date <= "2026-06-30")).toBe(true);
    const c0 = out.tasks.filter((t) => t.conceptIds.includes("c0")).map((t) => t.date);
    for (let i = 1; i < c0.length; i++) expect(diffDays(c0[i - 1], c0[i])).toBeLessThanOrEqual(60 + 3); // +3: weekend rest days
    expect(out.totalMinutes).toBe(0); // upkeep is not counted as time still needed to reach mastery
  });
  it("gives every learned concept its first review the next study day", () => {
    const out = plan(input({ availability: [30, 30, 30, 30, 30, 30, 30] }));
    const learn = out.tasks.find((t) => t.type === "LEARN" && t.conceptIds[0] === "c0")!;
    const review = out.tasks.find((t) => t.type === "REVIEW" && t.conceptIds.includes("c0"))!;
    expect(diffDays(learn.date, review.date)).toBe(1);
  });
});

describe("gamification", () => {
  it("levels up with xp", () => {
    expect(levelInfo(0).level).toBe(1);
    expect(levelInfo(150).level).toBe(2);
    expect(levelInfo(5000).level).toBeGreaterThan(8);
  });
  it("streaks: extend once a day, earn a freeze every 7 days", () => {
    let s = { currentStreak: 6, longestStreak: 6, streakFreezes: 0, lastActiveDate: "2026-01-06" as string | null };
    const r = streakOnActivity(s, "2026-01-07");
    expect(r.currentStreak).toBe(7);
    expect(r.earnedFreeze).toBe(true);
    s = r;
    expect(streakOnActivity(s, "2026-01-07").currentStreak).toBe(7);
  });
  it("rest days are neutral, freezes protect, otherwise the streak resets", () => {
    const s = { currentStreak: 5, longestStreak: 5, streakFreezes: 1, lastActiveDate: "2026-01-06" };
    expect(streakOnDayEnd(s, { wasStudyDay: false, wasActive: false }).currentStreak).toBe(5);
    const f = streakOnDayEnd(s, { wasStudyDay: true, wasActive: false });
    expect(f.currentStreak).toBe(5);
    expect(f.streakFreezes).toBe(0);
    expect(streakOnDayEnd(f, { wasStudyDay: true, wasActive: false }).currentStreak).toBe(0);
  });
  it("always offers three quests", () => {
    expect(generateQuests({ tasks: 3, reviewConcepts: 4, budgetMinutes: 30, seed: 1 }).length).toBe(3);
    expect(generateQuests({ tasks: 0, reviewConcepts: 0, budgetMinutes: 0, seed: 2 }).length).toBe(3);
  });
  it("send-time learning prefers slots that worked", () => {
    const rand = seededRandom(7);
    let hits = 0;
    for (let i = 0; i < 200; i++) if (pickSlot([{ slot: 1, alpha: 30, beta: 2 }, { slot: 2, alpha: 2, beta: 30 }], rand, [1, 2]) === 1) hits++;
    expect(hits).toBeGreaterThan(180);
  });
});

describe("notification policy", () => {
  const topic = { id: "t", title: "Stats", emoji: "📘", preferredStartMin: 1080, pendingTasks: 2, pendingReviewConcepts: 3, pendingMinutes: 20, nextConceptName: "Bayes", missedStudyDays: 0 };
  const base: NotifyInput = { nowMin: 1085, today: "2026-01-05", dayIndex: 20000, quietStartMin: 1320, quietEndMin: 480, maxPerDay: 3, sentToday: [], minutesSinceLastActivity: null, activeToday: false, streak: 0, backoff: false, casualSlot: 1, topics: [topic] };
  it("sends the daily plan at the preferred time", () => {
    expect(decide(base)?.type).toBe("DAILY_PLAN");
    expect(decide({ ...base, nowMin: 600 })?.type).not.toBe("DAILY_PLAN");
  });
  it("respects quiet hours, caps, spacing and recent activity", () => {
    expect(inQuietHours(1400, 1320, 480)).toBe(true);
    expect(decide({ ...base, nowMin: 1400 })).toBeNull();
    expect(decide({ ...base, sentToday: [{ type: "X", topicId: null, minutesAgo: 500 }, { type: "Y", topicId: null, minutesAgo: 400 }, { type: "Z", topicId: null, minutesAgo: 300 }] })).toBeNull();
    expect(decide({ ...base, sentToday: [{ type: "X", topicId: null, minutesAgo: 30 }] })).toBeNull();
    expect(decide({ ...base, minutesSinceLastActivity: 10 })).toBeNull();
    expect(decide({ ...base, topics: [{ ...topic, pendingTasks: 0 }] })).toBeNull();
  });
  it("follows up on waiting reviews, protects streaks, welcomes people back", () => {
    expect(decide({ ...base, nowMin: 1300, sentToday: [{ type: "DAILY_PLAN", topicId: "t", minutesAgo: 250 }] })?.type).toBe("REVIEW_DUE");
    expect(decide({ ...base, nowMin: 1200, streak: 4, sentToday: [{ type: "DAILY_PLAN", topicId: "t", minutesAgo: 200 }] })?.type).toBe("STREAK_RISK");
    expect(decide({ ...base, topics: [{ ...topic, missedStudyDays: 3 }] })?.type).toBe("COMEBACK");
  });
  it("sends casual nudges only in the learned slot and not during back-off", () => {
    const morning = { ...base, nowMin: 700, topics: [{ ...topic, preferredStartMin: 1200 }] };
    expect(decide(morning)?.type).toBe("CASUAL_NUDGE");
    expect(decide({ ...morning, backoff: true })).toBeNull();
    expect(decide({ ...morning, casualSlot: 3 })).toBeNull();
  });
});

describe("reminders follow the method", () => {
  const topic = { id: "t", title: "Stats", emoji: "📘", preferredStartMin: 1080, pendingTasks: 2, pendingReviewConcepts: 3, pendingMinutes: 12, nextConceptName: "Bayes", missedStudyDays: 0 };
  const base: NotifyInput = { nowMin: 1085, today: "2026-01-05", dayIndex: 20000, quietStartMin: 1320, quietEndMin: 480, maxPerDay: 3, sentToday: [], minutesSinceLastActivity: null, activeToday: false, streak: 0, backoff: false, casualSlot: 1, topics: [topic] };
  it("leads with the day-after recall when one is due", () => {
    const n = decide({ ...base, topics: [{ ...topic, day1Reviews: 1, day1Name: "Bayes' theorem" }] })!;
    expect(n.type).toBe("DAILY_PLAN");
    expect(n.title).toContain("Bayes' theorem");
    expect(n.body).toMatch(/yesterday/);
    expect(decide({ ...base, topics: [{ ...topic, day1Reviews: 3, day1Name: "x" }] })!.title).toContain("yesterday's 3 ideas");
  });
  it("calls the final recall before a deadline, and puts sleep before cramming", () => {
    const n = decide({ ...base, topics: [{ ...topic, daysToDeadline: 2, day1Reviews: 1, day1Name: "x" }] })!;
    expect(n.title).toMatch(/2 days to go: final recall/);
    expect(n.body).toMatch(/sleep/);
    expect(decide({ ...base, topics: [{ ...topic, daysToDeadline: 20 }] })!.title).not.toMatch(/final recall/);
  });
  it("still respects quiet hours and the daily limit", () => {
    const t = { ...topic, day1Reviews: 2, day1Name: "x" };
    expect(decide({ ...base, nowMin: 1400, topics: [t] })).toBeNull();
    expect(decide({ ...base, topics: [t], sentToday: [{ type: "DAILY_PLAN", topicId: "t", minutesAgo: 30 }] })).toBeNull();
  });
});

describe("dates", () => {
  it("adds and diffs days", () => {
    expect(addDays("2026-02-27", 3)).toBe("2026-03-02");
    expect(diffDays("2026-03-01", "2026-03-11")).toBe(10);
  });
});

import { groupChapters, groupTitle, windowsOf, structure, type Chapter } from "@/server/ingestion/parse";
import { splitTopics } from "@/lib/topics";
import { encryptSecret, decryptSecret } from "@/server/llm/secret";

describe("splitting material into quests", () => {
  const ch = (title: string, words: number): Chapter => ({ title, sections: [{ title: null, paras: [{ text: Array(words).fill("w").join(" "), page: null }] }] });
  it("keeps small material in one quest", () => {
    expect(groupChapters([ch("A", 900), ch("B", 1200), ch("C", 800)], 8000, 600)).toHaveLength(1);
  });
  it("turns a 20-chapter book into chapter-sized quests, in order, without cutting a chapter", () => {
    const book = Array.from({ length: 20 }, (_, i) => ch(`Chapter ${i + 1}`, 5000));
    const groups = groupChapters(book, 8000, 600);
    expect(groups).toHaveLength(20);
    expect(groups.flat().map((c) => c.title)).toEqual(book.map((c) => c.title));
    expect(groupChapters([ch("Huge", 30000)], 8000, 600)).toHaveLength(1);
  });
  it("packs short chapters together and folds a tiny tail into the previous quest", () => {
    const groups = groupChapters([ch("A", 3000), ch("B", 3000), ch("C", 3000), ch("D", 3000), ch("E", 300)], 8000, 600);
    expect(groups.map((g) => g.map((c) => c.title).join(""))).toEqual(["AB", "CDE"]);
    expect(groupTitle(groups[0])).toBe("A → B");
    expect(groupTitle([ch("Only", 10)])).toBe("Only");
  });
  it("is stable: a part that is ingested again is not split further", () => {
    const groups = groupChapters(Array.from({ length: 6 }, (_, i) => ch(`C${i}`, 3500)), 8000, 600);
    for (const g of groups) expect(groupChapters(g, 8000, 600)).toHaveLength(1);
  });
  it("splits real text on chapter headings", () => {
    const text = Array.from({ length: 4 }, (_, i) => `# Topic ${i + 1}\n\n${Array(4000).fill("word").join(" ")}.`).join("\n\n");
    const chapters = structure(text.split("\n").map((t) => ({ text: t, page: null })), "Book");
    expect(groupChapters(chapters, 8000, 600).map((g) => g.length)).toEqual([2, 2]);
  });
  it("reads a long chapter in windows that each fit one model call", () => {
    const w = windowsOf([9000, 9000, 9000, 30000, 100], (n) => n, 22000);
    expect(w).toEqual([[9000, 9000], [9000], [30000], [100]]);
  });
});

describe("quest names that hold several topics", () => {
  it("spots them", () => {
    expect(splitTopics("Docker and AWS")).toEqual(["Docker", "AWS"]);
    expect(splitTopics("Docker, Kubernetes & Terraform")).toEqual(["Docker", "Kubernetes", "Terraform"]);
  });
  it("leaves single topics alone", () => {
    expect(splitTopics("Bayesian statistics")).toEqual([]);
    expect(splitTopics("Understanding Android")).toEqual([]);
  });
});

describe("stored API keys", () => {
  it("round-trips and does not contain the key", () => {
    const enc = encryptSecret("sk-secret-value-1234");
    expect(enc).not.toContain("sk-secret");
    expect(decryptSecret(enc)).toBe("sk-secret-value-1234");
    expect(decryptSecret("v1.bad.bad.bad")).toBeNull();
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"));
  });
});