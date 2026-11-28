import { fsrs, generatorParameters, createEmptyCard, Rating as FR, type Card as FCard } from "ts-fsrs";
import { CFG, type Rating } from "./config";

export type Card = {
  due: Date;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: number;
  learningSteps: number;
  lastReview: Date | null;
};

const DECAY = 0.1542; // FSRS-6 default decay (w20)
const FACTOR = Math.pow(0.9, -1 / DECAY) - 1;

/** Probability of recall after `elapsedDays` for a memory with the given stability. */
export function retrievability(stability: number | null | undefined, elapsedDays: number): number {
  if (!stability || stability <= 0) return 0;
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / stability, -DECAY);
}

const schedulers = new Map<string, ReturnType<typeof fsrs>>();
function scheduler(maxInterval: number) {
  const key = String(maxInterval);
  let s = schedulers.get(key);
  if (!s) {
    s = fsrs(generatorParameters({ request_retention: CFG.srs.retention, maximum_interval: maxInterval, enable_fuzz: false, enable_short_term: false }));
    schedulers.set(key, s);
  }
  return s;
}

export type RetainGoal = "EXAM" | "MONTHS" | "YEARS";
export const retainGoalOf = (v: string | null | undefined): RetainGoal => (v === "EXAM" || v === "YEARS" ? v : "MONTHS");

/**
 * Best review gap as a share of how long the knowledge has to last (Cepeda et al., 2008): the share shrinks as
 * the horizon grows, from about a quarter for a week, through ~30% for one to two months, to under 10% for a year.
 */
export function gapShare(horizonDays: number): number {
  const h = Math.max(1, horizonDays);
  if (h <= 7) return 0.25;
  if (h <= 35) return 0.25 + (0.05 * (h - 7)) / 28;
  if (h <= 70) return 0.3;
  if (h >= 365) return 0.07;
  return 0.3 - 0.23 * (Math.log(h / 70) / Math.log(365 / 70));
}

/**
 * Longest allowed gap before the next review.
 * - `reps`: the rung of the review ladder to use. The ladder keeps early reviews close (day 1 after a night's sleep, then
 *   about day 3-4, a week, two weeks, a month).
 * - The horizon (days to the deadline plus how long it must last afterwards) sets the ridgeline cap.
 * - Before a deadline, the gap never jumps past the final review a couple of days before it.
 */
export function maxIntervalFor(daysToDeadline: number | null, retain: RetainGoal = "MONTHS", reps: number = CFG.srs.ladder.length): number {
  const ahead = daysToDeadline != null && daysToDeadline > 0 ? daysToDeadline : 0;
  const horizon = ahead + CFG.srs.retainDays[retain] || 30;
  let cap = Math.min(CFG.srs.maxInterval, CFG.srs.maintenanceMaxDays, Math.ceil(horizon * gapShare(horizon)));
  cap = Math.min(cap, CFG.srs.ladder[Math.min(CFG.srs.ladder.length - 1, Math.max(0, reps))]);
  if (ahead > CFG.srs.finalReviewLeadDays + 1) cap = Math.min(cap, ahead - CFG.srs.finalReviewLeadDays);
  return Math.max(1, cap);
}

/** Apply a rating; pass `card = null` for the first rating right after learning. */
/** `capDays`: an extra upper bound on the gap, used while a concept is not yet mastered. */
export function schedule(card: Card | null, rating: Rating, now: Date, daysToDeadline: number | null = null, retain: RetainGoal = "MONTHS", capDays: number = Infinity): Card {
  // Tune the gap by how the recall went: effortless → one rung longer, effortful → the same rung again,
  // failed → back to the next-day rung. FSRS may still ask for something shorter.
  const rung = card ? Math.max(0, CFG.srs.ladder.findIndex((d) => d >= card.scheduledDays)) : -1;
  const f = scheduler(Math.max(1, Math.min(capDays, maxIntervalFor(daysToDeadline, retain, !card || rating === 1 ? 0 : rating === 2 ? rung : rung + 1))));
  const base: FCard = card
    ? ({
        due: card.due,
        stability: card.stability,
        difficulty: card.difficulty,
        elapsed_days: 0,
        scheduled_days: card.scheduledDays,
        reps: card.reps,
        lapses: card.lapses,
        learning_steps: card.learningSteps,
        state: card.state,
        last_review: card.lastReview ?? undefined,
      } as FCard)
    : createEmptyCard(now);
  const fr = rating === 1 ? FR.Again : rating === 2 ? FR.Hard : rating === 3 ? FR.Good : FR.Easy;
  const next = f.next(base, now, fr).card;
  const days = Math.max(1, next.scheduled_days);
  return {
    due: new Date(now.getTime() + days * 86400000),
    stability: next.stability,
    difficulty: next.difficulty,
    scheduledDays: days,
    reps: next.reps,
    lapses: next.lapses,
    state: next.state as number,
    learningSteps: next.learning_steps ?? 0,
    lastReview: now,
  };
}

/** Rating for a review of one concept: questions are asked until the first correct answer (max 3). */
export function rateReview(attempts: { correct: boolean; confidence?: number | null; latencyMs?: number }[]): Rating {
  const firstCorrect = attempts.findIndex((a) => a.correct);
  if (firstCorrect === -1) return 1;
  const a = attempts[firstCorrect];
  if (firstCorrect > 0 || a.confidence === 1) return 2;
  if (a.confidence === 3 && (a.latencyMs ?? 99999) < 20000) return 4;
  return 3;
}

/**
 * Rating for a free-recall review ("explain it from memory"): the share of key points the explanation contained.
 * Free recall is harder than picking an option, so a partial explanation still counts as a (hard-won) success.
 */
export function rateRecall(score: number): Rating {
  if (score >= CFG.recall.easy) return 4;
  if (score >= CFG.recall.good) return 3;
  if (score >= CFG.recall.pass) return 2;
  return 1;
}

/** Rating for the quiz right after learning (3 correct needed, max 6 questions). */
export function ratePostLearn(correct: number, asked: number): Rating {
  if (asked === 0) return 1;
  const score = correct / asked;
  if (correct < CFG.quiz.postLearn.needCorrect) return 1;
  if (score >= 0.9) return 3;
  if (score >= 0.6) return 2;
  return 2;
}

/** How stable a memory must be to count as mastered; shorter deadlines need shorter (but still spaced) retention. */
export function targetStability(windowDays: number | null): number {
  if (windowDays == null) return CFG.mastery.targetStabilityDays;
  return Math.min(CFG.mastery.targetStabilityDays, Math.max(CFG.mastery.minTargetStabilityDays, windowDays * 0.25));
}

/** The gap a concept must survive before it can count as mastered. */
export function provenGap(windowDays: number | null): number {
  if (windowDays == null) return CFG.mastery.provenGapDays;
  return Math.min(CFG.mastery.provenGapDays, Math.max(2, Math.round(windowDays * CFG.mastery.provenGapShare)));
}

/** `gapDays`: days since the previous review at the moment of this successful recall. */
export function isMastered(c: { pKnown: number; reps: number; stability: number | null | undefined; gapDays?: number }, target: number, minGap = 0): boolean {
  return c.pKnown >= CFG.mastery.pKnown && c.reps >= CFG.mastery.minReps && (c.stability ?? 0) >= target && (c.gapDays ?? Infinity) >= minGap;
}

/** 0..1 progress of a single concept; the topic's progress is the average over concepts in scope. */
export function conceptProgress(
  c: { status: string; stability?: number | null; remainingFraction?: number; reps?: number },
  target: number,
): number {
  switch (c.status) {
    case "MASTERED":
      return 1;
    case "REVIEWING": {
      const s = Math.min(1, (c.stability ?? 0) / target);
      const r = Math.min(1, (c.reps ?? 0) / CFG.mastery.minReps);
      return Math.min(0.95, 0.4 + 0.55 * Math.min(s, r));
    }
    case "LEARNING":
      return 0.1 + 0.2 * (1 - Math.min(1, Math.max(0, c.remainingFraction ?? 1)));
    default:
      return 0;
  }
}
