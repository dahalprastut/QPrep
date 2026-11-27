"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { X } from "lucide-react";
import { answerDiagnosticAction } from "@/app/actions";
import { QuizCard, type QView, type AnswerPayload } from "./quiz-card";
import { Bar } from "./ui";

type View = { asked: number; evidence: number; question: QView };

export function DiagnosticRunner({ topicId, initial, sounds }: { topicId: string; initial: View; sounds: boolean }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [finishing, setFinishing] = useState(false);
  const [flash, setFlash] = useState(false);

  async function onAnswer(a: AnswerPayload) {
    const res = await answerDiagnosticAction(topicId, a);
    if (res.done || !res.view) {
      setFinishing(true);
      router.push(`/app/topics/${topicId}/results`);
      return null;
    }
    setFlash(true);
    setTimeout(() => setFlash(false), 900);
    setView(res.view);
    return null;
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/app" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-card2" aria-label="Save and continue later"><X size={20} /></Link>
        <div className="flex-1">
          <div className="mb-1 flex justify-between text-xs font-bold text-muted">
            <span>How well we know your level</span>
            <span>Question {view.asked + 1}</span>
          </div>
          <Bar pct={view.evidence * 100} color="var(--accent)" />
        </div>
      </div>
      {finishing ? (
        <div className="card p-10 text-center">
          <div className="text-5xl">🧭</div>
          <h2 className="display mt-3 text-2xl font-semibold">That&apos;s enough to go on!</h2>
          <p className="mt-1 text-muted">Working out your starting point and how long mastery will take…</p>
        </div>
      ) : (
        <>
          <QuizCard key={view.question.id} question={view.question} silent sounds={sounds} onAnswer={onAnswer} onNext={() => {}} chipLabel="Skill check" />
          <p className={`mt-3 text-center text-sm font-bold text-success transition-opacity ${flash ? "opacity-100" : "opacity-0"}`} aria-live="polite">Answer recorded ✓</p>
          <p className="mt-1 text-center text-xs text-muted">No right-or-wrong shown here — this only finds your starting point. Your progress is saved if you leave.</p>
        </>
      )}
    </div>
  );
}
