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

/**
 * Largest allowed gap before the next review. With a deadline we keep gaps to a share of the time left
 * (Cepeda et al. 2008: the best gap is a fraction of how long you need to remember).
 */
export function maxIntervalFor(daysToDeadline: number | null): number {
  if (daysToDeadline == null || daysToDeadline <= 0) return CFG.srs.maxInterval;
  return Math.min(CFG.srs.maxInterval, Math.max(1, Math.ceil(daysToDeadline * CFG.srs.deadlineIntervalShare)));
}

/** Apply a rating; pass `card = null` for the first rating right after learning. */
export function schedule(card: Card | null, rating: Rating, now: Date, daysToDeadline: number | null = null): Card {
  const f = scheduler(maxIntervalFor(daysToDeadline));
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

export function isMastered(c: { pKnown: number; reps: number; stability: number | null | undefined }, target: number): boolean {
  return c.pKnown >= CFG.mastery.pKnown && c.reps >= CFG.mastery.minReps && (c.stability ?? 0) >= target;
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
