import { NextResponse } from "next/server";
import { getUser } from "@/server/auth";
import { db, j } from "@/server/db";

export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  const { id } = await ctx.params;
  const t = user ? await db.topic.findFirst({ where: { id, userId: user.id } }) : null;
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ status: t.status, title: t.title, stage: t.ingestStage, progress: t.ingestProgress, error: t.ingestError, counts: j(t.ingestCountsJson, {}) });
}
