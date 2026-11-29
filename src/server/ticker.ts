import { db } from "./db";
import { tickAll } from "./background";

const g = globalThis as unknown as { __qprepTicker?: NodeJS.Timeout };

/**
 * Background loop for a long-running server (`npm run dev`, or `npm start` on your own machine). On Vercel there is
 * no long-running process; the scheduled call to /api/cron/tick does this job instead.
 */
export function startTicker() {
  if (g.__qprepTicker) return;
  // This is the only process, so a build lease left over from before a restart belongs to nobody.
  void db.topic.updateMany({ where: { status: "INGESTING" }, data: { ingestLeaseUntil: null } }).then(() => tickAll(Infinity)).catch((e) => console.error("[ticker]", e));
  g.__qprepTicker = setInterval(() => void tickAll(Infinity).catch((e) => console.error("[ticker]", e)), 60_000);
}
