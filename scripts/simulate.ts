/**
 * End-to-end simulation (no browser, mock LLM): a learner signs up, takes the skill check, then studies
 * day by day until the topic reaches 100%. Run: npx tsx scripts/simulate.ts [accuracy] [deadlineDays] [skipEvery]
 *
 * Seed mode (npm run db:seed): SEED_DAYS=12 creates demo@qprep.local / demo12345 with 12 days of history ending today.
 */
import { db, j } from "../src/server/db";
import { withLocalDb } from "../src/server/local-postgres";
import { hashPassword } from "../src/server/auth-lite";
import { runIngestion } from "../src/server/ingestion/pipeline";
import { startDiagnostic, diagnosticView, answerDiagnostic, acceptPlan, latestReport } from "../src/server/services/diagnostic";
import { ensureFresh, progressOf } from "../src/server/services/plan";
import { startTask, submitReport, runView, answerRun, checkRecall, answerRecall } from "../src/server/services/learn";
import { tick } from "../src/server/services/notify";
import { todayFor } from "../src/server/clock";
import { addDays } from "../src/lib/dates";

const accuracy = Number(process.argv[2] ?? 0.85);
const deadlineDays = Number(process.argv[3] ?? 45);
const skipEvery = Number(process.argv[4] ?? 0);
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

async function main() {
  const stopDb = await withLocalDb();
  try {
    await simulate();
  } finally {
    await db.$disconnect();
    await stopDb();
  }
}

async function simulate() {
  const seedDays = Number(process.env.SEED_DAYS ?? 0);
  const email = seedDays ? "demo@qprep.local" : `sim-${Date.now()}@example.com`;
  if (seedDays) await db.user.deleteMany({ where: { email } });
  let user = await db.user.create({ data: { email, name: seedDays ? "Demo Learner" : "Sim", passwordHash: hashPassword(seedDays ? "demo12345" : "x"), timezone: process.env.SEED_TZ ?? "UTC", timeOffsetMin: -seedDays * 1440 } });
  const today = todayFor(user);
  const topic0 = await db.topic.create({ data: { userId: user.id, emoji: "🎲", title: "A Friendly Introduction to Probability", goal: "Master basic probability", sourceName: "demo", startDate: today, deadline: deadlineDays ? addDays(today, deadlineDays) : null, availabilityJson: "[30,30,30,30,30,30,30]" } });
  await runIngestion(topic0.id);
  let topic = await db.topic.findUniqueOrThrow({ where: { id: topic0.id } });
  console.log("ingest:", topic.status, topic.ingestCountsJson, topic.ingestError ?? "");
  await startDiagnostic(topic, user);
  for (;;) {
    const v = await diagnosticView(topic.id);
    if (!v) break;
    const q = await db.question.findUniqueOrThrow({ where: { id: v.question.id }, include: { concept: true } });
    const knows = q.concept.ordinal < 3; // knows chapter 1 only
    const right = knows ? rand() < 0.95 : rand() < 0.2;
    const wrong = v.question.options.find((o) => o.id !== q.correctOptionId)!.id;
    const r = await answerDiagnostic(topic, user, { questionId: q.id, optionId: right ? q.correctOptionId : knows ? wrong : null, idk: !right && !knows, confidence: right ? 3 : 2, latencyMs: 8000 });
    if (r.done) break;
  }
  const rep = (await latestReport(topic.id))!;
  console.log(`diagnostic: asked=${rep.asked} correct=${rep.correct} level=${rep.level} strengths=${rep.strengths.length} gaps=${rep.gaps.length} est=${JSON.stringify(rep.estimate)}`);
  console.log("studyFirst:", rep.studyFirst.join(" | "));
  topic = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
  await acceptPlan(topic, user, { deadline: topic.deadline, scope: "FULL" });

  for (let day = 0; day < 200; day++) {
    user = await ensureFresh(await db.user.findUniqueOrThrow({ where: { id: user.id } }));
    topic = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
    const d = todayFor(user);
    const lastSeedDay = seedDays > 0 && day === seedDays;
    const skip = lastSeedDay || (skipEvery > 0 && day > 0 && day % skipEvery === 0); // seed mode leaves today's tasks for you
    const log: string[] = [];
    if (!skip) {
      for (let guard = 0; guard < 12; guard++) {
        const task = await db.planTask.findFirst({ where: { topicId: topic.id, date: d, status: { in: ["PENDING", "IN_PROGRESS"] } }, orderBy: { ordinal: "asc" } });
        if (!task) break;
        topic = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
        let { url } = await startTask(topic, user, task.id);
        if (url.includes("/study/")) {
          const sid = url.split("/study/")[1];
          // Step 2-3 of the method: explain it from memory, then check it against the key points.
          const study = await db.studySession.findUniqueOrThrow({ where: { id: sid } });
          const check = await checkRecall(topic, study.conceptId, "An explanation written from memory, in my own words.");
          const covered = check.points.filter(() => rand() < accuracy).length;
          ({ url } = await submitReport(topic, user, sid, { minutes: task.estMinutes, coveragePct: 100, difficulty: 3, confidence: 4, notes: "", recall: { text: "An explanation written from memory, in my own words.", covered, total: check.points.length } }));
        }
        const runId = url.split("/quiz/")[1];
        for (let k = 0; k < 60 && runId; k++) {
          const v = await runView(topic, runId);
          if (v?.recall) {
            // A review answered by explaining the concept from memory.
            const check = await checkRecall(topic, v.recall.conceptId, "What I remember about this idea.");
            await answerRecall(topic, user, runId, { conceptId: v.recall.conceptId, text: "What I remember about this idea.", covered: check.points.filter(() => rand() < accuracy).length, total: check.points.length, latencyMs: 40000 });
            continue;
          }
          if (!v || !v.question) break;
          const q = await db.question.findUniqueOrThrow({ where: { id: v.question.id } });
          const right = rand() < accuracy;
          const wrong = v.question.options.find((o) => o.id !== q.correctOptionId)!.id;
          await answerRun(topic, user, runId, { questionId: q.id, optionId: right ? q.correctOptionId : wrong, idk: false, confidence: right ? 3 : 2, latencyMs: 6000 });
        }
        const done = await runView(topic, runId);
        log.push(`${task.type}${task.type === "REVIEW" ? `(${j<string[]>(task.conceptIdsJson, []).length})` : ""}${done?.result ? (done.result.passed ? "" : "✗") : "?"}`);
      }
    }
    const n = await tick(await db.user.findUniqueOrThrow({ where: { id: user.id } }));
    topic = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
    const concepts = await db.concept.findMany({ where: { topicId: topic.id } });
    const p = progressOf(topic, concepts);
    const u = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    console.log(`${d} d${String(day).padStart(2)} ${String(p.pct).padStart(3)}% M${p.mastered} R${p.reviewing} L${p.learning} A${p.available} X${p.locked} | streak ${u.currentStreak} ❄${u.streakFreezes} xp ${u.xp} | proj ${topic.projectedCompletion} ${topic.feasibility} | ${skip ? "(skipped)" : log.join(" ") || "-"}${n ? ` | notif ${n}` : ""}`);
    if (topic.status === "COMPLETED") {
      console.log(`\n✅ COMPLETED on day ${day} (${d}); deadline ${topic.deadline}`);
      break;
    }
    if (lastSeedDay) break;
    await db.user.update({ where: { id: user.id }, data: { timeOffsetMin: { increment: 1440 } } });
  }
  const badges = await db.userBadge.findMany({ where: { userId: user.id } });
  const notifs = await db.notification.findMany({ where: { userId: user.id } });
  console.log("badges:", badges.map((b) => b.badgeKey).join(", "));
  console.log("notifications:", notifs.map((n) => n.type).join(", "));
  if (seedDays) {
    await db.user.update({ where: { id: user.id }, data: { timeOffsetMin: 0 } });
    console.log("\nSeeded. Log in with demo@qprep.local / demo12345");
  }
  else await db.user.delete({ where: { id: user.id } });
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
