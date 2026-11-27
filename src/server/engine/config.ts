// All tunable learning parameters in one place. See docs/BUILD_PLAN.md §3 for the research behind each.
export const CFG = {
  bkt: { slip: 0.1, guess: 0.25, transit: 0.15 },
  unlockThreshold: 0.8, // prerequisites need P(known) >= this (or to have been learned)
  mastery: { pKnown: 0.75, minReps: 3, targetStabilityDays: 21, minTargetStabilityDays: 4 },
  srs: { retention: 0.9, maxInterval: 365, deadlineIntervalShare: 0.35 },
  quiz: {
    postLearn: { needCorrect: 3, maxQuestions: 6 }, // successive relearning: 3 correct to lock it in
    review: { needCorrect: 1, maxQuestions: 3 }, // 1 correct recall per relearning session
    boss: { perConcept: 2, min: 6, max: 14, pass: 0.7 },
  },
  diagnostic: { min: 16, max: 30, stableWindow: 4, uncertaintyStop: 0.12, maxProbesPerConcept: 2 },
  plan: {
    reviewMinutes: 1.5,
    reviewShare: 0.4,
    bossMinutes: 10,
    relearnMinutes: 8,
    minLearnSlice: 10,
    maxReviewPerTask: 10,
    horizonDays: 730,
  },
  notify: { minGapMin: 180, slots: [[420, 600], [660, 840], [900, 1080], [1080, 1260]] as [number, number][] },
  streak: { freezeEvery: 7, maxFreezes: 2 },
} as const;

export type Rating = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy
