import { redirect } from "next/navigation";
import { requireTopic } from "@/server/auth";
import { runView } from "@/server/services/learn";
import { levelInfo } from "@/server/engine/gamification";
import { todayFor } from "@/server/clock";
import { Runner } from "@/components/runner";

export const metadata = { title: "Quiz" };

export default async function Page({ params }: { params: Promise<{ id: string; runId: string }> }) {
  const { id, runId } = await params;
  const { user, topic } = await requireTopic(id);
  const view = await runView(topic, runId);
  if (!view) redirect(`/app/topics/${id}`);
  return <Runner topicId={id} topicTitle={topic.title} initial={view} sounds={user.soundsEnabled} today={todayFor(user)} levelTitle={levelInfo(user.xp).title} />;
}
