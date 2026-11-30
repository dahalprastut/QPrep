import { requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { todayFor } from "@/server/clock";
import { aiStatus } from "@/server/llm/gateway";
import { Wizard } from "@/components/wizard";
import { MAX_UPLOAD_MB } from "@/server/storage";

export const metadata = { title: "New quest" };

export default async function NewTopic({ searchParams }: { searchParams: Promise<{ subject?: string; planned?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const [ai, subjects, planned] = await Promise.all([
    aiStatus(user.id),
    db.subject.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, emoji: true } }),
    sp.planned ? db.topic.findFirst({ where: { id: sp.planned, userId: user.id, status: "QUEUED", sourceName: null } }) : null,
  ]);
  const initial = planned ? { subjectId: planned.subjectId ?? undefined, title: planned.title, plannedId: planned.id } : { subjectId: sp.subject };
  return <Wizard today={todayFor(user)} ai={ai.mode === "shared" ? "free" : ai.mode} subjects={subjects} initial={initial} maxUploadMb={MAX_UPLOAD_MB} />;
}
