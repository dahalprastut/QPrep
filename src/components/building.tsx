"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { startDiagnosticAction, retryIngestionAction, deleteTopicAction } from "@/app/actions";

type Status = { status: string; title?: string; stage: string; progress: number; error: string | null; counts: { chapters?: number; concepts?: number; questions?: number; parts?: number } };
const STAGES = [
  { key: "PARSING", label: "Reading your material" },
  { key: "EXTRACTING", label: "Finding the key concepts and how they connect" },
  { key: "QUESTIONS", label: "Writing your question bank" },
  { key: "READY", label: "Knowledge map ready" },
];

export function Building({ topicId, title, emoji, subject }: { topicId: string; title: string; emoji: string; subject: string | null }) {
  const [s, setS] = useState<Status | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    let stop = false;
    const poll = async () => {
      try {
        const r = await fetch(`/api/topics/${topicId}/status`, { cache: "no-store" });
        if (r.ok) {
          const d = (await r.json()) as Status;
          if (!stop) setS(d);
          if (d.status !== "INGESTING") return;
        }
      } catch {}
      if (!stop) setTimeout(poll, 1200);
    };
    poll();
    return () => {
      stop = true;
    };
  }, [topicId]);
  const idx = s ? Math.max(0, STAGES.findIndex((x) => x.key === s.stage)) : 0;
  const ready = s?.status === "READY_FOR_DIAGNOSTIC";
  const failed = s?.status === "FAILED";
  const nodes = Math.min(14, Math.max(3, s?.counts.concepts ?? 3));
  return (
    <div className="mx-auto max-w-xl">
      <div className="card p-6 text-center sm:p-8">
        <div className="text-5xl" aria-hidden>{emoji}</div>
        <h1 className="display mt-2 text-2xl font-semibold">{ready ? "Your knowledge map is ready" : failed ? "We hit a snag" : "Building your knowledge map…"}</h1>
        <p className="text-muted">{s?.title ?? title}</p>
        {(s?.counts.parts ?? 1) > 1 && (
          <p className="mx-auto mt-3 max-w-sm rounded-xl bg-gold-soft px-3 py-2 text-left text-sm" role="status">
            <b>This is a big one, so it became {s!.counts.parts} quests.</b> You are building the first; the others wait under {subject ? `“${subject}”` : "the same subject"} on your home screen. Start each one when you are ready.
          </p>
        )}
        {!failed && (
          <svg viewBox="0 0 320 110" className="mx-auto mt-5 w-full max-w-sm" aria-hidden>
            {Array.from({ length: nodes }).map((_, i) => {
              const x = 24 + (i * 272) / (nodes - 1);
              const y = 55 + Math.sin(i * 1.7) * 28;
              const px = 24 + ((i - 1) * 272) / (nodes - 1);
              const py = 55 + Math.sin((i - 1) * 1.7) * 28;
              const on = ready || i / nodes < (s?.progress ?? 0) / 100;
              return (
                <g key={i}>
                  {i > 0 && <line x1={px} y1={py} x2={x} y2={y} stroke={on ? "var(--primary)" : "var(--line)"} strokeWidth="2.5" strokeLinecap="round" style={{ transition: "stroke .5s" }} />}
                  <circle cx={x} cy={y} r={on ? 8 : 6} fill={on ? "var(--primary)" : "var(--line)"} style={{ transition: "all .5s" }} />
                </g>
              );
            })}
          </svg>
        )}
        {!failed && (
          <ul className="mx-auto mt-5 max-w-sm space-y-2.5 text-left">
            {STAGES.map((st, i) => {
              const done = ready || i < idx;
              const active = !ready && i === idx;
              return (
                <li key={st.key} className={`flex items-center gap-3 ${done || active ? "" : "text-muted"}`}>
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${done ? "bg-success-soft text-success" : active ? "bg-primary-soft text-primary-text" : "bg-card2"}`}>
                    {done ? <Check size={15} /> : active ? <Loader2 size={15} className="animate-spin" /> : <span className="text-xs font-bold">{i + 1}</span>}
                  </span>
                  <span className="font-semibold">{st.label}</span>
                </li>
              );
            })}
          </ul>
        )}
        {s && !failed && (
          <p className="mt-5 text-sm font-semibold text-muted" aria-live="polite">
            {s.counts.chapters ? `${s.counts.chapters} chapters` : "…"}{s.counts.concepts ? ` · ${s.counts.concepts} concepts` : ""}{s.counts.questions ? ` · ${s.counts.questions} questions` : ""}
          </p>
        )}
        {failed && (
          <div className="mt-4">
            <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-left text-sm font-semibold text-danger">{s?.error ?? "Something went wrong while reading this material."}</p>
            {s?.error?.includes("Settings") && <Link href="/app/settings#ai" className="btn btn-soft mt-3 w-full">Add your own API key</Link>}
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <button className="btn btn-primary" disabled={pending} onClick={() => start(() => retryIngestionAction(topicId))}>Try again</button>
              <button className="btn btn-danger" disabled={pending} onClick={() => start(() => deleteTopicAction(topicId))}>Delete this quest</button>
            </div>
          </div>
        )}
        {ready && (
          <div className="anim-pop mt-6 rounded-2xl bg-primary-soft p-5 text-left">
            <h2 className="font-extrabold">Next: a quick skill check 🧭</h2>
            <p className="mt-1 text-sm text-muted">16–30 short questions that adapt to you. There is no pass or fail — it only finds your starting point so you never waste time on things you already know. “I don&apos;t know” is a perfectly good answer.</p>
            <button className="btn btn-primary btn-lg mt-4 w-full" disabled={pending} onClick={() => start(() => startDiagnosticAction(topicId))}>{pending ? "Starting…" : "Start the skill check"}</button>
          </div>
        )}
      </div>
    </div>
  );
}
