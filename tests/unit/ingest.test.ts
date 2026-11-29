import { describe, it, expect, afterAll } from "vitest";

/** Ingestion with the offline generator: a big upload becomes several quests in one subject. */
process.env.LLM_PROVIDER = "mock";
const made: string[] = [];

afterAll(async () => {
  const { db } = await import("@/server/db");
  const { deleteObjects } = await import("@/server/storage");
  const topics = await db.topic.findMany({ where: { userId: { in: made } }, select: { sourceKey: true } });
  await deleteObjects(topics.map((t) => t.sourceKey));
  await db.user.deleteMany({ where: { id: { in: made } } });
  await db.$disconnect();
});

describe("ingesting a book that is too big for one quest", () => {
  it("keeps the first chapters, queues the rest in the same subject, and starts them on demand", async () => {
    const { db } = await import("@/server/db");
    const { runIngestion } = await import("@/server/ingestion/pipeline");
    const { putObject, keys } = await import("@/server/storage");
    const { DEMO_BOOK } = await import("@/server/llm/demo");
    const { CFG } = await import("@/server/engine/config");
    const user = await db.user.create({ data: { email: `ingest-${Date.now()}@example.com`, name: "Ingest", passwordHash: "x" } });
    made.push(user.id);

    // Eight copies of the demo book, each with its own chapter names: well past one quest's worth of reading.
    const words = DEMO_BOOK.split(/\s+/).length;
    const copies = Math.ceil((CFG.ingest.maxWordsPerQuest * 2.5) / words);
    const book = Array.from({ length: copies }, (_, k) => DEMO_BOOK.replace(/^# (.+)$/gm, (_m, t) => `# Volume ${k + 1}: ${t}`)).join("\n\n");
    const topic = await db.topic.create({ data: { userId: user.id, title: "The Big Book", goal: "Master it", sourceName: "book.md", startDate: "2026-01-01", deadline: "2026-03-01" } });
    await putObject(keys.source(topic.id), book);
    await db.topic.update({ where: { id: topic.id }, data: { sourceKey: keys.source(topic.id) } });

    await runIngestion(topic.id);
    const first = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
    expect(first.ingestError).toBeNull();
    expect(first.status).toBe("READY_FOR_DIAGNOSTIC");
    expect(first.subjectId).toBeTruthy();
    expect(first.title).not.toBe("The Big Book");
    const subject = await db.subject.findUniqueOrThrow({ where: { id: first.subjectId! } });
    expect(subject.name).toBe("The Big Book");

    const all = await db.topic.findMany({ where: { subjectId: subject.id }, orderBy: { partOrdinal: "asc" } });
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all[0].id).toBe(topic.id);
    expect(JSON.parse(first.ingestCountsJson).parts).toBe(all.length);
    const queued = all.slice(1);
    expect(queued.every((t) => t.status === "QUEUED" && t.deadline === null)).toBe(true);
    // Queued quests hold their chapters but nothing has been built for them yet.
    expect(await db.concept.count({ where: { topicId: { in: queued.map((t) => t.id) } } })).toBe(0);
    // The first quest only contains its own chapters.
    const firstWords = (await db.chunk.findMany({ where: { topicId: topic.id } })).reduce((n, c) => n + c.text.split(/\s+/).length, 0);
    expect(firstWords).toBeLessThanOrEqual(CFG.ingest.maxWordsPerQuest);
    expect(firstWords).toBeLessThan(words * copies * 0.6);

    // Starting a queued quest builds it from its own part, and does not split again.
    await db.topic.update({ where: { id: queued[0].id }, data: { status: "INGESTING" } });
    await runIngestion(queued[0].id);
    const second = await db.topic.findUniqueOrThrow({ where: { id: queued[0].id } });
    expect(second.ingestError).toBeNull();
    expect(second.status).toBe("READY_FOR_DIAGNOSTIC");
    expect(await db.topic.count({ where: { subjectId: subject.id } })).toBe(all.length);
    expect(await db.concept.count({ where: { topicId: second.id } })).toBeGreaterThan(1);
  });

  it("gives every concept key points, and checks an explanation from memory against them", async () => {
    const { db } = await import("@/server/db");
    const { checkRecall, keyPointsOf } = await import("@/server/services/learn");
    const topic = await db.topic.findFirstOrThrow({ where: { userId: made[0], status: "READY_FOR_DIAGNOSTIC" } });
    const concepts = await db.concept.findMany({ where: { topicId: topic.id } });
    for (const c of concepts) expect(JSON.parse(c.keyPointsJson).length).toBeGreaterThanOrEqual(1);
    const c = concepts[0];
    const points = await keyPointsOf(c);
    // Offline there is no grader: the learner ticks the points off themselves.
    const self = await checkRecall(topic, c.id, "Here is my explanation of the idea in my own words.");
    expect(self.graded).toBe(false);
    expect(self.points.map((p) => p.text)).toEqual(points);
    expect(self.points.every((p) => p.status === null)).toBe(true);
    // A blank answer is a failed recall with feedback, not an error.
    const blank = await checkRecall(topic, c.id, "  ");
    expect(blank.graded).toBe(true);
    expect(blank.points.every((p) => p.status === "missed")).toBe(true);
    // Quests built before key points existed get them on first use.
    await db.concept.update({ where: { id: c.id }, data: { keyPointsJson: "[]" } });
    expect((await keyPointsOf(await db.concept.findUniqueOrThrow({ where: { id: c.id } }))).length).toBeGreaterThanOrEqual(1);
  });

  it("builds in small steps that can each run in a separate request, with the same result", async () => {
    const { db } = await import("@/server/db");
    const { runIngestion } = await import("@/server/ingestion/pipeline");
    const make = () => db.topic.create({ data: { userId: made[0], title: "Probability", goal: "g", sourceName: "demo", startDate: "2026-01-01" } });
    const whole = await make();
    expect(await runIngestion(whole.id)).toBe(true);
    const stepped = await make();
    let calls = 0;
    const stages = new Set<string>();
    for (; calls < 200; calls++) {
      const t = await db.topic.findUniqueOrThrow({ where: { id: stepped.id } });
      if (t.status !== "INGESTING") break;
      stages.add(t.ingestStage);
      await runIngestion(stepped.id, 0); // a budget of zero: exactly one step per call, like a request that ran out of time
    }
    const [a, b] = await Promise.all([whole, stepped].map((t) => db.topic.findUniqueOrThrow({ where: { id: t.id } })));
    expect(b.status).toBe("READY_FOR_DIAGNOSTIC");
    expect(b.ingestStateJson).toBeNull();
    expect(b.ingestLeaseUntil).toBeNull();
    expect(calls).toBeGreaterThan(5);
    expect([...stages]).toEqual(expect.arrayContaining(["QUEUED", "EXTRACTING", "QUESTIONS"]));
    const count = async (id: string) => ({ concepts: await db.concept.count({ where: { topicId: id } }), questions: await db.question.count({ where: { topicId: id } }), chunks: await db.chunk.count({ where: { topicId: id } }) });
    expect(await count(b.id)).toEqual(await count(a.id));
    expect(JSON.parse(b.ingestCountsJson)).toEqual(JSON.parse(a.ingestCountsJson));
  });

  it("lets only one call work on a build at a time", async () => {
    const { db } = await import("@/server/db");
    const { runIngestion, stalledIngestions } = await import("@/server/ingestion/pipeline");
    const t = await db.topic.create({ data: { userId: made[0], title: "Probability", goal: "g", sourceName: "demo", startDate: "2026-01-01" } });
    await db.topic.update({ where: { id: t.id }, data: { ingestLeaseUntil: new Date(Date.now() + 60_000) } });
    expect(await runIngestion(t.id)).toBe(false); // someone else holds the lease
    expect(await stalledIngestions()).not.toContain(t.id);
    await db.topic.update({ where: { id: t.id }, data: { ingestLeaseUntil: new Date(Date.now() - 1000) } }); // that call died
    expect(await stalledIngestions()).toContain(t.id);
    expect(await runIngestion(t.id)).toBe(true);
    expect((await db.topic.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("READY_FOR_DIAGNOSTIC");
  });

  it("reports a missing upload instead of hanging", async () => {
    const { db } = await import("@/server/db");
    const { runIngestion } = await import("@/server/ingestion/pipeline");
    const t = await db.topic.create({ data: { userId: made[0], title: "Lost", goal: "g", sourceName: "book.pdf", sourceKey: "topics/none/source", startDate: "2026-01-01" } });
    await runIngestion(t.id);
    const r = await db.topic.findUniqueOrThrow({ where: { id: t.id } });
    expect(r.status).toBe("FAILED");
    expect(r.ingestError).toMatch(/could not be found/);
  });

  it("leaves ordinary material as a single quest", async () => {
    const { db } = await import("@/server/db");
    const { runIngestion } = await import("@/server/ingestion/pipeline");
    const { putObject, keys } = await import("@/server/storage");
    const { DEMO_BOOK } = await import("@/server/llm/demo");
    const topic = await db.topic.create({ data: { userId: made[0], title: "Small notes", goal: "Master it", sourceName: "notes.md", startDate: "2026-01-01" } });
    await putObject(keys.source(topic.id), DEMO_BOOK);
    await db.topic.update({ where: { id: topic.id }, data: { sourceKey: keys.source(topic.id) } });
    await runIngestion(topic.id);
    const t = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
    expect(t.status).toBe("READY_FOR_DIAGNOSTIC");
    expect(t.subjectId).toBeNull();
    expect(t.title).toBe("Small notes");
  });
});
