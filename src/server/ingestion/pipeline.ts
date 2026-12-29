import type { Topic } from "@prisma/client";
import { db, j } from "../db";
import { callJson, aiStatus, LlmCreditsExhausted, type JsonCall } from "../llm/gateway";
import { CFG } from "../engine/config";
import { extractConceptsPrompt, questionsPrompt, verifyPrompt, outlinePrompt, syllabusPrompt, lessonPrompt } from "../llm/prompts";
import { keyTerms, slug, mockKeyPoints, type ChunkIn, type ExtractedConcept } from "../llm/mock";
import { DEMO_BOOK } from "../llm/demo";
import { getObject, putObject, deleteObjects, keys } from "../storage";
import { readDocument, structure, chunk, groupChapters, groupTitle, windowsOf, type Chapter, type Line } from "./parse";
import { wikiChapters } from "./wiki";
import { isWikiName, parseWikiBundle } from "@/lib/wiki";

/**
 * Book → chunks → concepts with prerequisites and key points → milestones → question bank.
 *
 * Built in small steps (one model call, or a few in parallel, per step) with the progress saved in the topic after
 * each step. On Vercel a request may run for at most a few minutes, so one call to runIngestion works until its time
 * budget is spent and stops; the next call carries on from the saved state. Calls come from the building screen's
 * status polling, from the scheduled tick, and (locally) from the background ticker. A lease in the topic row makes
 * sure only one call works on a topic at a time. Locally there is no budget, so one call builds the whole quest.
 */
const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);
/** Stop starting new work after this long in one call. */
export const stepBudgetMs = () => num(process.env.INGEST_STEP_SECONDS, process.env.VERCEL ? 120 : Infinity) * 1000;
/** Longer than the longest request (Vercel Hobby: 300 s), so a lease outlives the call that holds it. */
const LEASE_MS = 6 * 60_000;

/** Upload name of a quest that holds one part of a larger book: already-structured chapters as JSON. */
const PART_FILE = "part.qprep.json";

type Draft = ExtractedConcept & { chapter: string; keyPoints?: string[] };
type Phase = "PARSE" | "LESSONS" | "EXTRACT" | "CONCEPTS" | "QUESTIONS" | "FINALIZE";
type State = {
  phase: Phase;
  offline: boolean;
  parts: number;
  chapterTitles: string[];
  drafts: Draft[];
  ci: number; // extraction: chapter, window and concepts found in this chapter so far
  wi: number;
  got: number;
  flat: { name: string; summary: string; chapter: string }[]; // open mode: syllabus, and how many lessons are written
  li: number;
  style: string;
  vocabulary: boolean;
  qDone: string[]; // concepts whose questions have been written
};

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

/**
 * Material too big for one quest: this quest keeps the first group of chapters, and each further group becomes a
 * QUEUED quest in the same subject. Queued quests cost nothing until the learner starts them. The part files are
 * saved first and the rows written in one transaction, so a step cut short and repeated cannot create doubles.
 */
async function splitIntoQuests(topic: Topic, groups: Chapter[][]): Promise<void> {
  for (let i = 0; i < groups.length; i++) await putObject(keys.part(topic.id, i), JSON.stringify({ chapters: groups[i] }), "application/json");
  const subjectId = topic.subjectId ?? (await db.subject.create({ data: { userId: topic.userId, name: topic.title, emoji: topic.emoji } })).id;
  const base = ((await db.topic.aggregate({ where: { subjectId }, _max: { partOrdinal: true } }))._max.partOrdinal ?? -1) + 1;
  await db.$transaction([
    ...groups.slice(1).map((g, k) =>
      db.topic.create({
        data: {
          userId: topic.userId, subjectId, partOrdinal: base + k + 1, title: groupTitle(g), goal: topic.goal, focusAreasJson: topic.focusAreasJson, sourceMode: topic.sourceMode,
          sourceName: PART_FILE, sourceKey: keys.part(topic.id, k + 1), tutorStyle: topic.tutorStyle, retainGoal: topic.retainGoal, startDate: topic.startDate, deadline: null,
          status: "QUEUED", ingestStage: "QUEUED", emoji: topic.emoji, availabilityJson: topic.availabilityJson, preferredStartMin: topic.preferredStartMin,
        },
      }),
    ),
    db.topic.update({ where: { id: topic.id }, data: { subjectId, partOrdinal: base, title: groupTitle(groups[0]), sourceName: PART_FILE, sourceKey: keys.part(topic.id, 0) } }),
  ]);
  if (topic.sourceKey && topic.sourceKey !== keys.part(topic.id, 0)) await deleteObjects([topic.sourceKey]); // the original upload is no longer needed
}

async function readChapters(topic: Topic): Promise<{ chapters: Chapter[]; fromPart: boolean }> {
  if (topic.sourceName === "demo") return { chapters: structure(DEMO_BOOK.split("\n").map((text) => ({ text, page: null })), topic.title), fromPart: false };
  const buf = topic.sourceKey ? await getObject(topic.sourceKey) : null;
  if (!buf) throw new Error("The uploaded material could not be found. Please create the quest again.");
  if (topic.sourceName === PART_FILE) return { chapters: (JSON.parse(buf.toString("utf8")) as { chapters: Chapter[] }).chapters, fromPart: true };
  // A wiki folder: its pages in topic order, long pages split into several chapters (see ./wiki.ts).
  if (isWikiName(topic.sourceName)) {
    const { wikiChapterWords: chapterWords, wikiMaxChapterWords: maxChapterWords, wikiMaxWords: maxWords } = CFG.ingest;
    return { chapters: wikiChapters(parseWikiBundle(buf.toString("utf8")), { chapterWords, maxChapterWords, maxWords }), fromPart: false };
  }
  const lines: Line[] = await readDocument(buf, topic.sourceName ?? "source.txt");
  return { chapters: structure(lines, topic.title), fromPart: false };
}

/** Works on one quest's build until it is finished or the time budget is spent. Returns false if another call holds the lease. */
export async function runIngestion(topicId: string, budgetMs: number = stepBudgetMs()): Promise<boolean> {
  const startedAt = Date.now();
  const claimed = await db.topic.updateMany({
    where: { id: topicId, status: "INGESTING", OR: [{ ingestLeaseUntil: null }, { ingestLeaseUntil: { lt: new Date() } }] },
    data: { ingestLeaseUntil: new Date(Date.now() + LEASE_MS) },
  });
  if (!claimed.count) return false;
  const timeLeft = () => Date.now() - startedAt < budgetMs;
  try {
    let topic = await db.topic.findUniqueOrThrow({ where: { id: topicId } });
    const focus = j<string[]>(topic.focusAreasJson, []);
    const maxConcepts = num(process.env.MAX_CONCEPTS, 40);
    let st = j<State | null>(topic.ingestStateJson, null);
    if (!st) {
      // Whose key or credit pays, and whether to use the offline generator (no model at all, or the demo book after
      // free credit ran out). Any other quest without credit fails below with a message that says so.
      const ai = await aiStatus(topic.userId);
      st = { phase: "PARSE", offline: ai.mode === "mock" || (topic.sourceName === "demo" && ai.mode === "exhausted"), parts: 1, chapterTitles: [], drafts: [], ci: 0, wi: 0, got: 0, flat: [], li: 0, style: "MIXED", vocabulary: false, qDone: [] };
    }
    const s = st;
    const ask = <T>(c: JsonCall<T>) => callJson({ ...c, userId: topic.userId, forceMock: s.offline });
    const save = (stage: string, progress: number, counts?: Record<string, number>) =>
      db.topic.update({ where: { id: topicId }, data: { ingestStateJson: JSON.stringify(s), ingestStage: stage, ingestProgress: progress, ingestLeaseUntil: new Date(Date.now() + LEASE_MS), ...(counts ? { ingestCountsJson: JSON.stringify({ ...counts, parts: s.parts }) } : {}) } });
    let rows: Awaited<ReturnType<typeof db.chunk.findMany>> | null = null;
    const chunkRows = async () => (rows ??= await db.chunk.findMany({ where: { topicId }, orderBy: { ordinal: "asc" } }));

    // Every call makes at least one step of progress, then continues while time is left.
    for (let first = true; first || timeLeft(); first = false) {
      if (s.phase === "PARSE") {
        await db.$transaction([db.question.deleteMany({ where: { topicId } }), db.concept.deleteMany({ where: { topicId } }), db.milestone.deleteMany({ where: { topicId } }), db.chunk.deleteMany({ where: { topicId } })]);
        if (topic.sourceMode === "OPEN") {
          const syl = await ask(syllabusPrompt({ title: topic.title, goal: topic.goal, focusAreas: focus, maxConcepts, topicId }));
          s.chapterTitles = syl.chapters.map((c) => c.title);
          s.flat = syl.chapters.flatMap((c) => c.concepts.map((k) => ({ name: k.name, summary: k.summary, chapter: c.title })));
          s.phase = "LESSONS";
          await save("EXTRACTING", 15, { chapters: s.chapterTitles.length, concepts: s.flat.length, questions: 0 });
          continue;
        }
        const read = await readChapters(topic);
        const fromPart = read.fromPart;
        let chapters = read.chapters;
        if (!fromPart) {
          const maxPages = num(process.env.MAX_BOOK_PAGES, 800);
          const lastPage = chapters.reduce((m, c) => c.sections.reduce((a, x) => x.paras.reduce((b, q) => Math.max(b, q.page ?? 0), a), m), 0);
          if (lastPage > maxPages) throw new Error(`This book has ${lastPage} pages; the current limit is ${maxPages}. Upload the chapters you want to study.`);
          const groups = topic.sourceName === "demo" ? [chapters] : groupChapters(chapters, CFG.ingest.maxWordsPerQuest, CFG.ingest.minTailWords);
          if (groups.length > 1) {
            await splitIntoQuests(topic, groups);
            topic = await db.topic.findUniqueOrThrow({ where: { id: topicId } });
            s.parts = groups.length;
            chapters = groups[0];
          }
        }
        const chunks = chunk(chapters);
        if (!chunks.length || chunks.reduce((n, c) => n + c.text.split(/\s+/).length, 0) < 150) throw new Error("There is not enough readable text in this material to build a course (at least a few paragraphs are needed).");
        await db.chunk.createMany({ data: chunks.map((c, i) => ({ topicId, ordinal: i, ...c })) });
        rows = null;
        s.chapterTitles = [...new Set((await chunkRows()).map((r) => r.chapter))];
        s.phase = "EXTRACT";
        await save("EXTRACTING", 15, { chapters: s.chapterTitles.length, concepts: 0, questions: 0 });
        continue;
      }

      if (s.phase === "LESSONS") {
        if (s.li >= s.flat.length) {
          s.phase = "CONCEPTS";
          await save("EXTRACTING", 45); // a phase change is saved like any step, so a stopped call cannot repeat it forever
          continue;
        }
        const batch = s.flat.slice(s.li, s.li + 3);
        const lessons = await pool(batch, 3, (c) => ask(lessonPrompt({ subject: topic.title, chapter: c.chapter, concept: c.name, summary: c.summary, topicId })).then((r) => r.lesson));
        for (let k = 0; k < batch.length; k++) {
          const i = s.li + k;
          const c = batch[k];
          await db.chunk.deleteMany({ where: { topicId, ordinal: i } }); // a repeated step replaces, never doubles
          const row = await db.chunk.create({ data: { topicId, ordinal: i, chapter: c.chapter, section: c.name, text: lessons[k] } });
          const prev = i > 0 && s.flat[i - 1].chapter === c.chapter ? [slug(s.flat[i - 1].name)] : [];
          s.drafts = s.drafts.filter((d) => d.key !== slug(c.name));
          s.drafts.push({ key: slug(c.name), name: c.name, summary: c.summary, kind: "DECLARATIVE", difficulty: 2 + Math.round((i / s.flat.length) * 2), prerequisiteKeys: prev, chunkIds: [row.id], isFocus: false, isCore: true, commonMisconceptions: [], chapter: c.chapter });
        }
        s.li += batch.length;
        await save("EXTRACTING", 15 + Math.round((s.li / s.flat.length) * 30));
        continue;
      }

      if (s.phase === "EXTRACT") {
        if (s.ci >= s.chapterTitles.length || s.drafts.length >= maxConcepts) {
          s.phase = "CONCEPTS";
          await save("EXTRACTING", 45); // a phase change is saved like any step, so a stopped call cannot repeat it forever
          continue;
        }
        const title = s.chapterTitles[s.ci];
        const cc = (await chunkRows()).filter((r) => r.chapter === title);
        const inChunks: ChunkIn[] = cc.map((r) => ({ id: r.id, text: r.text, section: r.section, pages: r.pageStart ? `${r.pageStart}${r.pageEnd && r.pageEnd !== r.pageStart ? `-${r.pageEnd}` : ""}` : null }));
        // One model call sees one window of a chapter, never the whole book: a long chapter is read in several
        // windows, and each call gets only the names of the concepts found so far.
        const windows = windowsOf(inChunks, (c) => c.text.length + 120, CFG.ingest.extractWindowChars);
        const perChapter = Math.min(windows.length > 1 ? 12 : 8, Math.max(2, Math.ceil(maxConcepts / s.chapterTitles.length)));
        const perWindow = Math.max(2, Math.ceil(perChapter / windows.length));
        const room = Math.min(perWindow, perChapter - s.got, maxConcepts - s.drafts.length);
        if (s.wi >= windows.length || room < 1) {
          s.ci++;
          s.wi = 0;
          s.got = 0;
          await save("EXTRACTING", 15 + Math.round((s.ci / s.chapterTitles.length) * 30), { chapters: s.chapterTitles.length, concepts: s.drafts.length, questions: 0 });
          continue;
        }
        const win = windows[s.wi];
        const ids = new Set(cc.map((r) => r.id));
        const res = await ask(extractConceptsPrompt({ chapterTitle: title, chunks: win, goal: topic.goal, focusAreas: focus, earlier: s.drafts.map((d) => ({ key: d.key, name: d.name })), maxConcepts: Math.max(2, room), topicId }));
        for (const c of res.concepts.slice(0, room)) {
          let key = slug(c.key || c.name);
          while (s.drafts.some((d) => d.key === key)) key = `${key}-${s.ci + 1}`;
          let chunkIds = c.chunkIds.filter((id) => ids.has(id));
          if (!chunkIds.length) {
            const terms = keyTerms(`${c.name} ${c.summary}`, 8);
            chunkIds = [...win].map((r) => ({ id: r.id, n: terms.filter((t) => r.text.toLowerCase().includes(t)).length })).sort((x, y) => y.n - x.n).slice(0, 2).map((x) => x.id);
          }
          let prerequisiteKeys = c.prerequisiteKeys.map((k) => slug(k));
          // The offline heuristics cannot infer dependencies, so they follow the book's order.
          if (s.offline && !prerequisiteKeys.length && topic.sourceName !== "demo") {
            const prevInChapter = s.drafts.filter((d) => d.chapter === title).pop();
            const firstOfPrev = s.ci > 0 ? s.drafts.find((d) => d.chapter === s.chapterTitles[s.ci - 1]) : undefined;
            prerequisiteKeys = prevInChapter ? [prevInChapter.key] : firstOfPrev ? [firstOfPrev.key] : [];
          }
          s.drafts.push({ ...c, key, chunkIds, prerequisiteKeys, chapter: title });
          s.got++;
        }
        s.wi++;
        await save("EXTRACTING", 15 + Math.round(((s.ci + s.wi / windows.length) / s.chapterTitles.length) * 30), { chapters: s.chapterTitles.length, concepts: s.drafts.length, questions: 0 });
        continue;
      }

      if (s.phase === "CONCEPTS") {
        if (s.drafts.length < 2) throw new Error("Could not find enough distinct concepts in this material. Try a longer or more structured text.");
        await db.$transaction([db.question.deleteMany({ where: { topicId } }), db.concept.deleteMany({ where: { topicId } }), db.milestone.deleteMany({ where: { topicId } })]);
        // Milestones (one per chapter that has concepts) and concept rows.
        const used = s.chapterTitles.filter((t) => s.drafts.some((d) => d.chapter === t));
        const outline = await ask(outlinePrompt({ goal: topic.goal, chapters: used.map((t) => ({ title: t, concepts: s.drafts.filter((d) => d.chapter === t).map((d) => d.name) })), mockStyle: "MIXED", topicId })).catch((e) => {
          if (e instanceof LlmCreditsExhausted) throw e;
          return null;
        });
        const msId = new Map<string, string>();
        for (let i = 0; i < used.length; i++) {
          const o = outline?.milestones.find((m) => m.chapter === used[i]) ?? outline?.milestones[i];
          const m = await db.milestone.create({ data: { topicId, ordinal: i, title: (o?.title || used[i]).slice(0, 80), objective: o?.objective || `By the end you can explain the key ideas of ${used[i]}.`, hook: o?.hook ?? "" } });
          msId.set(used[i], m.id);
        }
        const chunkById = new Map((await chunkRows()).map((c) => [c.id, c]));
        const idByKey = new Map<string, string>();
        const ordered = [...s.drafts].sort((a, b) => used.indexOf(a.chapter) - used.indexOf(b.chapter));
        for (let i = 0; i < ordered.length; i++) {
          const d = ordered[i];
          const words = d.chunkIds.reduce((n, id) => n + (chunkById.get(id)?.text.split(/\s+/).length ?? 0), 0);
          const difficulty = Math.round(Math.min(5, Math.max(1, d.difficulty)));
          const prereqIds = [...new Set(d.prerequisiteKeys.map((k) => idByKey.get(k)).filter((x): x is string => !!x))]; // only earlier concepts → no cycles
          const row = await db.concept.create({
            data: {
              topicId, milestoneId: msId.get(d.chapter)!, key: d.key, name: d.name.slice(0, 90), summary: d.summary, kind: d.kind, difficulty,
              estMinutes: Math.min(90, Math.max(8, Math.round(words / 120 + 4 * difficulty))),
              isCore: d.isCore, isFocus: d.isFocus, ordinal: i, chunkIdsJson: JSON.stringify(d.chunkIds), prereqIdsJson: JSON.stringify(prereqIds),
              commonMisconceptionsJson: JSON.stringify(d.commonMisconceptions.slice(0, 3)),
              keyPointsJson: JSON.stringify((d.keyPoints?.filter((k) => k.trim()).length ?? 0) >= 2 ? d.keyPoints!.filter((k) => k.trim()).slice(0, 5) : mockKeyPoints(d.summary, d.chunkIds.map((id) => chunkById.get(id)?.text ?? "").join(" "))),
            },
          });
          idByKey.set(d.key, row.id);
        }
        s.style = outline?.style ?? "MIXED";
        s.vocabulary = !!outline?.vocabulary;
        s.qDone = [];
        s.phase = "QUESTIONS";
        await save("QUESTIONS", 50, { chapters: used.length, concepts: ordered.length, questions: 0 });
        continue;
      }

      if (s.phase === "QUESTIONS") {
        const concepts = await db.concept.findMany({ where: { topicId }, orderBy: { ordinal: "asc" } });
        const todo = concepts.filter((c) => !s.qDone.includes(c.id));
        if (!todo.length) {
          s.phase = "FINALIZE";
          await save("QUESTIONS", 95);
          continue;
        }
        const allChunks = await chunkRows();
        const chunkById = new Map(allChunks.map((c) => [c.id, c]));
        const vocab = keyTerms(allChunks.map((c) => c.text).join(" "), 80);
        const others = concepts.map((c) => ({ name: c.name, summary: c.summary }));
        const verify = !s.offline && process.env.LLM_VERIFY_QUESTIONS === "true";
        await pool(todo.slice(0, s.offline ? 4 : 3), s.offline ? 1 : 3, async (c) => {
          const cChunks: ChunkIn[] = j<string[]>(c.chunkIdsJson, []).map((id) => chunkById.get(id)).filter((x): x is NonNullable<typeof x> => !!x).map((r) => ({ id: r.id, text: r.text, section: r.section, pages: r.pageStart ? String(r.pageStart) : null }));
          const pages = cChunks.map((x) => x.pages).filter(Boolean);
          const res = await ask(questionsPrompt({ concept: { key: c.key, name: c.name, summary: c.summary, misconceptions: j<string[]>(c.commonMisconceptionsJson, []) }, chunks: cChunks, others, vocab, n: 6, topicId, strict: topic.sourceMode !== "OPEN" })).catch((e) => {
            if (e instanceof LlmCreditsExhausted) throw e; // stop and say so, rather than quietly building half a quest
            return { questions: [] };
          });
          await db.question.deleteMany({ where: { conceptId: c.id } }); // a repeated step replaces, never doubles
          for (const q of res.questions) {
            const texts = q.options.map((o) => o.text.trim());
            if (new Set(texts.map((t) => t.toLowerCase())).size < 4) continue;
            if (verify) {
              const v = await ask(verifyPrompt({ stem: q.stem, options: texts, chunks: cChunks, topicId })).catch(() => null);
              if (v && (!v.answerable || !v.unambiguous || v.answerIndex !== q.correctIndex)) continue;
            }
            // Shuffle options so the correct answer is not always first.
            const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
            const ids = ["a", "b", "c", "d"];
            const options = order.map((src, pos) => ({ id: ids[pos], text: texts[src], misconception: q.options[src].misconception || null }));
            await db.question.create({
              data: { topicId, conceptId: c.id, difficulty: Math.round(Math.min(3, Math.max(1, q.difficulty))), stem: q.stem, optionsJson: JSON.stringify(options), correctOptionId: ids[order.indexOf(q.correctIndex)], explanation: q.explanation, pages: pages.length ? `p. ${pages[0]}${pages.length > 1 && pages[pages.length - 1] !== pages[0] ? `–${pages[pages.length - 1]}` : ""}` : null },
            });
          }
          s.qDone.push(c.id);
        });
        const made = await db.question.count({ where: { topicId } });
        const used = new Set(concepts.map((c) => c.milestoneId)).size;
        await save("QUESTIONS", 50 + Math.round((s.qDone.length / concepts.length) * 45), { chapters: used, concepts: concepts.length, questions: made });
        continue;
      }

      // FINALIZE: a concept without questions cannot be assessed or reviewed: remove it and re-link its dependents.
      const concepts = await db.concept.findMany({ where: { topicId }, orderBy: { ordinal: "asc" } });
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
      const made = await db.question.count({ where: { topicId } });
      const chapters = await db.milestone.count({ where: { topicId } });
      await db.topic.update({
        where: { id: topicId },
        data: { status: "READY_FOR_DIAGNOSTIC", ingestStage: "READY", ingestProgress: 100, ingestError: null, ingestStateJson: null, detectedStyle: s.style, interleave: !s.vocabulary, ingestCountsJson: JSON.stringify({ chapters, concepts: concepts.length - dead.length, questions: made, parts: s.parts }) },
      });
      return true;
    }
    return true; // out of time for this call: the next one carries on from the saved state
  } catch (e) {
    console.error("[ingestion]", e);
    await db.topic.update({ where: { id: topicId }, data: { status: "FAILED", ingestStage: "FAILED", ingestStateJson: null, ingestError: e instanceof Error ? e.message : String(e) } }).catch(() => {});
    return true;
  } finally {
    await db.topic.updateMany({ where: { id: topicId }, data: { ingestLeaseUntil: null } }).catch(() => {});
  }
}

/** Quests whose build is waiting for its next step (no call is working on them right now). */
export async function stalledIngestions(limit = 5): Promise<string[]> {
  const rows = await db.topic.findMany({ where: { status: "INGESTING", OR: [{ ingestLeaseUntil: null }, { ingestLeaseUntil: { lt: new Date() } }] }, select: { id: true }, orderBy: { createdAt: "asc" }, take: limit });
  return rows.map((r) => r.id);
}

/** Carries every stalled build forward, sharing one time budget. */
export async function resumeIngestions(budgetMs: number = stepBudgetMs()): Promise<number> {
  const started = Date.now();
  let n = 0;
  for (const id of await stalledIngestions()) {
    const left = budgetMs - (Date.now() - started);
    if (left <= 0) break;
    if (await runIngestion(id, left)) n++;
  }
  return n;
}
