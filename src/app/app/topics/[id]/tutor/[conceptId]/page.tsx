import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireTopic } from "@/server/auth";
import { db } from "@/server/db";
import { TutorChat } from "@/components/tutor-chat";

export const metadata = { title: "AI tutor" };

export default async function Page({ params }: { params: Promise<{ id: string; conceptId: string }> }) {
  const { id, conceptId } = await params;
  const { topic } = await requireTopic(id);
  const concept = await db.concept.findFirst({ where: { id: conceptId, topicId: id } });
  if (!concept) redirect(`/app/topics/${id}`);
  return (
    <div className="mx-auto max-w-3xl">
      <Link href={`/app/topics/${id}?tab=path`} className="-ml-1 inline-flex min-h-10 items-center gap-1 rounded-lg px-1 text-sm font-bold text-muted hover:text-ink"><ArrowLeft size={16} /> {topic.title}</Link>
      <header className="mb-4 mt-3">
        <p className="text-xs font-extrabold uppercase tracking-wide text-primary-text">AI tutor</p>
        <h1 className="display text-2xl font-semibold">{concept.name}</h1>
        <p className="text-sm text-muted">{topic.sourceMode === "OPEN" ? "Based on the AI-written lesson." : "Sticks strictly to your material."} Think out loud — rough answers are welcome.</p>
      </header>
      <TutorChat topicId={id} conceptId={concept.id} conceptName={concept.name} />
    </div>
  );
}
