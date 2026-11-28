import { db } from "./db";
import { ensureFresh } from "./services/plan";
import { tick } from "./services/notify";
import { resumeIngestions } from "./ingestion/pipeline";

const g = globalThis as unknown as { __qprepTicker?: NodeJS.Timeout };

/** Background loop (one per server process): day rollovers and nudges, even when nobody has the app open. */
export function startTicker() {
  if (g.__qprepTicker) return;
  void resumeIngestions().catch(() => {});
  g.__qprepTicker = setInterval(async () => {
    try {
      const users = await db.user.findMany({ where: { topics: { some: { status: { in: ["ACTIVE", "COMPLETED"] } } } } });
      for (const u of users) {
        const fresh = await ensureFresh(u);
        await tick(fresh);
      }
    } catch (e) {
      console.error("[ticker]", e);
    }
  }, 60_000);
}
