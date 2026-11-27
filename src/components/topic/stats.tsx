import type { Topic, User } from "@prisma/client";
import { db } from "@/server/db";
import { todayFor } from "@/server/clock";
import type { gardenOf } from "@/server/services/views";
import { retrievability } from "@/server/engine/srs";
import { BADGES } from "@/server/engine/gamification";
import { addDays, formatDate, weekday, minutesLabel } from "@/lib/dates";

type Garden = Awaited<ReturnType<typeof gardenOf>>;

function LineChart({ series, labels, yMax = 100, unit = "%", height = 160 }: { series: { name: string; color: string; points: number[]; dashed?: boolean }[]; labels: [string, string]; yMax?: number; unit?: string; height?: number }) {
  const W = 520, H = height, L = 34, B = 22, T = 8;
  const n = Math.max(2, ...series.map((s) => s.points.length));
  const x = (i: number) => L + (i / (n - 1)) * (W - L - 8);
  const y = (v: number) => T + (1 - v / yMax) * (H - T - B);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={series.map((s) => `${s.name}: from ${Math.round(s.points[0] ?? 0)}${unit} to ${Math.round(s.points[s.points.length - 1] ?? 0)}${unit}`).join("; ")}>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={L} x2={W - 8} y1={y(yMax * f)} y2={y(yMax * f)} stroke="var(--line)" />
          <text x={L - 6} y={y(yMax * f) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">{Math.round(yMax * f)}{unit}</text>
        </g>
      ))}
      {series.map((s) => (
        <g key={s.name}>
          <path d={s.points.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("")} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" strokeDasharray={s.dashed ? "5 5" : undefined} />
          {s.points.length === 1 && <circle cx={x(0)} cy={y(s.points[0])} r="4" fill={s.color} />}
        </g>
      ))}
      <text x={L} y={H - 5} fontSize="10" fill="var(--muted)">{labels[0]}</text>
      <text x={W - 8} y={H - 5} fontSize="10" fill="var(--muted)" textAnchor="end">{labels[1]}</text>
    </svg>
  );
}

export async function StatsTab({ topic, user, garden }: { topic: Topic; user: User; garden: Garden }) {
  const today = todayFor(user);
  const from = addDays(today, -83);
  const [days, snaps, attempts, sessions, reviews, badges] = await Promise.all([
    db.dayActivity.findMany({ where: { userId: user.id, date: { gte: from } } }),
    db.progressSnapshot.findMany({ where: { topicId: topic.id }, orderBy: { date: "asc" } }),
    db.attempt.findMany({ where: { topicId: topic.id }, select: { correct: true, confidence: true, idk: true, errorType: true, context: true } }),
    db.studySession.aggregate({ where: { topicId: topic.id }, _sum: { reportedMinutes: true }, _count: true }),
    db.reviewLog.count({ where: { topicId: topic.id } }),
    db.userBadge.findMany({ where: { userId: user.id } }),
  ]);
  const act = new Map(days.map((d) => [d.date, d]));
  const startPad = weekday(from);
  const cells = Array.from({ length: 84 }, (_, i) => addDays(from, i));
  const practice = attempts.filter((a) => a.context !== "DIAGNOSTIC");
  const acc = practice.length ? Math.round((practice.filter((a) => a.correct).length / practice.length) * 100) : null;
  const conf = [1, 2, 3].map((c) => {
    const list = attempts.filter((a) => a.confidence === c);
    return { c, n: list.length, acc: list.length ? Math.round((list.filter((a) => a.correct).length / list.length) * 100) : null };
  });
  const learned = garden.concepts.filter((c) => c.stability && c.health != null);
  const forecast = Array.from({ length: 31 }, (_, t) => (learned.length ? (learned.reduce((s, c) => s + retrievability(c.stability!, (c.health != null ? elapsedFrom(c.health, c.stability!) : 0) + t), 0) / learned.length) * 100 : 0));
  const kept = forecast.map((v, i) => Math.max(v, Math.min(forecast[0], 90 + (forecast[0] - 90) * Math.exp(-i / 6))));
  const err = (t: string) => attempts.filter((a) => a.errorType === t).length;
  const earned = new Set(badges.map((b) => b.badgeKey));
  const totalMin = days.reduce((s, d) => s + d.minutes, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Time invested", value: minutesLabel(sessions._sum.reportedMinutes ?? 0), sub: `${sessions._count} study sessions` },
          { label: "Reviews done", value: String(reviews), sub: "each one extends the memory" },
          { label: "Practice accuracy", value: acc != null ? `${acc}%` : "—", sub: `${practice.length} answers` },
          { label: "Concepts in bloom", value: `${garden.concepts.filter((c) => c.status === "MASTERED").length}/${garden.concepts.filter((c) => c.inScope).length}`, sub: "mastered" },
        ].map((s) => (
          <div key={s.label} className="card p-4">
            <p className="text-xs font-bold text-muted">{s.label}</p>
            <p className="display text-2xl font-semibold">{s.value}</p>
            <p className="text-xs text-muted">{s.sub}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card p-4">
          <h2 className="font-extrabold">Progress to 100%</h2>
          <p className="text-xs text-muted">Rises as concepts are learned, then as their memories become long-lasting.</p>
          {snaps.length ? <LineChart series={[{ name: "Progress", color: "var(--primary)", points: snaps.map((s) => s.progress) }]} labels={[formatDate(snaps[0].date), formatDate(snaps[snaps.length - 1].date)]} /> : <p className="py-8 text-center text-sm text-muted">Your progress line starts after your first session.</p>}
        </section>
        <section className="card p-4">
          <h2 className="font-extrabold">Memory forecast · next 30 days</h2>
          <p className="text-xs text-muted">Average chance of recalling what you have learned so far.</p>
          {learned.length ? (
            <>
              <LineChart series={[{ name: "If you stop reviewing", color: "var(--danger)", points: forecast, dashed: true }, { name: "With your scheduled reviews", color: "var(--success)", points: kept }]} labels={["today", "in 30 days"]} />
              <p className="text-xs"><span className="font-bold text-success">━ with reviews</span> · <span className="font-bold text-danger">┅ if you stop</span></p>
            </>
          ) : <p className="py-8 text-center text-sm text-muted">Appears once you have planted your first concept.</p>}
        </section>
        <section className="card p-4">
          <h2 className="font-extrabold">Study activity · last 12 weeks</h2>
          <p className="text-xs text-muted">All quests · {minutesLabel(totalMin)} in total</p>
          <div className="mt-3 grid grid-flow-col grid-rows-7 gap-1" style={{ gridAutoColumns: "minmax(0,1fr)" }} role="img" aria-label={`Study heatmap: active on ${days.filter((d) => d.tasksDone > 0).length} of the last 84 days`}>
            {Array.from({ length: startPad }).map((_, i) => <span key={`p${i}`} />)}
            {cells.map((d) => {
              const m = act.get(d)?.minutes ?? 0;
              const lvl = !act.get(d)?.tasksDone ? 0 : m >= 45 ? 4 : m >= 25 ? 3 : m >= 10 ? 2 : 1;
              return <span key={d} title={`${formatDate(d)}: ${m} min`} className={`aspect-square rounded-[4px] ${d === today ? "ring-2 ring-primary" : ""}`} style={{ background: lvl ? `color-mix(in srgb, var(--success) ${25 + lvl * 18}%, var(--card-2))` : "var(--card-2)" }} />;
            })}
          </div>
        </section>
        <section className="card p-4">
          <h2 className="font-extrabold">Do you know what you know?</h2>
          <p className="text-xs text-muted">How often you were right at each confidence level. Well-calibrated learners study smarter.</p>
          <div className="mt-3 space-y-2.5">
            {conf.map((c) => (
              <div key={c.c}>
                <div className="flex justify-between text-sm"><span className="font-bold">{["🎲 Guessing", "🤔 Think so", "💪 Sure"][c.c - 1]}</span><span className="text-muted">{c.acc != null ? `${c.acc}% right · ${c.n} ${c.n === 1 ? "answer" : "answers"}` : "no answers yet"}</span></div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full" style={{ width: `${c.acc ?? 0}%`, background: ["var(--streak)", "var(--accent)", "var(--success)"][c.c - 1] }} /></div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Mistakes so far: {err("MISCONCEPTION")} mix-ups (sure but wrong) · {err("MISSING_KNOWLEDGE")} not learned yet · {err("SLIP")} slips</p>
        </section>
      </div>
      <section className="card p-4">
        <h2 className="font-extrabold">Badges · {earned.size}/{BADGES.length}</h2>
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
          {BADGES.map((b) => (
            <li key={b.key} className={`rounded-2xl border border-line p-2.5 text-center ${earned.has(b.key) ? "bg-gold-soft" : "opacity-45 grayscale"}`} title={b.desc}>
              <div className="text-3xl" aria-hidden>{b.emoji}</div>
              <p className="text-xs font-extrabold leading-tight">{b.name}</p>
              <p className="text-[10px] leading-tight text-muted">{b.desc}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Days already elapsed since the last review, recovered from the current recall probability. */
function elapsedFrom(health: number, stability: number): number {
  const DECAY = 0.1542;
  const FACTOR = Math.pow(0.9, -1 / DECAY) - 1;
  return ((Math.pow(health, -1 / DECAY) - 1) / FACTOR) * stability;
}
