"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, BookOpen, Compass, MessageCircle, Link2, Timer, Pause, Play, Loader2 } from "lucide-react";
import { guideAction, submitReportAction } from "@/app/actions";
import { Markdown } from "./markdown";
import { TutorChat } from "./tutor-chat";
import { RecallCard } from "./recall-card";

type Props = {
  topicId: string;
  topicTitle: string;
  sessionId: string;
  concept: { id: string; name: string; summary: string };
  chunks: { id: string; text: string; section: string | null; pageStart: number | null; pageEnd: number | null }[];
  estMinutes: number;
  partLabel: string | null;
  isRelearn: boolean;
  strict: boolean;
  guide: string | null;
};
const TABS = [
  { key: "book", label: "Read", Icon: BookOpen },
  { key: "guide", label: "Study guide", Icon: Compass },
  { key: "tutor", label: "AI tutor", Icon: MessageCircle },
  { key: "more", label: "More", Icon: Link2 },
] as const;
const FACES = ["😌", "🙂", "😐", "😓", "🥵"];
const STEPS = ["Understand", "Recall", "Check", "Quiz"];

export function Study(p: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>(p.isRelearn ? "guide" : "book");
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(true);
  const [guide, setGuide] = useState<string | null>(p.guide);
  const [guideErr, setGuideErr] = useState<string | null>(null);
  const [report, setReport] = useState(false);
  const [minutes, setMinutes] = useState(0);
  const [coverage, setCoverage] = useState(100);
  const [difficulty, setDifficulty] = useState(3);
  const [phase, setPhase] = useState<"study" | "recall" | "check">("study");
  const [pending, start] = useTransition();
  const key = `qprep-timer-${p.sessionId}`;

  useEffect(() => {
    const saved = Number(localStorage.getItem(key) ?? 0);
    // Restoring the timer from the browser is exactly the "sync with an external system" case.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setSeconds(saved);
  }, [key]);
  useEffect(() => {
    if (!running || report || phase !== "study") return;
    const t = setInterval(() => setSeconds((s) => { localStorage.setItem(key, String(s + 1)); return s + 1; }), 1000);
    return () => clearInterval(t);
  }, [running, report, key, phase]);
  useEffect(() => {
    if (tab !== "guide" || guide || guideErr) return;
    guideAction(p.topicId, p.concept.id).then((r) => (r.markdown ? setGuide(r.markdown) : setGuideErr(r.error ?? "Could not load the guide.")));
  }, [tab, guide, guideErr, p.topicId, p.concept.id]);

  const q = encodeURIComponent(`${p.concept.name} ${p.topicTitle}`);
  const links = [
    { label: "YouTube", href: `https://www.youtube.com/results?search_query=${q}` },
    { label: "Khan Academy", href: `https://www.khanacademy.org/search?page_search_query=${encodeURIComponent(p.concept.name)}` },
    { label: "Wikipedia", href: `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(p.concept.name)}` },
    { label: "Google Scholar", href: `https://scholar.google.com/scholar?q=${q}` },
  ];
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex items-center justify-between gap-2">
        <Link href={`/app/topics/${p.topicId}`} className="-ml-1 inline-flex min-h-10 items-center gap-1 rounded-lg px-1 text-sm font-bold text-muted hover:text-ink"><ArrowLeft size={16} /> {p.topicTitle}</Link>
        <button className="chip !text-sm" onClick={() => setRunning(!running)} aria-label={running ? "Pause study timer" : "Resume study timer"}>
          <Timer size={14} /> {mm}:{ss} {running ? <Pause size={13} /> : <Play size={13} />}
        </button>
      </div>
      <header className="mt-3">
        <p className="text-xs font-extrabold uppercase tracking-wide text-primary-text">{p.isRelearn ? "Refresher" : "Learn"}{p.partLabel ? ` · ${p.partLabel}` : ""} · about {p.estMinutes} min</p>
        <h1 className="display text-2xl font-semibold sm:text-3xl">{p.concept.name}</h1>
        <p className="mt-1 text-muted">{p.concept.summary}</p>
      </header>
      <ol className="mt-4 flex items-center gap-1.5 text-[11px] font-bold sm:text-xs" aria-label="Steps of this session">
        {STEPS.map((label, i) => {
          const at = phase === "study" ? 0 : phase === "recall" ? 1 : 2;
          return <li key={label} aria-current={i === at ? "step" : undefined} className={`flex-1 rounded-full px-2 py-1 text-center ${i === at ? "bg-primary text-on-primary" : i < at ? "bg-success-soft text-success" : "bg-card2 text-muted"}`}>{i + 1}. {label}</li>;
        })}
      </ol>
      {phase !== "study" && (
        <div className="mt-4 pb-10">
          <RecallCard
            topicId={p.topicId}
            conceptId={p.concept.id}
            conceptName={p.concept.name}
            kicker="Step 2 · material closed"
            continueLabel="Lock it in with the quiz"
            onPeek={() => setPhase("study")}
            onChecked={() => setPhase("check")}
            onSubmit={async (r) => {
              const res = await submitReportAction(p.topicId, p.sessionId, { minutes, coveragePct: 100, difficulty, confidence: 3, notes: "", recall: { text: r.text, covered: r.covered, total: r.total } });
              localStorage.removeItem(key);
              router.push(res.url);
            }}
          />
        </div>
      )}
      {phase === "study" && (<>
      <div className="mt-4 grid grid-cols-4 gap-1.5" role="tablist">
        {TABS.map(({ key: k, label, Icon }) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold sm:flex-row sm:gap-2 sm:text-sm ${tab === k ? "bg-primary text-on-primary" : "border border-line bg-card text-muted"}`}>
            <Icon size={17} /> {label}
          </button>
        ))}
      </div>

      <div className="mt-4 pb-28">
        {tab === "book" && (
          <article className="card p-5 sm:p-7">
            <p className="mb-3 text-xs font-bold text-muted">{p.strict ? "📖 From your material" : "🤖 AI-written lesson (not from your own book)"}</p>
            {p.chunks.map((c, i) => (
              <section key={c.id} className={i ? "mt-5 border-t border-line pt-5" : ""}>
                {(c.section || c.pageStart) && <p className="mb-1 text-xs font-bold text-primary-text">{c.section}{c.pageStart ? ` · p. ${c.pageStart}${c.pageEnd && c.pageEnd !== c.pageStart ? `–${c.pageEnd}` : ""}` : ""}</p>}
                {c.text.split(/\n\n+/).map((para, k) => <p key={k} className="mb-3 text-[1.03rem] leading-relaxed">{para}</p>)}
              </section>
            ))}
            <p className="mt-4 rounded-xl bg-primary-soft p-3 text-sm"><b>Read it once, actively.</b> Keep asking <i>why is this true?</i> and <i>how does it connect to what I already know?</i> Sketch the idea on paper. Reading it again will feel productive but adds little: next you close this and explain it from memory.</p>
          </article>
        )}
        {tab === "guide" && (
          <article className="card p-5 sm:p-7">
            {guide ? <Markdown>{guide}</Markdown> : guideErr ? <p className="text-danger">{guideErr}</p> : <p className="flex items-center gap-2 text-muted"><Loader2 size={18} className="animate-spin" /> Preparing your study guide…</p>}
          </article>
        )}
        {tab === "tutor" && <TutorChat topicId={p.topicId} conceptId={p.concept.id} conceptName={p.concept.name} onWrapped={() => {}} inStudy />}
        {tab === "more" && (
          <article className="card p-5">
            <h2 className="font-extrabold">Look it up elsewhere</h2>
            <p className="text-sm text-muted">Searches open in a new tab. Your quizzes still come only from your own material.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {links.map((l) => <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">{l.label} ↗</a>)}
            </div>
          </article>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-14 z-20 border-t border-line bg-bg/90 p-3 backdrop-blur sm:bottom-0">
        <div className="mx-auto max-w-3xl">
          <button className="btn btn-primary btn-lg w-full" onClick={() => { setMinutes(Math.max(1, Math.round(seconds / 60))); setReport(true); }}>I understand it → explain it from memory</button>
        </div>
      </div>
      </>)}

      {report && (
        <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Study report">
          <button className="absolute inset-0 bg-black/40" onClick={() => !pending && setReport(false)} aria-label="Close" />
          <div className="card anim-up relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-b-none p-5 sm:rounded-b-[20px] sm:p-6">
            <h2 className="display text-xl font-semibold">How did it go?</h2>
            <p className="text-sm text-muted">Ten seconds, honest answers. Your plan adjusts to what you tell it.</p>
            <div className="mt-4 space-y-5">
              <div>
                <label className="label" htmlFor="min">Minutes studied: <span className="text-primary-text">{minutes}</span></label>
                <input id="min" type="range" min={1} max={Math.max(90, minutes)} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="w-full accent-[var(--primary)]" />
              </div>
              <div>
                <span className="label">How much did you get through?</span>
                <div className="grid grid-cols-4 gap-2">
                  {[25, 50, 75, 100].map((c) => <button key={c} aria-pressed={coverage === c} onClick={() => setCoverage(c)} className="choice btn btn-sm">{c === 100 ? "All of it" : `${c}%`}</button>)}
                </div>
              </div>
              <div>
                <span className="label">How hard was it?</span>
                <div className="grid grid-cols-5 gap-2">
                  {FACES.map((f, i) => <button key={i} aria-pressed={difficulty === i + 1} aria-label={`Difficulty ${i + 1} of 5`} onClick={() => setDifficulty(i + 1)} className="choice h-12 rounded-xl text-2xl">{f}</button>)}
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-muted"><span>easy</span><span>very hard</span></div>
              </div>
            </div>
            <button
              className="btn btn-primary btn-lg mt-5 w-full"
              disabled={pending}
              onClick={() => {
                if (coverage === 100 || p.isRelearn) {
                  setReport(false);
                  setPhase("recall");
                  window.scrollTo({ top: 0 });
                  return;
                }
                start(async () => { const r = await submitReportAction(p.topicId, p.sessionId, { minutes, coveragePct: coverage, difficulty, confidence: 3, notes: "" }); localStorage.removeItem(key); router.push(r.url); });
              }}
            >
              {pending ? "Saving…" : coverage === 100 || p.isRelearn ? "Close the material and recall" : "Save my progress"}
            </button>
            {coverage < 100 && !p.isRelearn ? <p className="mt-2 text-center text-xs text-muted">No recall yet — the rest goes back into your plan, and recall and quiz come when you finish.</p> : <p className="mt-2 text-center text-xs text-muted">Next: explain it from memory, check it, then three questions.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
