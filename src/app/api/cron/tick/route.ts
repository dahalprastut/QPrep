import { NextResponse } from "next/server";
import { tickAll } from "@/server/background";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Scheduled work: day rollovers, reminders, and the next step of any quest still being built.
 * Call it every few minutes with `Authorization: Bearer <CRON_SECRET>` (Supabase pg_cron, see docs/DEPLOY.md).
 * Vercel's own cron sends the same header, but on the Hobby plan it can only run once a day.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const out = await tickAll(200_000);
  return NextResponse.json({ ok: true, ...out });
}
