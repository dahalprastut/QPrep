import { redirect } from "next/navigation";
import { requireTopic } from "@/server/auth";
import { startDiagnostic, diagnosticView } from "@/server/services/diagnostic";
import { DiagnosticRunner } from "@/components/diagnostic-runner";

export const metadata = { title: "Skill check" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, topic } = await requireTopic(id);
  if (topic.status === "AWAITING_CONFIRMATION") redirect(`/app/topics/${id}/results`);
  if (topic.status === "INGESTING" || topic.status === "FAILED") redirect(`/app/topics/${id}/building`);
  if (topic.status !== "READY_FOR_DIAGNOSTIC" && topic.status !== "DIAGNOSING") redirect(`/app/topics/${id}`);
  await startDiagnostic(topic, user);
  const view = await diagnosticView(id);
  if (!view) redirect(`/app/topics/${id}/results`);
  return <DiagnosticRunner topicId={id} initial={view} sounds={user.soundsEnabled} />;
}
