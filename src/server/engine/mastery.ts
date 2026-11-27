import { CFG } from "./config";

export type AnswerEvidence = { correct: boolean; idk?: boolean; confidence?: number | null; learning?: boolean };

/** Bayesian Knowledge Tracing update for one answered question. */
export function bktUpdate(p: number, a: AnswerEvidence): number {
  const slip = CFG.bkt.slip;
  let guess: number = CFG.bkt.guess;
  if (a.idk) guess = 0.05; // "I don't know" is strong evidence of not knowing
  else if (a.correct && a.confidence === 1) guess = 0.5; // a lucky guess is weak evidence
  const post = a.correct
    ? (p * (1 - slip)) / (p * (1 - slip) + (1 - p) * guess)
    : (p * slip) / (p * slip + (1 - p) * (1 - guess));
  const out = a.learning ? post + (1 - post) * CFG.bkt.transit : post;
  return clamp01(out);
}

/** Weak evidence from a self-reported study session (the quiz that follows is the real evidence). */
export function studyEvidence(p: number, coverage: number, confidence: number): number {
  const f = 0.6 + 0.1 * Math.min(5, Math.max(1, confidence));
  return clamp01(p + (1 - p) * 0.25 * Math.min(1, Math.max(0, coverage)) * f);
}

export type ErrorType = "SLIP" | "MISCONCEPTION" | "MISSING_KNOWLEDGE";

/** Tell apart mistakes from missing knowledge. */
export function classifyError(a: { idk: boolean; confidence?: number | null; distractorMisconception?: string | null; pKnownBefore: number }): ErrorType {
  if (a.idk || a.confidence === 1) return "MISSING_KNOWLEDGE";
  if (a.pKnownBefore >= 0.85) return "SLIP";
  if (a.confidence === 3 || a.distractorMisconception) return "MISCONCEPTION";
  return "MISSING_KNOWLEDGE";
}

export const clamp01 = (x: number) => Math.min(0.995, Math.max(0.005, x));
