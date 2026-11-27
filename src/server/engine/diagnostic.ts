import { CFG } from "./config";
import { bktUpdate, clamp01 } from "./mastery";

/**
 * Adaptive skill check. The engine (not the LLM) picks which concept and difficulty to ask next,
 * spreads evidence through the prerequisite graph, and stops once more questions would not change the plan.
 */
export type DConcept = {
  id: string;
  name: string;
  milestoneId: string;
  ordinal: number;
  prereqIds: string[];
  isFocus: boolean;
  isCore: boolean;
  difficulties: number[]; // question difficulties available in the bank
};

export type ProbeInfo = { correct: number; wrong: number; errors: string[]; misconceptions: string[] };

export type DState = {
  p: Record<string, number>;
  probes: Record<string, ProbeInfo>;
  ability: number;
  asked: number;
  classHistory: string[];
  askedQuestionIds: string[];
};

type Graph = { ancestors: Map<string, Map<string, number>>; descendants: Map<string, Map<string, number>>; depth: Map<string, number> };

export function buildGraph(concepts: DConcept[]): Graph {
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const children = new Map<string, string[]>();
  for (const c of concepts) for (const p of c.prereqIds) if (byId.has(p)) children.set(p, [...(children.get(p) ?? []), c.id]);
  const bfs = (start: string, next: (id: string) => string[]) => {
    const dist = new Map<string, number>();
    let frontier = [start];
    let d = 0;
    while (frontier.length) {
      d++;
      const nf: string[] = [];
      for (const id of frontier)
        for (const n of next(id))
          if (!dist.has(n) && n !== start) {
            dist.set(n, d);
            nf.push(n);
          }
      frontier = nf;
    }
    return dist;
  };
  const ancestors = new Map<string, Map<string, number>>();
  const descendants = new Map<string, Map<string, number>>();
  const depth = new Map<string, number>();
  for (const c of concepts) {
    const a = bfs(c.id, (id) => (byId.get(id)?.prereqIds ?? []).filter((x) => byId.has(x)));
    ancestors.set(c.id, a);
    descendants.set(c.id, bfs(c.id, (id) => children.get(id) ?? []));
    depth.set(c.id, a.size ? Math.max(...a.values()) : 0);
  }
  return { ancestors, descendants, depth };
}

export function initState(concepts: DConcept[]): DState {
  const g = buildGraph(concepts);
  const p: Record<string, number> = {};
  for (const c of concepts) p[c.id] = Math.max(0.3, 0.5 - 0.04 * (g.depth.get(c.id) ?? 0));
  return { p, probes: {}, ability: 0, asked: 0, classHistory: [], askedQuestionIds: [] };
}

const uncertainty = (p: number) => 1 - Math.abs(2 * p - 1);
const klass = (p: number) => (p >= 0.8 ? "K" : p <= 0.3 ? "G" : "U");
const DIFF_RATING: Record<number, number> = { 1: -1, 2: 0, 3: 1 };

export function minQuestions(concepts: DConcept[]): number {
  return Math.min(CFG.diagnostic.min, Math.max(6, concepts.length * 2 - 2));
}

function pickDifficulty(ability: number, available: number[]): number {
  const opts = available.length ? available : [2];
  return [...opts].sort((a, b) => Math.abs(DIFF_RATING[a] - ability) - Math.abs(DIFF_RATING[b] - ability))[0];
}

export function pickNext(state: DState, concepts: DConcept[]): { conceptId: string; difficulty: number } | null {
  const g = buildGraph(concepts);
  const eligible = concepts.filter((c) => {
    const pr = state.probes[c.id];
    return (pr ? pr.correct + pr.wrong : 0) < CFG.diagnostic.maxProbesPerConcept && c.difficulties.length > 0;
  });
  if (!eligible.length) return null;
  const sorted = [...concepts].sort((a, b) => a.ordinal - b.ordinal);
  // Anchors: the first three questions sample the start, middle and end of the material.
  if (state.asked < 3) {
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * [0.25, 0.55, 0.85][state.asked]));
    const anchor = sorted[idx];
    if (eligible.includes(anchor) && !state.probes[anchor.id]) return { conceptId: anchor.id, difficulty: pickDifficulty(state.ability, anchor.difficulties) };
  }
  const probedMilestones = new Set(concepts.filter((c) => state.probes[c.id]).map((c) => c.milestoneId));
  let best: DConcept | null = null;
  let bestScore = -1;
  for (const c of eligible) {
    const impact = 1 + 0.15 * (g.descendants.get(c.id)?.size ?? 0) + (c.isFocus ? 1 : 0) + (c.isCore ? 0.5 : 0);
    const coverage = probedMilestones.has(c.milestoneId) ? 1 : 1.3;
    const repeat = state.probes[c.id] ? 0.6 : 1;
    const score = (0.05 + uncertainty(state.p[c.id])) * impact * coverage * repeat;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  if (!best) return null;
  return { conceptId: best.id, difficulty: pickDifficulty(state.ability, best.difficulties) };
}

export type DAnswer = {
  conceptId: string;
  questionId: string;
  difficulty: number;
  correct: boolean;
  idk: boolean;
  confidence: number | null;
  errorType?: string | null;
  misconception?: string | null;
};

export function applyAnswer(state: DState, concepts: DConcept[], a: DAnswer): DState {
  const g = buildGraph(concepts);
  const p = { ...state.p };
  p[a.conceptId] = bktUpdate(p[a.conceptId], { correct: a.correct, idk: a.idk, confidence: a.confidence });
  // Knowledge has structure: a correct answer makes prerequisites more likely known; a miss makes dependents less likely.
  if (a.correct && a.confidence !== 1) {
    for (const [id, k] of g.ancestors.get(a.conceptId) ?? []) p[id] = clamp01(p[id] + (1 - p[id]) * 0.35 * Math.pow(0.7, k - 1) * (a.difficulty / 3));
  } else if (!a.correct) {
    for (const [id, k] of g.descendants.get(a.conceptId) ?? []) p[id] = clamp01(p[id] * (1 - 0.3 * Math.pow(0.7, k - 1)));
  }
  const probes = { ...state.probes };
  const pr = { ...(probes[a.conceptId] ?? { correct: 0, wrong: 0, errors: [], misconceptions: [] }) };
  if (a.correct) pr.correct++;
  else {
    pr.wrong++;
    if (a.errorType) pr.errors = [...pr.errors, a.errorType];
    if (a.misconception) pr.misconceptions = [...new Set([...pr.misconceptions, a.misconception])];
  }
  probes[a.conceptId] = pr;
  const K = state.asked < 10 ? 0.4 : 0.2;
  const expected = 1 / (1 + Math.exp(-(state.ability - DIFF_RATING[a.difficulty])));
  const ability = state.ability + K * ((a.correct ? 1 : 0) - expected) * 2;
  const sig = concepts.map((c) => klass(p[c.id])).join("");
  return { p, probes, ability, asked: state.asked + 1, classHistory: [...state.classHistory, sig], askedQuestionIds: [...state.askedQuestionIds, a.questionId] };
}

function meanUncertainty(state: DState, concepts: DConcept[]): number {
  const rel = concepts.filter((c) => c.isCore || c.isFocus);
  const list = rel.length ? rel : concepts;
  return list.reduce((s, c) => s + uncertainty(state.p[c.id]), 0) / Math.max(1, list.length);
}

export function shouldStop(state: DState, concepts: DConcept[]): boolean {
  if (state.asked >= CFG.diagnostic.max) return true;
  if (!pickNext(state, concepts)) return true;
  if (state.asked < minQuestions(concepts)) return false;
  const h = state.classHistory;
  const w = CFG.diagnostic.stableWindow;
  const stable = h.length > w && h.slice(-w - 1).every((s) => s === h[h.length - 1]);
  return stable || meanUncertainty(state, concepts) < CFG.diagnostic.uncertaintyStop;
}

/** 0..1 "how sure are we about your level" for the evidence meter. */
export function evidence(state: DState, concepts: DConcept[]): number {
  const byCount = state.asked / Math.max(1, minQuestions(concepts));
  const byCertainty = 1 - meanUncertainty(state, concepts);
  return Math.max(0.03, Math.min(0.97, 0.65 * Math.min(1, byCount) + 0.35 * byCertainty));
}

export type DiagnosedConcept = { id: string; name: string; p: number; diagnosed: "KNOWN" | "GAP" | "MISCONCEPTION" | "UNPROBED"; misconceptions: string[]; probed: boolean };

export type DiagnosticResult = {
  level: "Novice" | "Beginner" | "Intermediate" | "Advanced";
  meanKnown: number;
  asked: number;
  correct: number;
  concepts: DiagnosedConcept[];
  strengths: string[];
  gaps: string[]; // prerequisite gaps first
  misconceptions: { concept: string; tags: string[] }[];
  missing: string[];
  slips: string[];
};

export function buildResult(state: DState, concepts: DConcept[]): DiagnosticResult {
  const g = buildGraph(concepts);
  const out: DiagnosedConcept[] = concepts.map((c) => {
    const pr = state.probes[c.id];
    const p = state.p[c.id];
    const hasMis = !!pr && pr.errors.includes("MISCONCEPTION");
    const diagnosed = hasMis && p < 0.8 ? "MISCONCEPTION" : p >= 0.8 ? "KNOWN" : pr || p <= 0.35 ? "GAP" : "UNPROBED";
    return { id: c.id, name: c.name, p, diagnosed, misconceptions: pr?.misconceptions ?? [], probed: !!pr };
  });
  const core = concepts.filter((c) => c.isCore);
  const list = core.length ? core : concepts;
  const meanKnown = list.reduce((s, c) => s + state.p[c.id], 0) / Math.max(1, list.length);
  const level = meanKnown < 0.3 ? "Novice" : meanKnown < 0.5 ? "Beginner" : meanKnown < 0.75 ? "Intermediate" : "Advanced";
  const name = (id: string) => concepts.find((c) => c.id === id)!.name;
  const ord = (id: string) => concepts.find((c) => c.id === id)!.ordinal;
  const gapList = out
    .filter((c) => c.diagnosed === "GAP" || c.diagnosed === "MISCONCEPTION")
    .sort((a, b) => (g.descendants.get(b.id)?.size ?? 0) - (g.descendants.get(a.id)?.size ?? 0) || ord(a.id) - ord(b.id));
  const probes = Object.values(state.probes);
  return {
    level,
    meanKnown,
    asked: state.asked,
    correct: probes.reduce((s, p) => s + p.correct, 0),
    concepts: out,
    strengths: out.filter((c) => c.diagnosed === "KNOWN").sort((a, b) => ord(a.id) - ord(b.id)).map((c) => c.name),
    gaps: gapList.map((c) => c.name),
    misconceptions: Object.entries(state.probes)
      .filter(([, p]) => p.errors.includes("MISCONCEPTION"))
      .map(([id, p]) => ({ concept: name(id), tags: p.misconceptions })),
    missing: Object.entries(state.probes).filter(([, p]) => p.errors.includes("MISSING_KNOWLEDGE")).map(([id]) => name(id)),
    slips: Object.entries(state.probes).filter(([, p]) => p.errors.includes("SLIP")).map(([id]) => name(id)),
  };
}
