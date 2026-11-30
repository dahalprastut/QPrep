import Link from "next/link";
import { Plus, ArrowRight, Check, Droplets } from "lucide-react";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { todayFor } from "@/server/clock";
import { topicCard, weekStrip } from "@/server/services/views";
import { levelInfo } from "@/server/engine/gamification";
import { Ring, Bar, FeasibilityChip, Empty } from "@/components/ui";
import { diffDays, formatDate, relativeDay, minutesLabel } from "@/lib/dates";
import { QueuedCard, SubjectMenu } from "@/components/queued-card";

export const metadata = { title: "My quests" };

export default async function Dashboard() {
  const user = await requireUser();
  const today = todayFor(user);
  const [topics, subjects] = await Promise.all([db.topic.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }), db.subject.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } })]);
  const cards = await Promise.all(topics.map((t) => topicCard(t, user)));
  const [quests, week] = await Promise.all([db.dailyQuest.findMany({ where: { userId: user.id, date: today } }), weekStrip(user)]);
  const lvl = levelInfo(user.xp);
  const totalMin = cards.reduce((s, c) => s + c.pendingMinutes, 0);
  const totalTasks = cards.reduce((s, c) => s + c.pending.length, 0);
  type Card = (typeof cards)[number];
  // Inside a subject: parts of a split book in book order, then everything else oldest first.
  const inOrder = (list: Card[]) => [...list].sort((a, b) => (a.topic.partOrdinal ?? 1e6) - (b.topic.partOrdinal ?? 1e6) || a.topic.createdAt.getTime() - b.topic.createdAt.getTime());
  const groups = [
    ...subjects.map((sub) => ({ subject: sub as (typeof subjects)[number] | null, cards: inOrder(cards.filter((c) => c.topic.subjectId === sub.id)) })),
    { subject: null, cards: cards.filter((c) => !c.topic.subjectId) },
  ].filter((g) => g.subject || g.cards.length);
  return (
    <div className="space-y-6">
      <section className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
        <div className="card p-5">
          <p className="text-sm font-bold text-muted">{formatDate(today, { weekday: "long", month: "long", day: "numeric" })}</p>
          <h1 className="display mt-1 text-2xl font-semibold sm:text-3xl">Hi {user.name.split(" ")[0]} 👋</h1>
          <p className="mt-1 text-muted">
            {!topics.length ? "Let's plant your first idea." : totalTasks ? `Today: ${totalTasks} ${totalTasks === 1 ? "task" : "tasks"}, about ${minutesLabel(totalMin)}. Small steps, done often, win.` : cards.some((c) => c.doneToday) ? "Today's quests are done. Your future self says thanks. 🎉" : "Nothing is due today. Your garden is resting — so can you."}
          </p>
          <div className="mt-4 flex items-end gap-1.5" aria-label="Your last 7 days">
            {week.map((d) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                <div className={`grid h-9 w-full place-items-center rounded-xl text-sm ${d.active ? "bg-streak-soft text-streak" : d.frozen ? "bg-accent-soft text-accent" : "bg-card2 text-muted"} ${d.isToday ? "ring-2 ring-primary" : ""}`} title={`${formatDate(d.date)}: ${d.active ? `${d.minutes} min` : d.frozen ? "streak freeze used" : "no study"}`}>
                  {d.active ? "🔥" : d.frozen ? "❄️" : "·"}
                </div>
                <span className={`text-[11px] font-bold ${d.isToday ? "text-primary-text" : "text-muted"}`}>{formatDate(d.date, { weekday: "narrow" })}</span>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <div className="mb-1 flex justify-between text-xs font-bold text-muted">
              <span>Level {lvl.level} · {lvl.title}</span>
              <span>{lvl.into} / {lvl.span} XP</span>
            </div>
            <Bar pct={lvl.pct} color="var(--gold)" />
          </div>
        </div>
        <div className="card p-5">
          <h2 className="font-extrabold">Daily quests</h2>
          {quests.length ? (
            <ul className="mt-3 space-y-3">
              {quests.map((q) => (
                <li key={q.id}>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className={`font-semibold ${q.done ? "text-muted line-through" : ""}`}>{q.label}</span>
                    <span className={`chip ${q.done ? "bg-success-soft text-success" : "bg-gold-soft text-gold"}`}>{q.done ? <Check size={12} /> : null}+{q.xpReward} XP</span>
                  </div>
                  <Bar pct={(q.progress / q.target) * 100} height={7} color={q.done ? "var(--success)" : "var(--accent)"} className="mt-1.5" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">Quests appear once you have an active topic. They reward the habits that make learning stick.</p>
          )}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="display text-xl font-semibold">Your quests</h2>
          <Link href="/app/topics/new" className="btn btn-primary btn-sm"><Plus size={16} /> New quest</Link>
        </div>
        {!cards.length ? (
          <Empty emoji="🌱" title="Start your first quest">
            <p>Pick one chapter or theme you want to master. Upload your book or notes — or try the built-in demo book to see how it works.</p>
            <Link href="/app/topics/new" className="btn btn-primary mt-4">Create a quest</Link>
          </Empty>
        ) : (
          <div className="space-y-7">
            {groups.map((g) => {
              const firstQueued = g.cards.find((c) => c.topic.status === "QUEUED")?.topic.id;
              const busy = g.cards.some((c) => !["QUEUED", "COMPLETED"].includes(c.topic.status));
              return (
                <div key={g.subject?.id ?? "none"}>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="min-w-0 truncate font-extrabold">
                      {g.subject ? <><span aria-hidden>{g.subject.emoji}</span> {g.subject.name}</> : "Other quests"}
                      <span className="ml-2 text-sm font-semibold text-muted">{g.cards.length} {g.cards.length === 1 ? "quest" : "quests"}</span>
                    </h3>
                    {g.subject && (
                      <div className="flex shrink-0 items-center gap-1">
                        <Link href={`/app/topics/new?subject=${g.subject.id}`} className="btn btn-soft btn-sm"><Plus size={14} /> Add quest</Link>
                        <SubjectMenu id={g.subject.id} name={g.subject.name} />
                      </div>
                    )}
                  </div>
                  {!g.cards.length && <p className="card p-4 text-sm text-muted">No quests here yet. Add one chapter or theme to get going.</p>}
                  <div className="grid gap-4 md:grid-cols-2">
                    {g.cards.map(({ topic: t, progress: p, pending, pendingMinutes, thirsty, nextDate, doneToday, counts }) => {
                      if (t.status === "QUEUED") return <QueuedCard key={t.id} id={t.id} title={t.title} emoji={t.emoji} planned={!t.sourceName} upNext={!busy && t.id === firstQueued} />;
              const base = `/app/topics/${t.id}`;
              const st = t.status;
              const href = st === "INGESTING" || st === "FAILED" ? `${base}/building` : st === "READY_FOR_DIAGNOSTIC" || st === "DIAGNOSING" ? `${base}/diagnostic` : st === "AWAITING_CONFIRMATION" ? `${base}/results` : base;
              const days = t.deadline ? diffDays(today, t.deadline) : null;
              return (
                <Link key={t.id} href={href} className="card group block p-5 transition-transform hover:-translate-y-0.5">
                  <div className="flex items-start gap-4">
                    <Ring pct={p.pct} size={68} color={st === "COMPLETED" ? "var(--success)" : "var(--primary)"}>
                      <span className="text-2xl" aria-hidden>{t.emoji}</span>
                    </Ring>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-lg font-extrabold">{t.title}</h3>
                      {st === "ACTIVE" || st === "COMPLETED" || st === "PAUSED" ? (
                        <>
                          <p className="text-sm text-muted">{p.pct}% mastered · {p.mastered}/{p.total} concepts in bloom</p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {st === "PAUSED" && <span className="chip">Paused</span>}
                            {st === "COMPLETED" && <span className="chip bg-success-soft text-success">🏆 Mastered</span>}
                            {st === "ACTIVE" && <FeasibilityChip value={t.feasibility} />}
                            {days != null && st === "ACTIVE" && <span className="chip">{days >= 0 ? `${days} days left` : `${-days} days past deadline`}</span>}
                            {thirsty > 0 && <span className="chip bg-accent-soft text-accent"><Droplets size={12} /> {thirsty} thirsty</span>}
                          </div>
                        </>
                      ) : (
                        <p className="text-sm text-muted">
                          {st === "INGESTING" ? `Building your knowledge map… ${t.ingestProgress}%` : st === "FAILED" ? "We hit a problem reading this material." : st === "AWAITING_CONFIRMATION" ? "Skill check done — your results are ready." : `${counts.concepts ?? 0} concepts mapped. Next: a quick skill check.`}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3 text-sm">
                    <span className="font-semibold text-muted">
                      {st === "ACTIVE" ? (pending.length ? `Today: ${pending.length} ${pending.length === 1 ? "task" : "tasks"} · ~${minutesLabel(pendingMinutes)}` : doneToday ? "Done for today ✓" : nextDate ? `Next session ${relativeDay(nextDate, today)}` : "Nothing due") : st === "COMPLETED" ? (pending.length ? `Upkeep today: ${pending.length} short ${pending.length === 1 ? "review" : "reviews"} · ~${minutesLabel(pendingMinutes)}` : nextDate ? `Next upkeep review ${relativeDay(nextDate, today)}` : "Mastered and kept") : st === "PAUSED" ? "Resume whenever you're ready" : ""}
                    </span>
                    <span className="inline-flex items-center gap-1 font-extrabold text-primary-text">
                      {(st === "ACTIVE" || st === "COMPLETED") && pending.length ? "Start" : st === "READY_FOR_DIAGNOSTIC" ? "Start skill check" : st === "DIAGNOSING" ? "Continue" : st === "AWAITING_CONFIRMATION" ? "See results" : st === "FAILED" ? "Fix it" : "Open"} <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
