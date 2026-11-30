import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireTopic } from "@/server/auth";
import { db } from "@/server/db";
import { todayFor } from "@/server/clock";
import { gardenOf } from "@/server/services/views";
import { progressOf } from "@/server/services/plan";
import { TabScroller } from "@/components/tab-scroller";
import { Ring, FeasibilityChip } from "@/components/ui";
import { diffDays, formatDate } from "@/lib/dates";
import { TodayTab } from "@/components/topic/today";
import { PathTab } from "@/components/topic/path";
import { GardenTab } from "@/components/topic/garden";
import { MapTab } from "@/components/topic/map";
import { StatsTab } from "@/components/topic/stats";
import { NotebookTab } from "@/components/topic/notebook";
import { PlanSettings } from "@/components/topic/plan-settings";
import { ConceptPanel } from "@/components/topic/concept-panel";
import { j } from "@/server/db";

const TABS = [
  { key: "today", label: "Today", emoji: "☀️" },
  { key: "path", label: "Path", emoji: "🗺️" },
  { key: "garden", label: "Garden", emoji: "🌱" },
  { key: "map", label: "Skill map", emoji: "🕸️" },
  { key: "stats", label: "Stats", emoji: "📊" },
  { key: "notebook", label: "Notebook", emoji: "📓" },
  { key: "plan", label: "Plan settings", emoji: "⚙️" },
];

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await db.topic.findUnique({ where: { id }, select: { title: true } });
  return { title: t?.title ?? "Quest" };
}

export default async function TopicPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { user, topic } = await requireTopic(id);
  if (topic.status === "QUEUED") redirect("/app");
  if (topic.status === "INGESTING" || topic.status === "FAILED") redirect(`/app/topics/${id}/building`);
  if (topic.status === "READY_FOR_DIAGNOSTIC" || topic.status === "DIAGNOSING") redirect(`/app/topics/${id}/diagnostic`);
  if (topic.status === "AWAITING_CONFIRMATION") redirect(`/app/topics/${id}/results`);
  const tab = TABS.some((t) => t.key === sp.tab) ? sp.tab! : "today";
  const today = todayFor(user);
  const garden = await gardenOf(topic, user);
  const concepts = await db.concept.findMany({ where: { topicId: id } });
  const p = progressOf(topic, concepts);
  const days = topic.deadline ? diffDays(today, topic.deadline) : null;
  const base = `/app/topics/${id}`;
  return (
    <div className="space-y-4">
      <Link href="/app" className="-ml-1 inline-flex min-h-10 items-center gap-1 rounded-lg px-1 text-sm font-bold text-muted hover:text-ink"><ArrowLeft size={16} /> All quests</Link>
      <header className="card grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5 p-4 sm:gap-x-4 sm:p-5">
        <Ring pct={p.pct} size={60} stroke={6} color={p.allMastered ? "var(--success)" : "var(--primary)"}>
          <span className="display text-base font-semibold">{p.pct}%</span>
        </Ring>
        <div className="min-w-0">
          <h1 className="display line-clamp-2 text-lg font-semibold leading-snug sm:text-2xl">{topic.emoji} {topic.title}</h1>
          <p className="text-sm text-muted">{p.mastered} mastered · {p.reviewing} growing · {p.learning + p.available + p.locked} to learn</p>
        </div>
        <div className="col-span-2 sm:col-span-1 sm:col-start-2">
          <div className="flex flex-wrap gap-1.5">
            {topic.status === "COMPLETED" ? <span className="chip bg-success-soft text-success">🏆 100% mastered</span> : topic.status === "PAUSED" ? <span className="chip">Paused</span> : <FeasibilityChip value={topic.feasibility} />}
            {days != null && topic.status === "ACTIVE" && <span className="chip">{days >= 0 ? `${days} days to deadline` : `${-days} days past deadline`}</span>}
            {topic.projectedCompletion && topic.status === "ACTIVE" && <span className="chip">100% by ~{formatDate(topic.projectedCompletion)}</span>}
            {topic.sourceMode === "OPEN" && <span className="chip" title="This course was written by AI, not taken from your own book">AI-generated course</span>}
          </div>
        </div>
      </header>
      <TabScroller label="Sections">
        <div className="flex w-max gap-1.5">
          {TABS.map((t) => (
            <Link key={t.key} href={`${base}?tab=${t.key}`} scroll={false} aria-current={tab === t.key ? "page" : undefined} className={`flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-sm font-bold ${tab === t.key ? "bg-primary text-on-primary" : "bg-card text-muted border border-line hover:text-ink"}`}>
              <span aria-hidden>{t.emoji}</span>{t.label}
            </Link>
          ))}
        </div>
      </TabScroller>
      {tab === "today" && <TodayTab topic={topic} user={user} garden={garden} welcome={sp.welcome === "1"} />}
      {tab === "path" && <PathTab topic={topic} garden={garden} today={today} />}
      {tab === "garden" && <GardenTab topic={topic} garden={garden} today={today} />}
      {tab === "map" && <MapTab topic={topic} garden={garden} />}
      {tab === "stats" && <StatsTab topic={topic} user={user} garden={garden} />}
      {tab === "notebook" && <NotebookTab topic={topic} q={sp.q ?? ""} garden={garden} />}
      {tab === "plan" && (
        <PlanSettings
          topicId={id}
          today={today}
          initial={{ title: topic.title, deadline: topic.deadline ?? "", availability: j<number[]>(topic.availabilityJson, [30, 30, 30, 30, 30, 30, 30]), preferredStartMin: topic.preferredStartMin, scope: topic.scope, tutorStyle: topic.tutorStyle, blackouts: j<Record<string, number>>(topic.blackoutsJson, {}), status: topic.status }}
        />
      )}
      {sp.c && <ConceptPanel topic={topic} garden={garden} conceptId={sp.c} tab={tab} today={today} />}
    </div>
  );
}
