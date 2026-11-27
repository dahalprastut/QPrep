"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, FileUp, BookOpen, ClipboardPaste, Sparkles } from "lucide-react";
import { addDays, formatDate } from "@/lib/dates";

const EMOJIS = ["📘", "🧮", "🧪", "🧠", "💻", "🌍", "🎵", "⚖️", "📈", "🩺", "🗣️", "🎨"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STYLES = [
  { key: "AUTO", title: "Auto", emoji: "✨", body: "Let QPrep pick the best method for each concept." },
  { key: "SOCRATIC", title: "Socratic", emoji: "🤔", body: "The tutor asks questions and makes you reason it out. Best for ideas and arguments." },
  { key: "WORKED_EXAMPLE", title: "Worked examples", emoji: "✍️", body: "See it solved step by step, then try with less and less help. Best for methods and calculations." },
];

export function Wizard({ today, aiConnected }: { today: string; aiConnected: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [focus, setFocus] = useState("");
  const [emoji, setEmoji] = useState("📘");
  const [source, setSource] = useState<"file" | "text" | "demo" | "open">("file");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [deadline, setDeadline] = useState<string>(addDays(today, 30));
  const [minutes, setMinutes] = useState(30);
  const [days, setDays] = useState([true, true, true, true, true, true, true]);
  const [time, setTime] = useState("18:00");
  const [style, setStyle] = useState("AUTO");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const canNext = [
    source === "demo" || title.trim().length > 1,
    source === "demo" || source === "open" || (source === "file" ? !!file : text.trim().split(/\s+/).length >= 150),
    days.some(Boolean),
    true,
  ][step];

  async function submit() {
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.set("title", title);
    fd.set("goal", goal);
    fd.set("focus", focus);
    fd.set("emoji", emoji);
    fd.set("source", source);
    if (source === "file" && file) fd.set("file", file);
    if (source === "text") fd.set("text", text);
    fd.set("deadline", deadline);
    fd.set("availability", JSON.stringify(days.map((d) => (d ? minutes : 0))));
    const [h, m] = time.split(":").map(Number);
    fd.set("preferredStartMin", String(h * 60 + m));
    fd.set("tutorStyle", style);
    try {
      const res = await fetch("/api/topics", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
      router.push(`/app/topics/${data.id}/building`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }

  const sources = [
    { key: "file" as const, Icon: FileUp, title: "Upload a book or notes", body: "PDF, TXT or Markdown. Every question will come strictly from this material." },
    { key: "text" as const, Icon: ClipboardPaste, title: "Paste text", body: "Lecture notes, an article, a chapter — anything with a few paragraphs." },
    { key: "demo" as const, Icon: BookOpen, title: "Try the demo book", body: "“A Friendly Introduction to Probability” — 9 concepts, ready in seconds." },
    { key: "open" as const, Icon: Sparkles, title: "No material — let AI build the course", body: aiConnected ? "The AI designs a syllabus and writes the lessons. Marked as AI-generated." : "Needs an AI model to be connected (see README). Not available in offline mode." },
  ];

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/app" className="inline-flex items-center gap-1 text-sm font-bold text-muted hover:text-ink"><ArrowLeft size={16} /> Back</Link>
      <div className="mt-3 flex items-center gap-2" aria-label={`Step ${step + 1} of 4`}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-2 flex-1 rounded-full ${i <= step ? "bg-primary" : "bg-line"}`} />
        ))}
      </div>
      <div className="card anim-up mt-5 p-5 sm:p-7" key={step}>
        {step === 0 && (
          <div className="space-y-5">
            <div>
              <h1 className="display text-2xl font-semibold">What do you want to master?</h1>
              <p className="text-muted">Be as specific as you like — it helps focus your plan.</p>
            </div>
            <div>
              <label className="label" htmlFor="title">Name your quest</label>
              <input id="title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Bayesian statistics, Organic chemistry, Contract law" maxLength={80} autoFocus />
            </div>
            <div>
              <label className="label" htmlFor="goal">Your goal <span className="font-normal text-muted">(optional)</span></label>
              <textarea id="goal" className="input min-h-24" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Pass my stats exam and actually understand hypothesis testing" maxLength={2000} />
            </div>
            <div>
              <label className="label" htmlFor="focus">Topics to master in detail <span className="font-normal text-muted">(optional, comma-separated)</span></label>
              <input id="focus" className="input" value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. Bayes' theorem, conditional probability" />
            </div>
            <div>
              <span className="label">Pick an icon</span>
              <div className="flex flex-wrap gap-2">
                {EMOJIS.map((e) => (
                  <button key={e} type="button" onClick={() => setEmoji(e)} aria-pressed={emoji === e} className={`grid h-11 w-11 place-items-center rounded-xl border-2 text-xl ${emoji === e ? "border-primary bg-primary-soft" : "border-line"}`}>{e}</button>
                ))}
              </div>
            </div>
            <button type="button" className="text-sm font-bold text-primary underline" onClick={() => { setSource("demo"); setTitle(title || "A Friendly Introduction to Probability"); setEmoji("🎲"); setStep(2); }}>
              Just exploring? Try the demo book →
            </button>
          </div>
        )}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <h1 className="display text-2xl font-semibold">What will you learn from?</h1>
              <p className="text-muted">Your quizzes, study guides and tutor will stick strictly to this material.</p>
            </div>
            <div className="grid gap-3">
              {sources.map(({ key, Icon, title: t, body }) => {
                const disabled = key === "open" && !aiConnected;
                return (
                  <button key={key} type="button" disabled={disabled} onClick={() => setSource(key)} aria-pressed={source === key} className={`flex items-start gap-3 rounded-2xl border-2 p-4 text-left transition ${source === key ? "border-primary bg-primary-soft" : "border-line hover:bg-card2"} ${disabled ? "cursor-not-allowed opacity-55" : ""}`}>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-card text-primary"><Icon size={20} /></span>
                    <span><span className="block font-extrabold">{t}</span><span className="block text-sm text-muted">{body}</span></span>
                  </button>
                );
              })}
            </div>
            {source === "file" && (
              <div>
                <input ref={fileRef} type="file" accept=".pdf,.txt,.md,.markdown" className="sr-only" id="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                <label htmlFor="file" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) setFile(f); }} className="grid cursor-pointer place-items-center rounded-2xl border-2 border-dashed border-line p-6 text-center hover:bg-card2">
                  <FileUp className="text-primary" />
                  <span className="mt-2 font-bold">{file ? file.name : "Choose a file or drop it here"}</span>
                  <span className="text-sm text-muted">{file ? `${(file.size / 1024 / 1024).toFixed(1)} MB · tap to change` : "PDF, TXT or MD · up to 50 MB"}</span>
                </label>
              </div>
            )}
            {source === "text" && (
              <div>
                <textarea className="input min-h-48" value={text} onChange={(e) => setText(e.target.value)} placeholder={"Paste your notes here.\n\nTip: lines starting with # become chapters and ## become sections."} aria-label="Paste your study text" />
                <p className="mt-1 text-xs text-muted">{text.trim() ? text.trim().split(/\s+/).length : 0} words (at least 150)</p>
              </div>
            )}
          </div>
        )}
        {step === 2 && (
          <div className="space-y-6">
            <div>
              <h1 className="display text-2xl font-semibold">Fit it into your life</h1>
              <p className="text-muted">You can change all of this later — the plan re-adjusts instantly.</p>
            </div>
            <div>
              <span className="label">When do you want to have mastered it?</span>
              <div className="flex flex-wrap gap-2">
                {[[14, "2 weeks"], [30, "1 month"], [60, "2 months"], [90, "3 months"]].map(([d, l]) => (
                  <button key={d} type="button" onClick={() => setDeadline(addDays(today, d as number))} className={`btn btn-sm ${deadline === addDays(today, d as number) ? "btn-primary" : "btn-ghost"}`}>{l}</button>
                ))}
                <button type="button" onClick={() => setDeadline("")} className={`btn btn-sm ${deadline === "" ? "btn-primary" : "btn-ghost"}`}>No deadline</button>
              </div>
              <input type="date" className="input mt-2 max-w-56" value={deadline} min={addDays(today, 1)} onChange={(e) => setDeadline(e.target.value)} aria-label="Deadline date" />
              {deadline && <p className="mt-1 text-sm text-muted">Target: {formatDate(deadline, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>}
            </div>
            <div>
              <span className="label">Minutes per study day</span>
              <div className="flex flex-wrap gap-2">
                {[10, 15, 30, 45, 60, 90].map((m) => (
                  <button key={m} type="button" onClick={() => setMinutes(m)} className={`btn btn-sm ${minutes === m ? "btn-primary" : "btn-ghost"}`}>{m} min</button>
                ))}
              </div>
            </div>
            <div>
              <span className="label">Study days <span className="font-normal text-muted">(rest days never break your streak)</span></span>
              <div className="flex gap-1.5">
                {DAYS.map((d, i) => (
                  <button key={d} type="button" aria-pressed={days[i]} onClick={() => setDays(days.map((v, k) => (k === i ? !v : v)))} className={`h-11 flex-1 rounded-xl text-sm font-bold ${days[i] ? "bg-primary text-on-primary" : "bg-card2 text-muted"}`}>{d}</button>
                ))}
              </div>
            </div>
            <div>
              <label className="label" htmlFor="time">When do you usually study? <span className="font-normal text-muted">(we will nudge you then)</span></label>
              <input id="time" type="time" className="input max-w-40" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>
        )}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h1 className="display text-2xl font-semibold">How should your AI tutor teach?</h1>
              <p className="text-muted">Whenever you want to learn a concept with the tutor instead of reading.</p>
            </div>
            <div className="grid gap-3">
              {STYLES.map((s) => (
                <button key={s.key} type="button" onClick={() => setStyle(s.key)} aria-pressed={style === s.key} className={`flex items-start gap-3 rounded-2xl border-2 p-4 text-left ${style === s.key ? "border-primary bg-primary-soft" : "border-line hover:bg-card2"}`}>
                  <span className="text-2xl" aria-hidden>{s.emoji}</span>
                  <span><span className="block font-extrabold">{s.title}</span><span className="block text-sm text-muted">{s.body}</span></span>
                </button>
              ))}
            </div>
          </div>
        )}
        {error && <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{error}</p>}
        <div className="mt-7 flex items-center justify-between gap-3">
          <button type="button" className="btn btn-ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0 || busy}><ArrowLeft size={16} /> Back</button>
          {step < 3 ? (
            <button type="button" className="btn btn-primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Next <ArrowRight size={16} /></button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? "Creating…" : "Build my knowledge map"} <Sparkles size={16} /></button>
          )}
        </div>
      </div>
    </div>
  );
}
