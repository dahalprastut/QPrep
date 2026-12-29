"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, FileUp, FolderOpen, BookOpen, ClipboardPaste, Sparkles, Plus, X, Check } from "lucide-react";
import { addDays, formatDate } from "@/lib/dates";
import { splitTopics } from "@/lib/topics";
import { formatMb, maxUploadBytes, tooLargeMessage } from "@/lib/uploads";
import { wikiFromDrop, wikiFromInput, type PickedWiki } from "@/lib/wiki-browser";

const EMOJIS = ["📘", "🧮", "🧪", "🧠", "💻", "🌍", "🎵", "⚖️", "📈", "🩺", "🗣️", "🎨"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const RETAIN = [
  { key: "EXAM", title: "Until the test", emoji: "🎯", body: "Peak on the day. Reviews are packed in before your deadline, with a final recall two days before." },
  { key: "MONTHS", title: "For the next few months", emoji: "🗓️", body: "Mastered by your deadline, then a light review every few weeks for three more months." },
  { key: "YEARS", title: "For good", emoji: "🌳", body: "Mastered by your deadline, then a short review every month or two for as long as you keep the quest." },
];
// The one method every quest uses. Numbers are effect sizes from the research summary in docs/research.
const METHOD = [
  { emoji: "📖", title: "Understand it once", body: "Read actively and ask why it is true. No rereading: it only feels like learning." },
  { emoji: "🧠", title: "Explain it from memory", body: "Material closed, in your own words. Recalling beats rereading on every delayed test." },
  { emoji: "✅", title: "Check and fix", body: "See what you missed. Feedback after recall nearly doubles its effect." },
  { emoji: "🌙", title: "Recall it again tomorrow", body: "After a night's sleep, when forgetting is steepest. Then at widening gaps." },
  { emoji: "🌱", title: "Keep it alive", body: "Short mixed reviews, timed to how long you need it. Nothing is dropped once learned." },
];

type Props = {
  today: string;
  /** mock = no AI on this server and no key; exhausted = free credit used up. */
  ai: "mock" | "free" | "own" | "exhausted";
  subjects: { id: string; name: string; emoji: string }[];
  initial?: { subjectId?: string; title?: string; plannedId?: string };
  /** Largest file the server and storage accept, in MB (1 MB = 1,000,000 bytes). */
  maxUploadMb: number;
};

export function Wizard({ today, ai, subjects, initial, maxUploadMb }: Props) {
  const router = useRouter();
  const aiConnected = ai === "free" || ai === "own";
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [subjectId, setSubjectId] = useState<string>(initial?.subjectId && subjects.some((x) => x.id === initial.subjectId) ? initial.subjectId : "");
  const [subjectName, setSubjectName] = useState("");
  const [newSubject, setNewSubject] = useState(subjects.length === 0);
  const [later, setLater] = useState<string[]>([]);
  const [oneTopic, setOneTopic] = useState(false);
  const several = oneTopic ? [] : splitTopics(title);
  const [goal, setGoal] = useState("");
  const [focus, setFocus] = useState("");
  const [emoji, setEmoji] = useState("📘");
  const [source, setSource] = useState<"file" | "wiki" | "text" | "demo" | "open">("file");
  const [file, setFile] = useState<File | null>(null);
  const [wiki, setWiki] = useState<PickedWiki | null>(null);
  const [reading, setReading] = useState(false);
  const [text, setText] = useState("");
  const [deadline, setDeadline] = useState<string>(addDays(today, 30));
  const [minutes, setMinutes] = useState(30);
  const [days, setDays] = useState([true, true, true, true, true, true, true]);
  const [time, setTime] = useState("18:00");
  const [retain, setRetain] = useState("MONTHS");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileTooLarge = !!file && file.size > maxUploadBytes(maxUploadMb);
  const wikiTooLarge = !!wiki && wiki.bundle.size > maxUploadBytes(maxUploadMb);

  /** Takes a chosen or dropped file and says straight away if it is too large, before the learner fills in the rest. */
  function chooseFile(f: File | null) {
    setFile(f);
    setError(f && f.size > maxUploadBytes(maxUploadMb) ? tooLargeMessage(f.size, maxUploadMb) : null);
  }

  /** Reads the pages of a picked or dropped wiki folder (subfolders included) into one bundle for the upload. */
  async function chooseWiki(read: () => Promise<PickedWiki>) {
    setReading(true);
    setError(null);
    try {
      const w = await read();
      setWiki(w);
      if (w.bundle.size > maxUploadBytes(maxUploadMb)) setError(`The pages of this wiki add up to ${formatMb(w.bundle.size)}, and the limit is ${maxUploadMb} MB. Import one of its subfolders instead.`);
    } catch (e) {
      setWiki(null);
      setError(e instanceof Error ? e.message : "This folder could not be read.");
    } finally {
      setReading(false);
    }
  }

  const canNext = [
    source === "demo" || (title.trim().length > 1 && (newSubject ? subjectName.trim().length > 1 : !!subjectId)),
    source === "demo" || source === "open" || (source === "file" ? !!file && !fileTooLarge : source === "wiki" ? !!wiki && !wikiTooLarge && !reading : text.trim().split(/\s+/).length >= 150),
    days.some(Boolean),
    true,
  ][step];

  /** Sends the file straight to storage (Vercel functions only accept 4.5 MB), and returns its key. */
  async function uploadFile(f: File): Promise<string> {
    setStatus("Preparing the upload…");
    const t = await fetch("/api/uploads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: f.name, size: f.size }) });
    const target = await t.json();
    if (!t.ok) throw new Error(target.error ?? "The upload could not be prepared.");
    setStatus(`Uploading ${f.name} (${formatMb(f.size)})…`);
    let up: Response;
    try {
      up = await fetch(target.url, { method: target.method, headers: target.headers, body: f });
    } catch {
      throw new Error("The upload was interrupted. Check your connection and try again.");
    }
    if (!up.ok) {
      // Supabase Storage answers 400 with statusCode "413" for a file over the bucket's limit.
      const body = (await up.json().catch(() => ({}))) as { statusCode?: string };
      if (up.status === 413 || body.statusCode === "413") throw new Error(tooLargeMessage(f.size, maxUploadMb));
      throw new Error(`The file storage refused the upload (error ${body.statusCode ?? up.status}). Please try again in a minute.`);
    }
    return target.key as string;
  }

  async function submit() {
    setBusy(true);
    setError(null);
    setStatus(null);
    const fd = new FormData();
    fd.set("title", title);
    if (newSubject) fd.set("subjectName", subjectName);
    else fd.set("subjectId", subjectId);
    if (initial?.plannedId) fd.set("plannedId", initial.plannedId);
    if (later.length) fd.set("alsoPlan", later.join("\n"));
    fd.set("goal", goal);
    fd.set("focus", focus);
    fd.set("emoji", emoji);
    fd.set("source", source);
    if (source === "text") fd.set("text", text);
    fd.set("deadline", deadline);
    fd.set("availability", JSON.stringify(days.map((d) => (d ? minutes : 0))));
    const [h, m] = time.split(":").map(Number);
    fd.set("preferredStartMin", String(h * 60 + m));
    fd.set("tutorStyle", "AUTO");
    fd.set("retainGoal", retain);
    try {
      if (source === "file" && file) {
        fd.set("uploadKey", await uploadFile(file));
        fd.set("fileName", file.name);
      }
      if (source === "wiki" && wiki) {
        fd.set("uploadKey", await uploadFile(wiki.bundle));
        fd.set("fileName", wiki.bundle.name);
      }
      setStatus("Creating your quest…");
      const res = await fetch("/api/topics", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
      router.push(`/app/topics/${data.id}/building`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setStatus(null);
      setBusy(false);
    }
  }

  const sources = [
    { key: "file" as const, Icon: FileUp, title: "Upload a book or notes", body: `PDF, TXT or Markdown, up to ${maxUploadMb} MB. Every question will come strictly from this material. A whole book is fine: it is split into chapter-sized quests for you.` },
    { key: "wiki" as const, Icon: FolderOpen, title: "Import a wiki folder", body: "A knowledge base an AI agent built from your notes: Markdown pages in subfolders, linked with [[wikilinks]]. Import the whole folder. Questions come only from its pages; a big wiki becomes several quests, and long concepts are split into several chapters." },
    { key: "text" as const, Icon: ClipboardPaste, title: "Paste text", body: "Lecture notes, an article, a chapter — anything with a few paragraphs." },
    { key: "demo" as const, Icon: BookOpen, title: "Try the demo book", body: "“A Friendly Introduction to Probability” — 9 concepts, ready in seconds." },
    { key: "open" as const, Icon: Sparkles, title: "No material — let AI build the course", body: aiConnected ? "The AI designs a syllabus and writes the lessons. Marked as AI-generated." : ai === "exhausted" ? "Needs AI credit. Add your own API key in Settings → AI model." : "Needs an AI model. Add your own API key in Settings → AI model." },
  ];

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/app" className="-ml-1 inline-flex min-h-10 items-center gap-1 rounded-lg px-1 text-sm font-bold text-muted hover:text-ink"><ArrowLeft size={16} /> Back</Link>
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
              <p className="text-muted">Keep each quest to one chapter or theme. Related quests live together in a subject.</p>
            </div>
            {ai === "exhausted" && (
              <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">
                Your free AI credits have run out. <Link href="/app/settings#ai" className="underline">Add your own API key</Link> to create new quests. The demo book still works.
              </p>
            )}
            <div>
              <span className="label" id="subject-label">Subject <span className="font-normal text-muted">(the big area, e.g. DevOps)</span></span>
              {subjects.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2" role="group" aria-labelledby="subject-label">
                  {subjects.map((x) => (
                    <button key={x.id} type="button" aria-pressed={!newSubject && subjectId === x.id} onClick={() => { setSubjectId(x.id); setNewSubject(false); }} className="choice btn btn-sm"><span aria-hidden>{x.emoji}</span> {x.name}</button>
                  ))}
                  <button type="button" aria-pressed={newSubject} onClick={() => setNewSubject(true)} className="choice btn btn-sm"><Plus size={14} /> New subject</button>
                </div>
              )}
              {newSubject && <input className="input" value={subjectName} onChange={(e) => setSubjectName(e.target.value)} placeholder="e.g. DevOps, Statistics, Contract law" maxLength={60} aria-label="New subject name" />}
            </div>
            <div>
              <label className="label" htmlFor="title">Name this quest <span className="font-normal text-muted">(one chapter or theme)</span></label>
              <input id="title" className="input" value={title} onChange={(e) => { setTitle(e.target.value); setOneTopic(false); }} placeholder="e.g. Docker basics, Bayes' theorem, Offer and acceptance" maxLength={80} />
              {several.length > 0 && (
                <div className="mt-2 rounded-xl bg-gold-soft p-3 text-sm" role="status">
                  <p className="font-bold">This looks like {several.length} topics: {several.join(" · ")}</p>
                  <p className="text-muted">Short, focused quests are easier to finish and to remember. Start with “{several[0]}” and keep the rest for later in the same subject.</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => { setTitle(several[0]); setLater([...new Set([...later, ...several.slice(1)])].slice(0, 6)); }}>Make separate quests</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOneTopic(true)}>It&apos;s one topic</button>
                  </div>
                </div>
              )}
              {later.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
                  <span className="font-bold text-muted">Saved for later:</span>
                  {later.map((t) => (
                    <span key={t} className="chip">{t}<button type="button" aria-label={`Remove ${t}`} onClick={() => setLater(later.filter((x) => x !== t))}><X size={12} /></button></span>
                  ))}
                </div>
              )}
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
                  <button key={e} type="button" onClick={() => setEmoji(e)} aria-pressed={emoji === e} className="choice grid h-11 w-11 place-items-center rounded-xl text-xl">{e}</button>
                ))}
              </div>
            </div>
            <button type="button" className="inline-flex min-h-10 items-center text-sm font-bold text-primary-text underline" onClick={() => { setSource("demo"); setTitle(title || "A Friendly Introduction to Probability"); setEmoji("🎲"); setStep(2); }}>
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
                  <button key={key} type="button" disabled={disabled} onClick={() => setSource(key)} aria-pressed={source === key} className={`choice flex items-start gap-3 rounded-2xl p-4 text-left ${disabled ? "opacity-55" : ""}`}>
                    <span className="choice-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl"><Icon size={20} /></span>
                    <span><span className="block font-extrabold">{t}</span><span className="choice-sub block text-sm">{body}</span></span>
                  </button>
                );
              })}
            </div>
            {source === "file" && (
              <div>
                <input ref={fileRef} type="file" accept=".pdf,.txt,.md,.markdown" className="sr-only" id="file" onChange={(e) => chooseFile(e.target.files?.[0] ?? null)} />
                <label htmlFor="file" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) chooseFile(f); }} className="grid cursor-pointer place-items-center rounded-2xl border-2 border-dashed border-line p-6 text-center hover:bg-card2">
                  <FileUp className="text-primary-text" />
                  <span className="mt-2 font-bold">{file ? file.name : "Choose a file or drop it here"}</span>
                  <span className="text-sm text-muted">{file ? `${formatMb(file.size)} · tap to change` : `PDF, TXT or MD · up to ${maxUploadMb} MB`}</span>
                </label>
              </div>
            )}
            {source === "wiki" && (
              <div>
                <input type="file" className="sr-only" id="wiki" multiple {...{ webkitdirectory: "", directory: "" }} onChange={(e) => { const l = e.target.files; if (l?.length) chooseWiki(() => wikiFromInput(l)); e.target.value = ""; }} />
                <label htmlFor="wiki" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const items = e.dataTransfer.items; if (items?.length) chooseWiki(() => wikiFromDrop(items)); }} className="grid cursor-pointer place-items-center rounded-2xl border-2 border-dashed border-line p-6 text-center hover:bg-card2">
                  <FolderOpen className="text-primary-text" />
                  <span className="mt-2 font-bold">{reading ? "Reading the folder…" : wiki ? wiki.name : "Choose the wiki folder or drop it here"}</span>
                  <span className="text-sm text-muted">{wiki ? `${wiki.pages} ${wiki.pages === 1 ? "page" : "pages"}${wiki.bundle.size >= 100_000 ? ` · ${formatMb(wiki.bundle.size)}` : ""} · tap to change` : "Subfolders are included. Raw notes, templates and hidden folders are left out."}</span>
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
                  <button key={d} type="button" aria-pressed={deadline === addDays(today, d as number)} onClick={() => setDeadline(addDays(today, d as number))} className="choice btn btn-sm">{l}</button>
                ))}
                <button type="button" aria-pressed={deadline === ""} onClick={() => setDeadline("")} className="choice btn btn-sm">No deadline</button>
              </div>
              <input type="date" className="input mt-2 max-w-56" value={deadline} min={addDays(today, 1)} onChange={(e) => setDeadline(e.target.value)} aria-label="Deadline date" />
              {deadline && <p className="mt-1 text-sm text-muted">Target: {formatDate(deadline, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>}
            </div>
            <div>
              <span className="label">Minutes per study day</span>
              <div className="flex flex-wrap gap-2">
                {[10, 15, 30, 45, 60, 90].map((m) => (
                  <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className="choice btn btn-sm">{m} min</button>
                ))}
              </div>
            </div>
            <div>
              <span className="label">Study days <span className="font-normal text-muted">(filled = study day; tap to switch a day off. Rest days never break your streak)</span></span>
              <div className="flex gap-1.5">
                {DAYS.map((d, i) => (
                  <button key={d} type="button" aria-pressed={days[i]} onClick={() => setDays(days.map((v, k) => (k === i ? !v : v)))} className="choice flex h-12 flex-1 flex-col items-center justify-center rounded-xl text-xs font-bold sm:text-sm">{d}{days[i] ? <Check size={12} aria-hidden /> : <span className="h-3" />}</button>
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
              <h1 className="display text-2xl font-semibold">How long should it last?</h1>
              <p className="text-muted">This sets how your reviews are spaced. The right gap depends on how long you need to remember.</p>
            </div>
            <div className="grid gap-3">
              {RETAIN.map((r) => (
                <button key={r.key} type="button" onClick={() => setRetain(r.key)} aria-pressed={retain === r.key} className="choice flex items-start gap-3 rounded-2xl p-4 text-left">
                  <span className="text-2xl" aria-hidden>{r.emoji}</span>
                  <span><span className="block font-extrabold">{r.title}</span><span className="choice-sub block text-sm">{r.body}</span></span>
                </button>
              ))}
            </div>
            <div className="rounded-2xl bg-card2 p-4">
              <h2 className="font-extrabold">How you will learn it</h2>
              <p className="text-sm text-muted">One method, the same for every quest, built on what the research on memory agrees on.</p>
              <ol className="mt-3 space-y-2.5">
                {METHOD.map((m, i) => (
                  <li key={m.title} className="flex items-start gap-3 text-sm">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-card text-lg" aria-hidden>{m.emoji}</span>
                    <span><b>{i + 1}. {m.title}.</b> <span className="text-muted">{m.body}</span></span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
        {error && <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{error}{error.includes("Settings") && <> <Link href="/app/settings#ai" className="underline">Open settings</Link></>}</p>}
        <div className="mt-7 flex items-center justify-between gap-3">
          <button type="button" className="btn btn-ghost !px-3 sm:!px-4" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0 || busy}><ArrowLeft size={16} /> <span className={step === 3 ? "sr-only sm:not-sr-only" : ""}>Back</span></button>
          {step < 3 ? (
            <button type="button" className="btn btn-primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Next <ArrowRight size={16} /></button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? status ?? "Creating…" : "Build my knowledge map"} <Sparkles size={16} /></button>
          )}
        </div>
      </div>
    </div>
  );
}
