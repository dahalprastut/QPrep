import { after } from "next/server";
import { db } from "./db";
import { ensureFresh } from "./services/plan";
import { tick } from "./services/notify";
import { runIngestion, resumeIngestions, stepBudgetMs } from "./ingestion/pipeline";

/** Runs the next build step of a quest after the current response has been sent. Only call inside a request. */
export function kickIngestion(topicId: string) {
  after(() => runIngestion(topicId).then(() => undefined).catch((e) => console.error("[ingestion]", e)));
}

/**
 * Everything that has to happen even when nobody has the app open: day rollovers (missed tasks, streaks, new plans),
 * reminders, and builds that are waiting for their next step. Run every minute by the local ticker, and every few
 * minutes by the scheduled call to /api/cron/tick in production.
 */
export async function tickAll(budgetMs: number = stepBudgetMs()) {
  const started = Date.now();
  const users = await db.user.findMany({ where: { topics: { some: { status: { in: ["ACTIVE", "COMPLETED"] } } } } });
  let nudges = 0;
  for (const u of users) {
    try {
      const fresh = await ensureFresh(u);
      if (await tick(fresh)) nudges++;
    } catch (e) {
      console.error("[tick]", u.id, e);
    }
  }
  const builds = await resumeIngestions(Math.max(0, budgetMs - (Date.now() - started)));
  return { users: users.length, nudges, builds };
}
