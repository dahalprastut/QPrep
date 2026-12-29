// All tunable learning parameters in one place. See docs/BUILD_PLAN.md §3 for the research behind each.
export const CFG = {
  bkt: { slip: 0.1, guess: 0.25, transit: 0.15 },
  unlockThreshold: 0.8, // prerequisites need P(known) >= this (or to have been learned)
  // Mastered = recalled cleanly after a real gap (about a week, shorter only when the deadline is very close).
  // Recalling something a day or two after learning it shows it was learned, not that it will last.
  mastery: { pKnown: 0.75, minReps: 3, targetStabilityDays: 21, minTargetStabilityDays: 4, provenGapDays: 7, provenGapShare: 0.15 },
  // Spacing. The gap before the next review is the smallest of: what the memory model (FSRS) asks for, the
  // ladder for this review number, and the share of the time the knowledge still has to last (srs.gapShare).
  srs: {
    retention: 0.9,
    maxInterval: 365,
    ladder: [1, 3, 7, 14, 30, 60], // longest gap after the n-th successful recall; the first review is the next day
    maintenanceMaxDays: 60, // long-term upkeep: at least every two months
    finalReviewLeadDays: 2, // every concept is recalled once more this close to the deadline
    retainDays: { EXAM: 0, MONTHS: 90, YEARS: 365 }, // how long past the deadline the knowledge has to last
  },
  // Free recall ("explain it from memory"): share of key points needed to count as recalled / as a strong recall.
  recall: { pass: 0.5, good: 0.8, easy: 0.95, minRepsForReview: 2 },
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
    upkeepHorizonDays: 130, // how far ahead upkeep reviews are laid out once everything is mastered
  },
  notify: { minGapMin: 180, slots: [[420, 600], [660, 840], [900, 1080], [1080, 1260]] as [number, number][] },
  streak: { freezeEvery: 7, maxFreezes: 2 },
  // A quest should be one chapter-sized piece of work. Bigger material is split into several quests in one subject.
  ingest: {
    maxWordsPerQuest: 8000, minTailWords: 600, extractWindowChars: 22000,
    // Imported wiki folders: short pages of one topic share a chapter up to wikiChapterWords; a page longer than
    // wikiMaxChapterWords is split into several chapters (it then still fits in one extraction window).
    wikiChapterWords: 1500, wikiMaxChapterWords: 2500, wikiMaxWords: 400_000,
  },
} as const;

export type Rating = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy
