import { redirect } from "next/navigation";
import { requireTopic } from "@/server/auth";
import { Building } from "@/components/building";

export const metadata = { title: "Building your map" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { topic } = await requireTopic(id);
  if (!["INGESTING", "FAILED", "READY_FOR_DIAGNOSTIC"].includes(topic.status)) redirect(`/app/topics/${id}`);
  return <Building topicId={id} title={topic.title} emoji={topic.emoji} />;
}
