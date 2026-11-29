export async function register() {
  // On Vercel nothing runs between requests; the scheduled /api/cron/tick call does the ticker's job.
  if (process.env.NEXT_RUNTIME === "nodejs" && !process.env.VERCEL) {
    const { startTicker } = await import("./server/ticker");
    startTicker();
  }
}
