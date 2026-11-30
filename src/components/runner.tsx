"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X, Swords, Droplets } from "lucide-react";
import { answerRunAction, getRunAction, answerRecallAction } from "@/app/actions";
import type { RunView, RunResult, RecallFeedback } from "@/server/services/learn";
import { RecallCard } from "./recall-card";
import { BADGES } from "@/server/engine/gamification";
import { QuizCard, type AnswerPayload, type Feedback } from "./quiz-card";
import { Bar } from "./ui";
import { Markdown } from "./markdown";
import { confetti, sfx } from "@/lib/fx";
import { formatDate, relativeDay } from "@/lib/dates";

export function Runner({ topicId, topicTitle, initial, sounds, today }: { topicId: string; topicTitle: string; initial: RunView; sounds: boolean; today: string; levelTitle: string }) {
  const [view, setView] = useState(initial);
  const [progress, setProgress] = useState(initial.progress);
  const [loading, setLoading] = useState(false);
  const [seq, setSeq] = useState(0);
  const finishedRef = useRef(false);
  const [recallFb, setRecallFb] = useState<RecallFeedback | null>(null);
  const router = useRouter();

  async function onAnswer(a: AnswerPayload): Promise<Feedback | null> {
    const res = await answerRunAction(topicId, view.id, a);
    if (!res) {
      await refresh();
      return null;
    }
    setProgress(res.progress);
    finishedRef.current = res.finished;
    return res;
  }
  async function refresh() {
    setLoading(true);
    setRecallFb(null);
    setSeq((n) => n + 1);
    const v = await getRunAction(topicId, view.id);
    if (v) {
      setView(v);
      setProgress(v.progress);
      if (v.status === "DONE") router.refresh(); // header streak / XP
    }
    setLoading(false);
  }

  if (view.status === "DONE" && view.result) return <Reward topicId={topicId} result={view.result} sounds={sounds} today={today} />;
  const boss = view.kind === "BOSS";
  const hp = boss ? Math.max(0, 100 - (progress.correct / Math.max(1, Math.ceil(progress.total * 0.7))) * 100) : 0;
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3">
        <Link href={`/app/topics/${topicId}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-card2" aria-label="Leave quiz (your progress is saved)"><X size={20} /></Link>
        <div className="flex-1">
          <div className="mb-1 flex justify-between text-xs font-bold text-muted">
            <span className="inline-flex items-center gap-1">{boss ? <Swords size={13} /> : view.kind === "REVIEW" ? <Droplets size={13} /> : null}{view.title}</span>
            <span>{view.kind === "POST_LEARN" ? `${progress.done}/${progress.total} ${progress.label}` : `${progress.done}/${progress.total} ${progress.label}`}</span>
          </div>
          {view.kind === "POST_LEARN" ? (
            <div className="flex gap-1.5" aria-hidden>{Array.from({ length: progress.total }).map((_, i) => <div key={i} className={`h-2.5 flex-1 rounded-full ${i < progress.done ? "bg-success" : "bg-line"}`} />)}</div>
          ) : (
            <Bar pct={(progress.done / Math.max(1, progress.total)) * 100} color={boss ? "var(--danger)" : "var(--accent)"} />
          )}
        </div>
      </div>
      {boss && (
        <div className="card mb-4 flex items-center gap-3 p-3">
          <span className={`text-4xl ${hp <= 0 ? "opacity-40 grayscale" : "anim-sway"}`} aria-hidden>🐉</span>
          <div className="flex-1">
            <p className="text-xs font-extrabold">Boss HP <span className="font-normal text-muted">· every correct answer lands a hit · {progress.correct}/{progress.answered} so far</span></p>
            <Bar pct={hp} color="var(--danger)" height={12} />
          </div>
        </div>
      )}
      {recallFb ? (
        <div className={`card anim-pop p-5 sm:p-7 ${recallFb.passed ? "" : ""}`} role="status" aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <p className={`text-lg font-extrabold ${recallFb.passed ? "text-success" : "text-danger"}`}>{recallFb.passed ? (recallFb.rating >= 3 ? "Recalled from memory" : "Hard-won recall") : "Not yet"}</p>
            {recallFb.xp > 0 && <span className="chip bg-gold-soft text-gold">+{recallFb.xp} XP</span>}
          </div>
          <p className="mt-1 text-[0.95rem]">{recallFb.itemNote}</p>
          <p className="mt-1 text-sm text-muted">{recallFb.passed ? "Explaining it without help is the strongest kind of review." : "You have just seen the points you missed, which is the feedback that fixes them."}</p>
          <button type="button" className="btn btn-primary mt-4 w-full" onClick={refresh}>Continue</button>
        </div>
      ) : view.recall && !loading ? (
        <RecallCard
          key={`recall-${view.recall.conceptId}-${seq}`}
          topicId={topicId}
          conceptId={view.recall.conceptId}
          conceptName={view.recall.name}
          kicker="Deep review · from memory"
          continueLabel="Save this recall"
          onSubmit={async (r) => {
            const res = await answerRecallAction(topicId, view.id, { conceptId: view.recall!.conceptId, ...r });
            if (!res) return refresh();
            setProgress(res.progress);
            finishedRef.current = res.finished;
            setRecallFb(res);
          }}
        />
      ) : view.question && !loading ? (
        <QuizCard key={`${view.question.id}-${seq}`} question={view.question} sounds={sounds} onAnswer={onAnswer} onNext={refresh} chipLabel={view.kind === "POST_LEARN" ? "Lock it in" : undefined} recallFirst />
      ) : (
        <div className="card p-10 text-center text-muted">{finishedRef.current ? "Adding up your rewards…" : "Loading…"}</div>
      )}
      <p className="mt-3 text-center text-xs text-muted">
        {view.kind === "POST_LEARN" ? "Three correct answers plant this concept in your garden." : view.kind === "REVIEW" ? "One correct recall per plant. Miss one and it simply comes back for another go." : `Score 70% to win. ${topicTitle}`} · Keys: Enter to show choices, 1–4, I
      </p>
    </div>
  );
}

function CountUp({ to }: { to: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      setN(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{n}</>;
}

const RATING: Record<number, { label: string; cls: string }> = { 1: { label: "Slipped", cls: "bg-danger-soft text-danger" }, 2: { label: "Hard-won", cls: "bg-gold-soft text-gold" }, 3: { label: "Recalled", cls: "bg-success-soft text-success" }, 4: { label: "Easy", cls: "bg-success-soft text-success" } };

function Reward({ topicId, result: r, sounds, today }: { topicId: string; result: RunResult; sounds: boolean; today: string }) {
  const [bar, setBar] = useState(r.progressBefore);
  useEffect(() => {
    if (r.passed) {
      sfx("win", sounds);
      confetti(r.topicCompleted || r.kind === "BOSS" || r.levelAfter > r.levelBefore);
    }
    const t = setTimeout(() => setBar(r.progressAfter), 400);
    return () => clearTimeout(t);
  }, [r, sounds]);
  const head = r.topicCompleted ? { e: "🏆", t: "100% mastered!" } : r.kind === "BOSS" ? (r.passed ? { e: "⚔️", t: "Boss defeated!" } : { e: "🐉", t: "The boss retreats… for now" }) : r.kind === "REVIEW" ? { e: "💧", t: "Garden watered" } : r.kind === "SESSION" ? { e: "📖", t: "Progress saved" } : r.passed ? { e: "🌱", t: "Planted!" } : { e: "🌤️", t: "Not yet — and that's okay" };
  const badges = r.badges.map((k) => BADGES.find((b) => b.key === k)).filter(Boolean) as typeof BADGES;
  const shift = r.plan?.projectedBefore && r.plan?.projectedAfter && r.plan.projectedBefore !== r.plan.projectedAfter;
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="card anim-pop p-6 text-center sm:p-8">
        <div className="text-6xl" aria-hidden>{head.e}</div>
        <h1 className="display mt-2 text-3xl font-semibold">{head.t}</h1>
        <p className="text-muted">{r.title}{r.answered ? ` · ${r.correct}/${r.answered} correct` : ""}</p>
        <div className="mt-5 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-gold-soft p-3">
            <p className="display text-2xl font-semibold text-gold">+<CountUp to={r.xp} /></p>
            <p className="text-xs font-bold text-muted">XP earned</p>
          </div>
          <div className="rounded-2xl bg-streak-soft p-3">
            <p className="display text-2xl font-semibold text-streak">🔥 {r.streak}</p>
            <p className="text-xs font-bold text-muted">{r.streakExtended ? "streak extended!" : "day streak"}</p>
          </div>
          <div className="rounded-2xl bg-primary-soft p-3">
            <p className="display text-2xl font-semibold text-primary-text">{r.progressAfter}%</p>
            <p className="text-xs font-bold text-muted">{r.progressAfter > r.progressBefore ? `+${r.progressAfter - r.progressBefore}% progress` : "topic progress"}</p>
          </div>
        </div>
        <Bar pct={bar} className="mt-4" height={12} color={r.progressAfter >= 100 ? "var(--success)" : "var(--primary)"} />
        <Markdown className="mx-auto mt-4 max-w-md text-[0.97rem]">{r.message}</Markdown>
        {r.kind === "POST_LEARN" && r.passed && <p className="mx-auto mt-3 max-w-md rounded-xl bg-primary-soft px-3 py-2 text-sm"><b>🌙 Sleep on it.</b> Your first recall is tomorrow. Memory fades fastest in the first day, so that short review is the one that counts most.</p>}
        {r.levelAfter > r.levelBefore && <p className="anim-pop mt-3 rounded-xl bg-gold-soft px-3 py-2 font-extrabold text-gold">⭐ Level up! You reached level {r.levelAfter}</p>}
        {r.earnedFreeze && <p className="mt-2 rounded-xl bg-accent-soft px-3 py-2 text-sm font-bold text-accent">❄️ You earned a streak freeze — it protects your streak if you miss a day.</p>}
        {r.comeback && <p className="mt-2 rounded-xl bg-accent-soft px-3 py-2 text-sm font-bold text-accent">🪃 Welcome back! +25 bonus XP for returning.</p>}
      </div>

      {(badges.length > 0 || r.questsDone.length > 0 || r.mastered.length > 0) && (
        <div className="card space-y-3 p-5">
          {r.mastered.length > 0 && <p className="font-bold">🌸 Mastered: {r.mastered.join(", ")}</p>}
          {r.questsDone.map((q) => <p key={q} className="font-bold text-success">✅ Daily quest complete: {q}</p>)}
          {badges.map((b) => (
            <div key={b.key} className="anim-pop flex items-center gap-3 rounded-2xl bg-gold-soft p-3">
              <span className="text-4xl" aria-hidden>{b.emoji}</span>
              <div><p className="text-xs font-bold text-gold">New badge</p><p className="font-extrabold">{b.name}</p><p className="text-sm text-muted">{b.desc}</p></div>
            </div>
          ))}
        </div>
      )}

      {r.items.some((i) => i.nextDue || i.passed === false) && (
        <div className="card p-5">
          <h2 className="font-extrabold">{r.kind === "BOSS" ? "How each concept held up" : "When you'll see these again"}</h2>
          <p className="text-sm text-muted">{r.kind === "BOSS" ? "Shaky ones get an early review." : "Each successful recall pushes the next review further away — that widening gap is what builds long-term memory."}</p>
          <ul className="mt-3 space-y-2">
            {r.items.map((i) => (
              <li key={i.name} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-semibold">{i.name}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {i.rating && r.kind !== "BOSS" && <span className={`chip ${RATING[i.rating].cls}`}>{r.kind === "POST_LEARN" ? (i.passed ? "Planted" : "Refresher planned") : RATING[i.rating].label}</span>}
                  {r.kind === "BOSS" && <span className={`chip ${i.passed ? "bg-success-soft text-success" : "bg-streak-soft text-streak"}`}>{i.passed ? "Solid" : "Early review"}</span>}
                  {i.nextDue && <span className="chip">🗓 {relativeDay(i.nextDue, today)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {r.plan && (r.plan.nextUp || shift) && (
        <div className="card p-5">
          <h2 className="font-extrabold">Your plan just updated</h2>
          {shift && <p className="text-sm text-muted">Projected 100%: {formatDate(r.plan.projectedBefore!)} → <b className="text-ink">{formatDate(r.plan.projectedAfter!)}</b></p>}
          {r.plan.nextUp && (
            <>
              <p className="mt-1 text-sm font-bold">Next session — {relativeDay(r.plan.nextUp.date, today)}:</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-muted">{r.plan.nextUp.items.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </>
          )}
        </div>
      )}
      <Link href={`/app/topics/${topicId}`} className="btn btn-primary btn-lg w-full">Continue</Link>
    </div>
  );
}
