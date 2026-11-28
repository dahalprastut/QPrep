/**
 * Offline stand-in for the language model. For the built-in demo book it returns hand-written content;
 * for any other text it uses simple heuristics (section titles → concepts, fill-in-the-blank questions).
 * Good enough to use the app without an API key; a real model gives far better questions.
 */
import { DEMO_CONCEPTS, DEMO_MILESTONES } from "./demo";

export type ChunkIn = { id: string; text: string; section?: string | null; pages?: string | null };
export type ExtractedConcept = {
  key: string;
  name: string;
  summary: string;
  kind: "DECLARATIVE" | "PROCEDURAL" | "REASONING";
  difficulty: number;
  prerequisiteKeys: string[];
  chunkIds: string[];
  isFocus: boolean;
  isCore: boolean;
  commonMisconceptions: string[];
};
export type GenQuestion = { difficulty: number; stem: string; options: { text: string; misconception?: string | null }[]; correctIndex: number; explanation: string };

const STOP = new Set("the a an and or but of to in on for with as by at from is are was were be been being this that these those it its their there which who whom whose what when where why how not no nor can could may might must shall should will would have has had do does did than then so such if into over under between about above below after before also only very more most less least each every any some many much other another same own just because while during both either neither one two three first second new use used using called known often usually however therefore thus example".split(" "));

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "concept";
export const sentences = (t: string) => t.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z"“(])/).map((s) => s.trim()).filter(Boolean);
const words = (t: string) => t.match(/[A-Za-z][A-Za-z'-]{2,}/g) ?? [];
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s);

export function keyTerms(text: string, max = 40): string[] {
  const freq = new Map<string, number>();
  for (const w of words(text)) {
    const k = w.toLowerCase();
    if (k.length < 5 || STOP.has(k)) continue;
    freq.set(k, (freq.get(k) ?? 0) + 1);
  }
  return [...freq.entries()].sort((a, b) => b[1] * Math.sqrt(b[0].length) - a[1] * Math.sqrt(a[0].length)).slice(0, max).map(([w]) => w);
}

function titleFrom(text: string): string {
  const terms = keyTerms(text, 2);
  return terms.length ? terms.map((t) => t[0].toUpperCase() + t.slice(1)).join(" & ") : "Key ideas";
}

function guessKind(text: string): ExtractedConcept["kind"] {
  const t = text.toLowerCase();
  const proc = (t.match(/calculat|formula|equation|step|solve|compute|algorithm|procedure|method|=/g) ?? []).length;
  const reas = (t.match(/because|therefore|argu|proof|prove|why|implies|reason|interpret|theor/g) ?? []).length;
  if (proc > reas && proc >= 3) return "PROCEDURAL";
  if (reas >= 4) return "REASONING";
  return "DECLARATIVE";
}

export function mockExtract(chapterTitle: string, chunks: ChunkIn[], focusAreas: string[], maxConcepts: number): ExtractedConcept[] {
  const demo = DEMO_CONCEPTS.filter((d) => chunks.some((c) => c.section === d.section));
  if (demo.length && demo.length === new Set(chunks.map((c) => c.section)).size) {
    return demo.map((d) => ({
      key: d.key, name: d.section, summary: d.summary, kind: d.kind, difficulty: d.difficulty, prerequisiteKeys: d.prereqs,
      chunkIds: chunks.filter((c) => c.section === d.section).map((c) => c.id), isFocus: false, isCore: true, commonMisconceptions: d.misconceptions,
    }));
  }
  // Group by section title when the book has them, otherwise by pairs of chunks.
  let groups: { title: string | null; chunks: ChunkIn[] }[] = [];
  const hasSections = chunks.some((c) => c.section);
  if (hasSections) {
    for (const c of chunks) {
      const last = groups[groups.length - 1];
      if (last && last.title === (c.section ?? null)) last.chunks.push(c);
      else groups.push({ title: c.section ?? null, chunks: [c] });
    }
  } else for (let i = 0; i < chunks.length; i += 2) groups.push({ title: null, chunks: chunks.slice(i, i + 2) });
  while (groups.length > maxConcepts) {
    // merge the two smallest neighbours
    let best = 0;
    let bestSize = Infinity;
    for (let i = 0; i < groups.length - 1; i++) {
      const size = groups[i].chunks.length + groups[i + 1].chunks.length;
      if (size < bestSize) {
        bestSize = size;
        best = i;
      }
    }
    groups.splice(best, 2, { title: groups[best].title, chunks: [...groups[best].chunks, ...groups[best + 1].chunks] });
  }
  groups = groups.filter((g) => g.chunks.map((c) => c.text).join(" ").split(/\s+/).length >= 40);
  const used = new Set<string>();
  return groups.map((g, i) => {
    const text = g.chunks.map((c) => c.text).join("\n");
    let name = g.title?.replace(/^\d+(\.\d+)*\s*/, "").trim() || titleFrom(text);
    if (used.has(name.toLowerCase())) name = `${name} (${chapterTitle.slice(0, 30)}${used.has(`${name} (${chapterTitle.slice(0, 30)})`.toLowerCase()) ? ` ${i + 1}` : ""})`;
    used.add(name.toLowerCase());
    const sents = sentences(text);
    const lower = `${name} ${text}`.toLowerCase();
    return {
      key: slug(`${chapterTitle}-${name}-${i}`),
      name: clip(name, 70),
      summary: clip(sents.slice(0, 2).join(" ") || text, 280),
      kind: guessKind(text),
      difficulty: Math.min(5, 1 + Math.round((i / Math.max(1, groups.length - 1)) * 2) + (text.length > 2500 ? 1 : 0)),
      prerequisiteKeys: [],
      chunkIds: g.chunks.map((c) => c.id),
      isFocus: focusAreas.some((f) => f.trim() && lower.includes(f.trim().toLowerCase())),
      isCore: true,
      commonMisconceptions: [],
    };
  });
}

/** What a from-memory explanation of a concept should contain: its summary plus the defining sentences. */
export function mockKeyPoints(summary: string, text: string, max = 4): string[] {
  const ok = (x: string) => {
    const w = x.split(/\s+/).length;
    // Set-ups of examples ("Let A be…", "Suppose…") are not ideas to recall.
    return w >= 6 && w <= 40 && !/[?:]$/.test(x) && !/^(let|suppose|consider|for example|for instance|imagine|draw|take)\b/i.test(x);
  };
  const body = sentences(text).filter(ok);
  const defining = body.filter((x) => /\b(is|are|means|called|defined|rule|always|never|must|equals?|because)\b/i.test(x));
  const out: string[] = [];
  for (const x of [...sentences(summary), ...defining, ...body]) {
    const k = x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 48);
    if (!k || out.some((o) => o.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 48) === k)) continue;
    out.push(clip(x, 220));
    if (out.length >= max) break;
  }
  return out.length ? out : [clip(summary, 220)];
}

export function mockQuestions(
  concept: { key: string; name: string; summary: string },
  chunks: ChunkIn[],
  others: { name: string; summary: string }[],
  vocab: string[],
  n: number,
): GenQuestion[] {
  const demo = DEMO_CONCEPTS.find((d) => d.key === concept.key && d.section === concept.name);
  if (demo) {
    return demo.questions.map(([difficulty, stem, correct, wrong, explanation]) => {
      const opts = [{ text: correct, misconception: null as string | null }, ...wrong.map((w) => (Array.isArray(w) ? { text: w[0], misconception: w[1] ?? null } : { text: w, misconception: null }))];
      return { difficulty, stem, options: opts, correctIndex: 0, explanation };
    });
  }
  const out: GenQuestion[] = [];
  const text = chunks.map((c) => c.text).join(" ");
  const vocabSet = [...new Set([...keyTerms(text, 30), ...vocab])];
  const cand = sentences(text).filter((s) => {
    const w = s.split(/\s+/).length;
    return w >= 9 && w <= 38 && !/[?:]$/.test(s);
  });
  const usedTerms = new Set<string>();
  for (const s of cand) {
    if (out.length >= Math.max(0, n - 2)) break;
    const local = keyTerms(text, 30);
    const term = words(s).map((w) => w.toLowerCase()).filter((w) => local.includes(w) && !usedTerms.has(w)).sort((a, b) => b.length - a.length)[0];
    if (!term) continue;
    usedTerms.add(term);
    const re = new RegExp(`\\b${term}\\b`, "i");
    const original = s.match(re)?.[0] ?? term;
    const distractors = vocabSet.filter((v) => v !== term && !s.toLowerCase().includes(v) && Math.abs(v.length - term.length) <= 5);
    if (distractors.length < 3) continue;
    const h = hash(s);
    const picks = [0, 1, 2].map((k) => distractors[(h + k * 7919) % distractors.length]);
    if (new Set(picks).size < 3) continue;
    const cased = (w: string) => (original[0] === original[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w);
    out.push({
      difficulty: 1 + (out.length % 3 === 2 ? 1 : 0),
      stem: `Fill in the blank (from your material on **${concept.name}**):\n\n“${s.replace(re, "\\_\\_\\_\\_\\_")}”`,
      options: [{ text: cased(term) }, ...picks.map((p) => ({ text: cased(p) }))],
      correctIndex: 0,
      explanation: `Your material says: “${clip(s, 300)}”`,
    });
  }
  const pool = others.filter((o) => o.name !== concept.name);
  if (pool.length >= 3) {
    const h = hash(concept.key);
    const pick = (k: number) => pool[(h + k * 104729) % pool.length];
    const three = [...new Map([pick(0), pick(1), pick(2), ...pool].map((o) => [o.name, o])).values()].slice(0, 3);
    out.push({
      difficulty: 2,
      stem: `Which statement best matches what your material says about **${concept.name}**?`,
      options: [{ text: clip(concept.summary, 200) }, ...three.map((o) => ({ text: clip(o.summary, 200) }))],
      correctIndex: 0,
      explanation: `In short: ${concept.summary}`,
    });
    out.push({
      difficulty: 3,
      stem: `Which topic does this passage belong to?\n\n“${clip(sentences(text)[1] ?? concept.summary, 220)}”`,
      options: [{ text: concept.name }, ...three.map((o) => ({ text: o.name }))],
      correctIndex: 0,
      explanation: `This passage comes from the part of your material about ${concept.name}.`,
    });
  }
  return out.slice(0, n);
}

export function mockMilestone(chapterTitle: string, conceptNames: string[]) {
  const d = DEMO_MILESTONES[chapterTitle];
  if (d) return d;
  return {
    title: clip(chapterTitle, 48),
    objective: `By the end you can explain and use ${conceptNames.slice(0, 3).join(", ")}${conceptNames.length > 3 ? " and more" : ""}.`,
    hook: "Each idea here unlocks the next part of your path.",
  };
}

export function mockGuide(concept: { name: string; summary: string }, chunks: ChunkIn[], misconceptions: string[]): string {
  const text = chunks.map((c) => c.text).join(" ");
  const sents = sentences(text);
  const key = sents.filter((s) => /\b(is|are|means|called|defined|rule|always|never)\b/i.test(s)).slice(0, 4);
  const example = sents.find((s) => /for example|suppose|consider|e\.g\.|for one|for a /i.test(s));
  const terms = keyTerms(text, 6);
  return [
    `### The core idea\n${concept.summary}`,
    `### Why is it true?\nBefore reading on, answer in your own words: *why* does **${concept.name}** work this way, and how does it connect to something you already know? Explaining the reason is what makes it stick.`,
    key.length ? `### Key points\n${key.map((s) => `- ${s}`).join("\n")}` : "",
    terms.length ? `### Words to know\n${terms.map((t) => `\`${t}\``).join(" · ")}` : "",
    example ? `### An example from your material\n> ${example}` : "",
    misconceptions.length ? `### Watch out for\n${misconceptions.map((m) => `- ${m}`).join("\n")}` : "",
    `### Picture it\nSketch it on paper: a quick diagram, table or timeline of **${concept.name}** that you draw yourself. Words plus your own picture give your memory two ways back in.`,
    `### Now close this and recall\n- Explain **${concept.name}** from memory, as if teaching a beginner.\n- What would go wrong if you ignored it?`,
  ].filter(Boolean).join("\n\n");
}
