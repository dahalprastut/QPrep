import Link from "next/link";
import type { Topic, User } from "@prisma/client";
import { Check, Clock, Droplets, Swords, BookOpen, RotateCcw, Play } from "lucide-react";
import { db } from "@/server/db";
import { todayFor } from "@/server/clock";
import { tasksFor, type TaskView, type gardenOf } from "@/server/services/views";
import { startTaskAction, addTimeAction, waterAction, setTopicStatusAction } from "@/app/actions";
import { Markdown } from "@/components/markdown";
import { addDays, formatDate, relativeDay, minutesLabel } from "@/lib/dates";

type Garden = Awaited<ReturnType<typeof gardenOf>>;
const ICON: Record<string, { Icon: typeof Check; cls: string; verb: string }> = {
  REVIEW: { Icon: Droplets, cls: "bg-accent-soft text-accent", verb: "Water" },
  RELEARN: { Icon: RotateCcw, cls: "bg-streak-soft text-streak", verb: "Refresh" },
  MILESTONE_TEST: { Icon: Swords, cls: "bg-danger-soft text-danger", verb: "Fight" },
  LEARN: { Icon: BookOpen, cls: "bg-primary-soft text-primary-text", verb: "Learn" },
};

function TaskCard({ t, topicId, first }: { t: TaskView; topicId: string; first: boolean }) {
  const { Icon, cls, verb } = ICON[t.type] ?? ICON.LEARN;
  const done = t.status === "DONE";
  return (
    <li className={`card flex flex-wrap items-center gap-3 p-4 sm:flex-nowrap ${done ? "opacity-70" : ""}`}>
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${done ? "bg-success-soft text-success" : cls}`}>{done ? <Check size={20} /> : <Icon size={20} />}</span>
      <div className="min-w-0 flex-1">
        <p className={`line-clamp-2 font-extrabold leading-snug ${done ? "line-through" : ""}`}>{t.title}{t.partLabel ? <span className="font-semibold text-muted"> · {t.partLabel}</span> : null}</p>
        <p className="truncate text-sm text-muted">{t.subtitle}</p>
        <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-bold text-muted"><Clock size={12} /> ~{minutesLabel(t.estMinutes)}</p>
      </div>
      {!done && (
        <form action={startTaskAction.bind(null, topicId, t.id)} className="w-full sm:w-auto">
          <button className={`btn w-full sm:btn-sm sm:w-auto ${first ? "btn-primary anim-pulse" : "btn-soft"}`}><Play size={14} /> {t.status === "IN_PROGRESS" ? "Continue" : verb}</button>
        </form>
      )}
    </li>
  );
}

export async function TodayTab({ topic, user, garden, welcome }: { topic: Topic; user: User; garden: Garden; welcome: boolean }) {
  const today = todayFor(user);
  const tasks = await tasksFor(topic, today);
  const pending = tasks.filter((t) => t.status === "PENDING" || t.status === "IN_PROGRESS");
  const done = tasks.filter((t) => t.status === "DONE");
  const upcoming = await db.planTask.findMany({ where: { topicId: topic.id, date: { gt: today, lte: addDays(today, 21) }, status: "PENDING" }, orderBy: [{ date: "asc" }, { ordinal: "asc" }] });
  const byDate = new Map<string, typeof upcoming>();
  for (const u of upcoming) byDate.set(u.date, [...(byDate.get(u.date) ?? []), u]);
  const nameOf = new Map(garden.concepts.map((c) => [c.id, c.name]));
  const msOf = new Map(garden.milestones.map((m) => [m.id, m.title]));
  const thirsty = garden.concepts.filter((c) => c.inScope && c.health != null && c.health < 0.82);
  const inTask = new Set(pending.filter((t) => t.type === "REVIEW").flatMap((t) => t.conceptIds));
  const extraThirsty = thirsty.filter((c) => !inTask.has(c.id));
  const firstPending = pending[0]?.id;

  if (topic.status === "PAUSED") {
    return (
      <div className="card p-6 text-center">
        <div className="text-4xl">⏸️</div>
        <h2 className="display mt-2 text-xl font-semibold">This quest is paused</h2>
        <p className="text-muted">Nothing is scheduled and your streak is safe. Your plan will re-adjust the moment you come back.</p>
        <form action={setTopicStatusAction.bind(null, topic.id, "ACTIVE")}><button className="btn btn-primary mt-4">Resume quest</button></form>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {welcome && topic.welcome && (
        <div className="card anim-pop border-primary bg-primary-soft p-5">
          <h2 className="display text-lg font-semibold">Your plan is ready 🎉</h2>
          <Markdown className="text-sm">{topic.welcome}</Markdown>
        </div>
      )}
      {topic.status === "COMPLETED" && (
        <div className="card bg-success-soft p-5 text-center">
          <div className="text-4xl">🏆</div>
          <h2 className="display mt-1 text-xl font-semibold">100% — every concept is in bloom</h2>
          <p className="text-sm text-muted">You did this one review at a time. To stay sharp, water plants when they get thirsty — a few minutes now and then.</p>
        </div>
      )}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="display text-xl font-semibold">Today&apos;s quest</h2>
          {tasks.length > 0 && <span className="chip">{done.length}/{tasks.length} done</span>}
        </div>
        {tasks.length ? (
          <ul className="space-y-2.5">
            {tasks.map((t) => <TaskCard key={t.id} t={t} topicId={topic.id} first={t.id === firstPending} />)}
          </ul>
        ) : (
          <div className="card p-6 text-center">
            <div className="text-4xl">🌤️</div>
            <h3 className="mt-1 text-lg font-extrabold">Nothing is due today</h3>
            <p className="text-muted">{upcoming[0] ? `Your next session is ${relativeDay(upcoming[0].date, today)}. Resting between reviews is part of how memory strengthens.` : "You are all caught up."}</p>
          </div>
        )}
        {tasks.length > 0 && !pending.length && (
          <div className="card anim-pop mt-3 bg-success-soft p-5 text-center">
            <p className="text-lg font-extrabold text-success">Done for today 🎉</p>
            <p className="text-sm text-muted">{upcoming[0] ? `Next up ${relativeDay(upcoming[0].date, today)}.` : ""} Consistency beats intensity — see you then.</p>
          </div>
        )}
      </section>

      {extraThirsty.length > 0 && (
        <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="font-extrabold">💧 {extraThirsty.length} {extraThirsty.length === 1 ? "plant is" : "plants are"} getting thirsty</p>
            <p className="text-sm text-muted">Optional: a quick watering now keeps them from wilting.</p>
          </div>
          <form action={waterAction.bind(null, topic.id, extraThirsty.map((c) => c.id))}><button className="btn btn-accent btn-sm"><Droplets size={15} /> Water now</button></form>
        </section>
      )}

      {topic.status === "ACTIVE" && (
        <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="font-extrabold">Got extra time today?</p>
            <p className="text-sm text-muted">Pull tomorrow&apos;s work forward. The rest of the plan shifts with you.</p>
          </div>
          <div className="flex gap-2">
            {[15, 30].map((m) => (
              <form key={m} action={addTimeAction.bind(null, topic.id, m)}><button className="btn btn-ghost btn-sm">+{m} min</button></form>
            ))}
          </div>
        </section>
      )}

      {byDate.size > 0 && (
        <section>
          <h2 className="mb-2 font-extrabold">Coming up</h2>
          <ol className="card divide-y divide-line">
            {[...byDate.entries()].slice(0, 6).map(([date, list]) => (
              <li key={date} className="flex items-start gap-3 p-3.5">
                <div className="w-20 shrink-0">
                  <p className="text-sm font-extrabold">{formatDate(date, { weekday: "short" })}</p>
                  <p className="text-xs text-muted">{formatDate(date)}</p>
                </div>
                <div className="min-w-0 flex-1 space-y-0.5 text-sm">
                  {list.map((t) => {
                    const ids = JSON.parse(t.conceptIdsJson) as string[];
                    return (
                      <p key={t.id} className="truncate">
                        {t.type === "REVIEW" ? `💧 Water ${ids.length} ${ids.length === 1 ? "plant" : "plants"}` : t.type === "MILESTONE_TEST" ? `⚔️ Boss battle: ${msOf.get(t.milestoneId ?? "") ?? ""}` : `${t.type === "RELEARN" ? "🔁 Refresher" : "📖 Learn"}: ${nameOf.get(ids[0]) ?? ""}${t.partLabel ? ` (${t.partLabel})` : ""}`}
                      </p>
                    );
                  })}
                </div>
                <span className="chip shrink-0">~{minutesLabel(list.reduce((s, t) => s + t.estMinutes, 0))}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-muted">This schedule assumes reviews go well. Whatever actually happens, it re-plans itself. <Link className="font-bold text-primary-text" href={`/app/topics/${topic.id}?tab=plan`}>Change my schedule</Link></p>
        </section>
      )}
    </div>
  );
}
