import { redirect } from "next/navigation";
import { requireTopic } from "@/server/auth";
import { j } from "@/server/db";
import { todayFor } from "@/server/clock";
import { latestReport } from "@/server/services/diagnostic";
import { Results } from "@/components/results";

export const metadata = { title: "Your starting point" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, topic } = await requireTopic(id);
  const report = await latestReport(id);
  if (!report) redirect(`/app/topics/${id}`);
  const availability = j<number[]>(topic.availabilityJson, []);
  const studyDays = availability.filter((m) => m > 0);
  return (
    <Results
      topicId={id}
      title={topic.title}
      emoji={topic.emoji}
      report={report}
      today={todayFor(user)}
      deadline={topic.deadline}
      dailyMinutes={studyDays.length ? Math.round(studyDays.reduce((a, b) => a + b, 0) / studyDays.length) : 30}
      studyDaysPerWeek={studyDays.length || 7}
      scope={topic.scope}
      awaiting={topic.status === "AWAITING_CONFIRMATION"}
    />
  );
}
