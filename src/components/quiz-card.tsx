"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, X, HelpCircle, BookOpen, Eye } from "lucide-react";
import { Markdown } from "./markdown";
import { sfx } from "@/lib/fx";

export type QView = { id: string; stem: string; options: { id: string; text: string }[]; conceptName: string; difficulty: number };
export type Feedback = { correct: boolean; correctOptionId: string; explanation: string; pages: string | null; misconception: string | null; itemNote: string | null; xp: number };
export type AnswerPayload = { questionId: string; optionId: string | null; idk: boolean; confidence: number | null; latencyMs: number };

const CONF = [
  { v: 1, label: "Guessing", emoji: "🎲" },
  { v: 2, label: "Think so", emoji: "🤔" },
  { v: 3, label: "Sure", emoji: "💪" },
];

/**
 * One question at a time. Pick an option, then say how sure you are (that tap submits).
 * In "silent" mode (the skill check) no correctness is shown — nothing is taught during the diagnostic.
 *
 * With `recallFirst` the choices stay hidden until the learner has tried to answer from memory: recalling an
 * answer strengthens memory more than recognising it in a list.
 */
export function QuizCard({ question, silent = false, sounds = true, onAnswer, onNext, chipLabel, recallFirst = false }: { question: QView; silent?: boolean; sounds?: boolean; onAnswer: (a: AnswerPayload) => Promise<Feedback | null>; onNext: () => void; chipLabel?: string; recallFirst?: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(!recallFirst);
  const [busy, setBusy] = useState(false);
  const [fb, setFb] = useState<Feedback | null>(null);
  const shownAt = useRef(0);
  const nextRef = useRef<HTMLButtonElement>(null);

  // Callers render <QuizCard key={question.id} />, so every question starts with fresh state.
  useEffect(() => {
    shownAt.current = Date.now();
  }, []);

  const submit = useCallback(
    async (confidence: number | null, idk = false) => {
      if (busy || fb) return;
      if (!idk && !selected) return;
      setBusy(true);
      const res = await onAnswer({ questionId: question.id, optionId: idk ? null : selected, idk, confidence, latencyMs: Date.now() - shownAt.current });
      if (silent || !res) {
        if (!silent) setBusy(false);
        return;
      }
      setFb(res);
      setBusy(false);
      sfx(res.correct ? "correct" : "wrong", sounds);
      setTimeout(() => nextRef.current?.focus(), 50);
    },
    [busy, fb, selected, onAnswer, question.id, silent, sounds],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "TEXTAREA" || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (fb) {
        if (e.key === "Enter") onNext();
        return;
      }
      if (!revealed) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setRevealed(true);
        } else if (e.key.toLowerCase() === "i") submit(null, true);
        return;
      }
      const n = Number(e.key);
      if (n >= 1 && n <= question.options.length) setSelected(question.options[n - 1].id);
      else if (e.key === "Enter" && selected) submit(2);
      else if (e.key.toLowerCase() === "i") submit(null, true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fb, onNext, question.options, selected, submit, revealed]);

  return (
    <div className="card anim-up p-5 sm:p-7" key={question.id} data-qid={question.id}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="chip max-w-full !whitespace-normal bg-primary-soft text-primary-text">{chipLabel ?? question.conceptName}</span>
        <span className="chip" title="Difficulty">{"●".repeat(question.difficulty)}{"○".repeat(3 - question.difficulty)}</span>
      </div>
      <Markdown className="text-lg font-semibold leading-snug">{question.stem}</Markdown>
      {!revealed && !fb && (
        <div className="anim-up mt-5 rounded-2xl bg-primary-soft p-4">
          <p className="font-extrabold">Answer from memory first</p>
          <p className="text-sm text-muted">Say it, or type it. Then look at the choices. Pulling the answer out yourself is what makes it last.</p>
          <label className="sr-only" htmlFor={`recall-${question.id}`}>Your answer from memory (optional)</label>
          <input id={`recall-${question.id}`} className="input mt-3" placeholder="My answer… (optional)" autoComplete="off" onKeyDown={(e) => { if (e.key === "Enter") setRevealed(true); }} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={() => { shownAt.current = shownAt.current || Date.now(); setRevealed(true); }}><Eye size={16} /> Show the choices</button>
            <button type="button" disabled={busy} onClick={() => submit(null, true)} className="btn btn-ghost"><HelpCircle size={15} /> I don&apos;t know yet</button>
          </div>
        </div>
      )}
      {(revealed || fb) && (
      <div className="mt-5 grid gap-2.5" role="radiogroup" aria-label="Answer options">
        {question.options.map((o, i) => {
          const isCorrect = fb && o.id === fb.correctOptionId;
          const isWrongPick = fb && !fb.correct && o.id === selected;
          const cls = isCorrect ? "border-success bg-success-soft" : isWrongPick ? "border-danger bg-danger-soft" : "choice";
          return (
            <button key={o.id} type="button" role="radio" aria-checked={selected === o.id} disabled={!!fb || busy} onClick={() => { setSelected(o.id); sfx("tap", sounds); }} className={`flex min-h-14 items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left transition ${cls} ${fb && !isCorrect && !isWrongPick ? "opacity-60" : ""}`}>
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-sm font-extrabold ${isCorrect ? "bg-success text-white" : isWrongPick ? "bg-danger text-white" : "choice-icon"}`}>
                {isCorrect ? <Check size={16} /> : isWrongPick ? <X size={16} /> : i + 1}
              </span>
              <Markdown className="flex-1 [&_p]:m-0">{o.text}</Markdown>
            </button>
          );
        })}
      </div>
      )}

      {!fb && revealed && (
        <div className="mt-5 min-h-24">
          {selected ? (
            <div className="anim-up">
              <p className="mb-2 text-center text-sm font-bold text-muted">How sure are you? <span className="font-normal">(tap to submit)</span></p>
              <div className="grid grid-cols-3 gap-2">
                {CONF.map((c) => (
                  <button key={c.v} type="button" disabled={busy} onClick={() => submit(c.v)} className="btn btn-primary flex-col !gap-0 !py-2 !min-h-14">
                    <span aria-hidden>{c.emoji}</span>
                    <span className="text-xs sm:text-sm">{c.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="pt-2 text-center text-sm text-muted">Pick an answer — or be honest:</p>
          )}
          <button type="button" disabled={busy} onClick={() => submit(null, true)} className="btn btn-ghost btn-sm mx-auto mt-3 flex">
            <HelpCircle size={15} /> I don&apos;t know yet
          </button>
        </div>
      )}

      {fb && (
        <div className={`anim-pop mt-5 rounded-2xl p-4 ${fb.correct ? "bg-success-soft" : "bg-danger-soft"}`} role="status" aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <p className={`text-lg font-extrabold ${fb.correct ? "text-success" : "text-danger"}`}>{fb.correct ? "Correct!" : selected ? "Not yet" : "Now you know"}</p>
            {fb.xp > 0 && <span className="chip bg-gold-soft text-gold">+{fb.xp} XP</span>}
          </div>
          <Markdown className="mt-1 text-[0.95rem]">{fb.explanation}</Markdown>
          {fb.misconception && <p className="mt-2 text-sm"><span className="font-bold">Common trap:</span> {fb.misconception}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            {fb.pages && <span className="inline-flex items-center gap-1"><BookOpen size={14} /> {fb.pages}</span>}
            {fb.itemNote && <span className="font-semibold text-ink">{fb.itemNote}</span>}
          </div>
          <button ref={nextRef} type="button" className="btn btn-primary mt-4 w-full" onClick={onNext}>Continue</button>
        </div>
      )}
    </div>
  );
}
