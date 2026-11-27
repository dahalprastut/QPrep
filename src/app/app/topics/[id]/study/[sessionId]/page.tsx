import { redirect } from "next/navigation";
import { requireTopic } from "@/server/auth";
import { db } from "@/server/db";
import { conceptChunks } from "@/server/services/learn";
import { Study } from "@/components/study";

export const metadata = { title: "Study" };

export default async function Page({ params }: { params: Promise<{ id: string; sessionId: string }> }) {
  const { id, sessionId } = await params;
  const { topic } = await requireTopic(id);
  const s = await db.studySession.findFirst({ where: { id: sessionId, topicId: id } });
  if (!s || s.status === "DONE") redirect(`/app/topics/${id}`);
  if (s.status === "REPORTED") {
    const run = await db.quizRun.findFirst({ where: { sessionId: s.id }, orderBy: { createdAt: "desc" } });
    redirect(run ? `/app/topics/${id}/quiz/${run.id}` : `/app/topics/${id}`);
  }
  const concept = await db.concept.findUniqueOrThrow({ where: { id: s.conceptId } });
  const task = s.taskId ? await db.planTask.findUnique({ where: { id: s.taskId } }) : null;
  const chunks = await conceptChunks(concept);
  return (
    <Study
      topicId={id}
      topicTitle={topic.title}
      sessionId={s.id}
      concept={{ id: concept.id, name: concept.name, summary: concept.summary }}
      chunks={chunks.map((c) => ({ id: c.id, text: c.text, section: c.section, pageStart: c.pageStart, pageEnd: c.pageEnd }))}
      estMinutes={task?.estMinutes ?? concept.estMinutes}
      partLabel={task?.partLabel ?? null}
      isRelearn={task?.type === "RELEARN"}
      strict={topic.sourceMode !== "OPEN"}
      guide={concept.studyGuide}
    />
  );
}
