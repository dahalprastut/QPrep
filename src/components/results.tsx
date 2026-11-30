"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { acceptPlanAction, estimateAction } from "@/app/actions";
import type { DiagnosticReport } from "@/server/services/diagnostic";
import type { Estimate } from "@/server/engine/planner";
import { Markdown } from "./markdown";
import { FeasibilityChip } from "./ui";
import { addDays, diffDays, formatDate } from "@/lib/dates";
import { confetti } from "@/lib/fx";

const LEVELS = ["Novice", "Beginner", "Intermediate", "Advanced"];

export function Results({ topicId, title, emoji, report, today, deadline: d0, dailyMinutes: m0, studyDaysPerWeek, scope: s0, awaiting }: { topicId: string; title: string; emoji: string; report: DiagnosticReport; today: string; deadline: string | null; dailyMinutes: number; studyDaysPerWeek: number; scope: string; awaiting: boolean }) {
  const [deadline, setDeadline] = useState<string>(d0 ?? "");
  const [minutes, setMinutes] = useState(m0);
  const [scope, setScope] = useState(s0);
  const [est, setEst] = useState<Estimate>(report.estimate);
  const [loading, setLoading] = useState(false);
  const [pending, start] = useTransition();
  const first = useRef(true);
  useEffect(() => { confetti(); }, []);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setLoading(true);
    const t = setTimeout(async () => {
      setEst(await estimateAction(topicId, { dailyMinutes: minutes, deadline: deadline || null, scope }));
      setLoading(false);
    }, 250);
    return () => clearTimeout(t);
  }, [deadline, minutes, scope, topicId]);

  const lvl = LEVELS.indexOf(report.level);
  const lo = Math.max(0.5, Math.round(est.totalHours * 0.85 * 2) / 2);
  const hi = Math.max(lo + 0.5, Math.round(est.totalHours * 1.15 * 2) / 2);
  const weeks = est.daysNeeded ? Math.max(1, Math.round(est.daysNeeded / 7)) : null;
  const bad = est.feasibility === "INFEASIBLE" || est.feasibility === "AT_RISK";
  const hasNonCore = report.concepts.length > 0;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="card p-6 text-center sm:p-8">
        <div className="text-5xl" aria-hidden>{emoji}</div>
        <p className="mt-2 text-sm font-bold text-muted">{title} · skill check complete (+50 XP)</p>
        <h1 className="display mt-1 text-3xl font-semibold">{report.headline}</h1>
        <div className="mx-auto mt-5 max-w-md">
          <div className="grid grid-cols-4 gap-1.5">
            {LEVELS.map((l, i) => (
              <div key={l}>
                <div className={`h-2.5 rounded-full ${i <= lvl ? "bg-primary" : "bg-line"}`} />
                <p className={`mt-1 text-xs font-bold ${i === lvl ? "text-primary-text" : "text-muted"}`}>{l}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted">Your starting point: <b className="text-ink">{report.level}</b> · {report.correct} of {report.asked} correct</p>
        </div>
        <Markdown className="mx-auto mt-4 max-w-xl text-left">{report.summary}</Markdown>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card p-5">
          <h2 className="font-extrabold">✅ Strengths</h2>
          <p className="text-xs text-muted">You already know these — quick reviews will confirm it.</p>
          <ul className="mt-2 space-y-1 text-sm">{report.strengths.length ? report.strengths.slice(0, 8).map((s) => <li key={s}>• {s}</li>) : <li className="text-muted">Everything is new — a clean slate to build on.</li>}</ul>
        </div>
        <div className="card p-5">
          <h2 className="font-extrabold">🧩 Gaps to fill first</h2>
          <p className="text-xs text-muted">Not learned yet. Later ideas build on these.</p>
          <ul className="mt-2 space-y-1 text-sm">{report.gaps.length ? report.gaps.slice(0, 8).map((s) => <li key={s}>• {s}</li>) : <li className="text-muted">No big gaps found.</li>}</ul>
        </div>
        <div className="card p-5">
          <h2 className="font-extrabold">⚠️ Mix-ups to fix</h2>
          <p className="text-xs text-muted">You were confident but mistaken — often the quickest to fix.</p>
          <ul className="mt-2 space-y-2 text-sm">
            {report.misconceptions.length ? report.misconceptions.slice(0, 5).map((m) => (
              <li key={m.concept}>• <b>{m.concept}</b>{m.tags.length ? <span className="block pl-3 text-muted">{m.tags[0]}</span> : null}</li>
            )) : <li className="text-muted">None spotted. When you were unsure, you said so — that honesty makes the plan better.</li>}
          </ul>
        </div>
      </div>

      {report.studyFirst.length > 0 && (
        <div className="card p-5">
          <h2 className="font-extrabold">🚀 What you&apos;ll study first</h2>
          <ol className="mt-2 flex flex-wrap gap-2">{report.studyFirst.map((s, i) => <li key={s} className="chip bg-primary-soft text-primary-text !text-sm">{i + 1}. {s}</li>)}</ol>
        </div>
      )}

      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="display text-xl font-semibold">How long will mastery take?</h2>
          <FeasibilityChip value={est.feasibility} />
        </div>
        <div className={`mt-4 grid gap-3 sm:grid-cols-3 ${loading ? "opacity-60" : ""}`} aria-live="polite">
          <div className="rounded-2xl bg-card2 p-4">
            <p className="text-xs font-bold text-muted">Total effort</p>
            <p className="display text-2xl font-semibold">≈ {lo}–{hi} h</p>
            <p className="text-xs text-muted">{est.learnHours} h learning + {est.reviewHours} h spaced reviews</p>
          </div>
          <div className="rounded-2xl bg-card2 p-4">
            <p className="text-xs font-bold text-muted">You&apos;d reach 100% around</p>
            <p className="display text-2xl font-semibold">{est.projectedCompletion ? formatDate(est.projectedCompletion) : "—"}</p>
            <p className="text-xs text-muted">{weeks ? `about ${weeks} ${weeks === 1 ? "week" : "weeks"} at ${minutes} min/day` : "more than two years at this pace"}</p>
          </div>
          <div className="rounded-2xl bg-card2 p-4">
            <p className="text-xs font-bold text-muted">{deadline ? "Your deadline" : "No deadline set"}</p>
            <p className="display text-2xl font-semibold">{deadline ? formatDate(deadline) : "Open-ended"}</p>
            <p className="text-xs text-muted">{deadline && est.recommendedDailyMinutes ? `needs at least ~${est.recommendedDailyMinutes} min on study days` : deadline ? "not reachable even at 4 h/day" : "steady pace, no pressure"}</p>
          </div>
        </div>
        {bad && deadline && (
          <p className="mt-3 rounded-xl bg-streak-soft px-4 py-3 text-sm font-semibold text-streak">
            This deadline is {est.feasibility === "INFEASIBLE" ? "out of reach" : "a stretch"} at {minutes} min/day. Try one of these: {est.recommendedDailyMinutes ? `study ~${est.recommendedDailyMinutes} min/day, ` : ""}move the deadline{est.projectedCompletion ? ` to ${formatDate(est.projectedCompletion)}` : ""}, or focus on core concepts only.
          </p>
        )}
        {awaiting && (
          <div className="mt-5 grid gap-5 border-t border-line pt-5 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="min">Minutes per study day: <span className="text-primary-text">{minutes}</span> <span className="font-normal text-muted">({studyDaysPerWeek} days/week)</span></label>
              <input id="min" type="range" min={5} max={120} step={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="w-full accent-[var(--primary)]" />
              {est.recommendedDailyMinutes && deadline && est.recommendedDailyMinutes !== minutes && (
                <button className="mt-1 text-sm font-bold text-primary-text underline" onClick={() => setMinutes(est.recommendedDailyMinutes!)}>Use the suggested {est.recommendedDailyMinutes} min</button>
              )}
            </div>
            <div>
              <label className="label" htmlFor="dl">Deadline</label>
              <div className="flex gap-2">
                <input id="dl" type="date" className="input" min={addDays(today, 1)} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
                {deadline && <button className="btn btn-ghost" onClick={() => setDeadline("")}>Clear</button>}
              </div>
              {est.projectedCompletion && deadline && diffDays(deadline, est.projectedCompletion) > 0 && (
                <button className="mt-1 text-sm font-bold text-primary-text underline" onClick={() => setDeadline(addDays(est.projectedCompletion!, 3))}>Move it to {formatDate(addDays(est.projectedCompletion, 3))}</button>
              )}
            </div>
            {hasNonCore && (
              <label className="flex cursor-pointer items-center gap-3 sm:col-span-2">
                <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={scope === "CORE"} onChange={(e) => setScope(e.target.checked ? "CORE" : "FULL")} />
                <span><span className="font-bold">Focus on core concepts only</span><span className="block text-sm text-muted">Skips enrichment material to save time. You can switch back later.</span></span>
              </label>
            )}
          </div>
        )}
        {awaiting ? (
          <button className="btn btn-primary btn-lg mt-6 w-full" disabled={pending || loading} onClick={() => start(() => acceptPlanAction(topicId, { deadline: deadline || null, dailyMinutes: minutes, scope }))}>
            {pending ? "Building your plan…" : "Let's go — build my plan 🚀"}
          </button>
        ) : (
          <Link href={`/app/topics/${topicId}`} className="btn btn-primary btn-lg mt-6 w-full">Back to my quest</Link>
        )}
        <p className="mt-2 text-center text-xs text-muted">The plan re-adjusts every time you report a session, miss a day or change your schedule.</p>
      </div>
    </div>
  );
}
