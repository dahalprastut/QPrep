import { readFile } from "node:fs/promises";
import path from "node:path";
import { db, j } from "../db";
import { callJson, isMock } from "../llm/gateway";
import { extractConceptsPrompt, questionsPrompt, verifyPrompt, outlinePrompt, syllabusPrompt, lessonPrompt } from "../llm/prompts";
import { keyTerms, slug, type ChunkIn, type ExtractedConcept } from "../llm/mock";
import { DEMO_BOOK } from "../llm/demo";
import { readDocument, structure, chunk, type Line } from "./parse";

export const uploadPath = (topicId: string) => path.join(process.cwd(), "data", "uploads", topicId);
const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

async function pool<T, R>(items: T[], size: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const running = new Set<string>();

/** Book → chunks → concepts with prerequisites → milestones → question bank. Runs in the background; progress is polled by the UI. */
export async function runIngestion(topicId: string): Promise<void> {
  if (running.has(topicId)) return;
  running.add(topicId);
  const set = (stage: string, progress: number, counts?: Record<string, number>) =>
    db.topic.update({ where: { id: topicId }, data: { ingestStage: stage, ingestProgress: progress, ...(counts ? { ingestCountsJson: JSON.stringify(counts) } : {}) } });
  try {
    const topic = await db.topic.findUniqueOrThrow({ where: { id: topicId } });
    const focus = j<string[]>(topic.focusAreasJson, []);
    const maxConcepts = num(process.env.MAX_CONCEPTS, 40);
    await db.$transaction([
      db.question.deleteMany({ where: { topicId } }),
      db.concept.deleteMany({ where: { topicId } }),
      db.milestone.deleteMany({ where: { topicId } }),
      db.chunk.deleteMany({ where: { topicId } }),
    ]);
    await set("PARSING", 5);

    type Draft = ExtractedConcept & { chapter: string };
    const drafts: Draft[] = [];
    let chapterTitles: string[] = [];

    if (topic.sourceMode === "OPEN") {
      const syl = await callJson(syllabusPrompt({ title: topic.title, goal: topic.goal, focusAreas: focus, maxConcepts, topicId }));
      chapterTitles = syl.chapters.map((c) => c.title);
      const flat = syl.chapters.flatMap((c) => c.concepts.map((k) => ({ ...k, chapter: c.title })));
      await set("EXTRACTING", 15, { chapters: chapterTitles.length, concepts: flat.length, questions: 0 });
      let done = 0;
      const lessons = await pool(flat, 3, async (c) => {
        const r = await callJson(lessonPrompt({ subject: topic.title, chapter: c.chapter, concept: c.name, summary: c.summary, topicId }));
        await set("EXTRACTING", 15 + Math.round((++done / flat.length) * 30));
        return r.lesson;
      });
      for (let i = 0; i < flat.length; i++) {
        const row = await db.chunk.create({ data: { topicId, ordinal: i, chapter: flat[i].chapter, section: flat[i].name, text: lessons[i] } });
        const prev = i > 0 && flat[i - 1].chapter === flat[i].chapter ? [slug(flat[i - 1].name)] : [];
        drafts.push({ key: slug(flat[i].name), name: flat[i].name, summary: flat[i].summary, kind: "DECLARATIVE", difficulty: 2 + Math.round((i / flat.length) * 2), prerequisiteKeys: prev, chunkIds: [row.id], isFocus: false, isCore: true, commonMisconceptions: [], chapter: flat[i].chapter });
      }
    } else {
      let lines: Line[];
      if (topic.sourceName === "demo") lines = DEMO_BOOK.split("\n").map((text) => ({ text, page: null }));
      else lines = await readDocument(await readFile(uploadPath(topicId)), topic.sourceName ?? "source.txt");
      const chapters = structure(lines, topic.title);
      const chunks = chunk(chapters);
      if (!chunks.length || chunks.reduce((s, c) => s + c.text.split(/\s+/).length, 0) < 150) throw new Error("There is not enough readable text in this material to build a course (at least a few paragraphs are needed).");
      const maxPages = num(process.env.MAX_BOOK_PAGES, 800);
      const lastPage = Math.max(0, ...chunks.map((c) => c.pageEnd ?? 0));
      if (lastPage > maxPages) throw new Error(`This book has ${lastPage} pages; the current limit is ${maxPages}. Upload the chapters you want to study.`);
      await db.chunk.createMany({ data: chunks.map((c, i) => ({ topicId, ordinal: i, ...c })) });
      const rows = await db.chunk.findMany({ where: { topicId }, orderBy: { ordinal: "asc" } });
      chapterTitles = [...new Set(rows.map((r) => r.chapter))];
      await set("EXTRACTING", 15, { chapters: chapterTitles.length, concepts: 0, questions: 0 });
      const perChapter = Math.min(8, Math.max(2, Math.ceil(maxConcepts / chapterTitles.length)));
      for (let ci = 0; ci < chapterTitles.length && drafts.length < maxConcepts; ci++) {
        const title = chapterTitles[ci];
        const cc = rows.filter((r) => r.chapter === title);
        const inChunks: ChunkIn[] = cc.map((r) => ({ id: r.id, text: r.text, section: r.section, pages: r.pageStart ? `${r.pageStart}${r.pageEnd && r.pageEnd !== r.pageStart ? `-${r.pageEnd}` : ""}` : null }));
        const res = await callJson(extractConceptsPrompt({ chapterTitle: title, chunks: inChunks, goal: topic.goal, focusAreas: focus, earlier: drafts.map((d) => ({ key: d.key, name: d.name })), maxConcepts: perChapter, topicId }));
        const ids = new Set(cc.map((r) => r.id));
        res.concepts.slice(0, perChapter).forEach((c, k) => {
          let key = slug(c.key || c.name);
          while (drafts.some((d) => d.key === key)) key = `${key}-${ci + 1}`;
          let chunkIds = c.chunkIds.filter((id) => ids.has(id));
          if (!chunkIds.length) {
            const terms = keyTerms(`${c.name} ${c.summary}`, 8);
            chunkIds = [...cc].map((r) => ({ id: r.id, s: terms.filter((t) => r.text.toLowerCase().includes(t)).length })).sort((a, b) => b.s - a.s).slice(0, 2).map((x) => x.id);
          }
          let prerequisiteKeys = c.prerequisiteKeys.map((p) => slug(p));
          // The offline heuristics cannot infer dependencies, so they follow the book's order.
          if (isMock() && !prerequisiteKeys.length && topic.sourceName !== "demo") {
            const prevInChapter = drafts.filter((d) => d.chapter === title).pop();
            const firstOfPrev = ci > 0 ? drafts.find((d) => d.chapter === chapterTitles[ci - 1]) : undefined;
            prerequisiteKeys = k > 0 && prevInChapter ? [prevInChapter.key] : firstOfPrev ? [firstOfPrev.key] : [];
          }
          drafts.push({ ...c, key, chunkIds, prerequisiteKeys, chapter: title });
        });
        await set("EXTRACTING", 15 + Math.round(((ci + 1) / chapterTitles.length) * 30), { chapters: chapterTitles.length, concepts: drafts.length, questions: 0 });
      }
    }
    if (drafts.length < 2) throw new Error("Could not find enough distinct concepts in this material. Try a longer or more structured text.");

    // Milestones (one per chapter that has concepts) and concept rows.
    const used = chapterTitles.filter((t) => drafts.some((d) => d.chapter === t));
    const outline = await callJson(
      outlinePrompt({ goal: topic.goal, chapters: used.map((t) => ({ title: t, concepts: drafts.filter((d) => d.chapter === t).map((d) => d.name) })), mockStyle: "MIXED", topicId }),
    ).catch(() => null);
    const msId = new Map<string, string>();
    for (let i = 0; i < used.length; i++) {
      const o = outline?.milestones.find((m) => m.chapter === used[i]) ?? outline?.milestones[i];
      const m = await db.milestone.create({ data: { topicId, ordinal: i, title: (o?.title || used[i]).slice(0, 80), objective: o?.objective || `By the end you can explain the key ideas of ${used[i]}.`, hook: o?.hook ?? "" } });
      msId.set(used[i], m.id);
    }
    const allChunks = await db.chunk.findMany({ where: { topicId } });
    const chunkById = new Map(allChunks.map((c) => [c.id, c]));
    const idByKey = new Map<string, string>();
    const ordered = [...drafts].sort((a, b) => used.indexOf(a.chapter) - used.indexOf(b.chapter));
    for (let i = 0; i < ordered.length; i++) {
      const d = ordered[i];
      const words = d.chunkIds.reduce((s, id) => s + (chunkById.get(id)?.text.split(/\s+/).length ?? 0), 0);
      const difficulty = Math.round(Math.min(5, Math.max(1, d.difficulty)));
      const prereqIds = [...new Set(d.prerequisiteKeys.map((k) => idByKey.get(k)).filter((x): x is string => !!x))]; // only earlier concepts → no cycles
      const row = await db.concept.create({
        data: {
          topicId, milestoneId: msId.get(d.chapter)!, key: d.key, name: d.name.slice(0, 90), summary: d.summary, kind: d.kind, difficulty,
          estMinutes: Math.min(90, Math.max(8, Math.round(words / 120 + 4 * difficulty))),
          isCore: d.isCore, isFocus: d.isFocus, ordinal: i, chunkIdsJson: JSON.stringify(d.chunkIds), prereqIdsJson: JSON.stringify(prereqIds),
          commonMisconceptionsJson: JSON.stringify(d.commonMisconceptions.slice(0, 3)),
        },
      });
      idByKey.set(d.key, row.id);
    }

    // Question bank.
    await set("QUESTIONS", 50, { chapters: used.length, concepts: ordered.length, questions: 0 });
    const concepts = await db.concept.findMany({ where: { topicId }, orderBy: { ordinal: "asc" } });
    const vocab = keyTerms(allChunks.map((c) => c.text).join(" "), 80);
    const others = concepts.map((c) => ({ name: c.name, summary: c.summary }));
    const verify = !isMock() && process.env.LLM_VERIFY_QUESTIONS === "true";
    let made = 0;
    let finished = 0;
    await pool(concepts, isMock() ? 1 : 3, async (c) => {
      const cChunks: ChunkIn[] = j<string[]>(c.chunkIdsJson, []).map((id) => chunkById.get(id)).filter((x): x is NonNullable<typeof x> => !!x).map((r) => ({ id: r.id, text: r.text, section: r.section, pages: r.pageStart ? String(r.pageStart) : null }));
      const pages = cChunks.map((x) => x.pages).filter(Boolean);
      const res = await callJson(questionsPrompt({ concept: { key: c.key, name: c.name, summary: c.summary, misconceptions: j<string[]>(c.commonMisconceptionsJson, []) }, chunks: cChunks, others, vocab, n: 6, topicId, strict: topic.sourceMode !== "OPEN" })).catch(() => ({ questions: [] }));
      for (const q of res.questions) {
        const texts = q.options.map((o) => o.text.trim());
        if (new Set(texts.map((t) => t.toLowerCase())).size < 4) continue;
        if (verify) {
          const v = await callJson(verifyPrompt({ stem: q.stem, options: texts, chunks: cChunks, topicId })).catch(() => null);
          if (v && (!v.answerable || !v.unambiguous || v.answerIndex !== q.correctIndex)) continue;
        }
        // Shuffle options so the correct answer is not always first.
        const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
        const ids = ["a", "b", "c", "d"];
        const options = order.map((src, pos) => ({ id: ids[pos], text: texts[src], misconception: q.options[src].misconception || null }));
        await db.question.create({
          data: { topicId, conceptId: c.id, difficulty: Math.round(Math.min(3, Math.max(1, q.difficulty))), stem: q.stem, optionsJson: JSON.stringify(options), correctOptionId: ids[order.indexOf(q.correctIndex)], explanation: q.explanation, pages: pages.length ? `p. ${pages[0]}${pages.length > 1 && pages[pages.length - 1] !== pages[0] ? `–${pages[pages.length - 1]}` : ""}` : null },
        });
        made++;
      }
      await set("QUESTIONS", 50 + Math.round((++finished / concepts.length) * 45), { chapters: used.length, concepts: concepts.length, questions: made });
    });

    // A concept without questions cannot be assessed or reviewed: remove it and re-link its dependents.
    const counts = await db.question.groupBy({ by: ["conceptId"], where: { topicId }, _count: true });
    const has = new Map(counts.map((c) => [c.conceptId, c._count]));
    const dead = concepts.filter((c) => (has.get(c.id) ?? 0) < 2);
    if (concepts.length - dead.length < 2) throw new Error("Could not write enough questions from this material. Try a longer text, or connect a real AI model for better results.");
    for (const d of dead) {
      const inherit = j<string[]>(d.prereqIdsJson, []);
      for (const c of concepts) {
        const pre = j<string[]>(c.prereqIdsJson, []);
        if (pre.includes(d.id)) await db.concept.update({ where: { id: c.id }, data: { prereqIdsJson: JSON.stringify([...new Set([...pre.filter((x) => x !== d.id), ...inherit])]) } });
      }
      await db.concept.delete({ where: { id: d.id } });
    }
    await db.milestone.deleteMany({ where: { topicId, concepts: { none: {} } } });
    const finalCount = concepts.length - dead.length;
    await db.topic.update({
      where: { id: topicId },
      data: { status: "READY_FOR_DIAGNOSTIC", ingestStage: "READY", ingestProgress: 100, ingestError: null, detectedStyle: outline?.style ?? "MIXED", ingestCountsJson: JSON.stringify({ chapters: used.length, concepts: finalCount, questions: made }) },
    });
  } catch (e) {
    console.error("[ingestion]", e);
    await db.topic.update({ where: { id: topicId }, data: { status: "FAILED", ingestStage: "FAILED", ingestError: e instanceof Error ? e.message : String(e) } }).catch(() => {});
  } finally {
    running.delete(topicId);
  }
}

/** After a restart, pick up any ingestion that was interrupted. */
export async function resumeIngestions() {
  const stuck = await db.topic.findMany({ where: { status: "INGESTING" }, select: { id: true } });
  for (const t of stuck) void runIngestion(t.id);
}
