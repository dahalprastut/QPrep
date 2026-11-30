"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, X, Minus, Loader2, EyeOff } from "lucide-react";
import { checkRecallAction } from "@/app/actions";
import type { RecallCheck } from "@/server/services/learn";

export type RecallResult = { text: string; covered: number; total: number; latencyMs: number };

/**
 * "Explain it from memory": the learner writes a closed-book explanation, then sees the key points it should have
 * contained. With an AI model the points are checked for them; offline they tick the ones they had.
 */
export function RecallCard({ topicId, conceptId, conceptName, kicker, continueLabel, onSubmit, onPeek, onChecked }: { topicId: string; conceptId: string; conceptName: string; kicker: string; continueLabel: string; onSubmit: (r: RecallResult) => Promise<void> | void; onPeek?: () => void; onChecked?: () => void }) {
  const [text, setText] = useState("");
  const [check, setCheck] = useState<RecallCheck | null>(null);
  const [had, setHad] = useState<boolean[]>([]);
  const [checking, startCheck] = useTransition();
  const [saving, startSave] = useTransition();
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = Date.now();
  }, []);
  const words = text.trim().split(/\s+/).filter(Boolean).length;

  const run = (answer: string) =>
    startCheck(async () => {
      const r = await checkRecallAction(topicId, conceptId, answer);
      setCheck(r);
      onChecked?.();
      setHad(r.points.map((p) => p.status === "covered"));
    });

  if (!check) {
    return (
      <div className="card anim-up p-5 sm:p-7">
        <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-primary-text"><EyeOff size={14} aria-hidden /> {kicker}</p>
        <h2 className="display mt-1 text-xl font-semibold sm:text-2xl">Explain {conceptName} from memory</h2>
        <p className="mt-1 text-muted">Nothing in front of you. Write it the way you would teach a beginner: what it is, <b className="text-ink">why</b> it is true, and how you would use it. A quick sketch on paper helps too.</p>
        <label className="sr-only" htmlFor="recall-text">Your explanation from memory</label>
        <textarea id="recall-text" className="input mt-4 min-h-40" value={text} onChange={(e) => setText(e.target.value)} placeholder="In my own words…" disabled={checking} />
        <p className="mt-1 text-xs text-muted">It is meant to feel harder than rereading. That effort is what turns reading into memory, and the gaps you find are exactly what to look at next.</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" disabled={checking || words < 3} onClick={() => run(text)}>{checking ? <><Loader2 size={16} className="animate-spin" /> Checking…</> : "Check my explanation"}</button>
          <button type="button" className="btn btn-ghost" disabled={checking} onClick={() => run("")}>Nothing comes back yet</button>
          {onPeek && <button type="button" className="ml-auto text-sm font-bold text-muted underline" disabled={checking} onClick={onPeek}>I need another look first</button>}
        </div>
      </div>
    );
  }

  const covered = had.filter(Boolean).length;
  const total = check.points.length;
  return (
    <div className="card anim-up p-5 sm:p-7">
      <p className="text-xs font-extrabold uppercase tracking-wide text-primary-text">Check it against the source</p>
      <h2 className="display mt-1 text-xl font-semibold sm:text-2xl">{covered} of {total} key points</h2>
      <p className="mt-1 text-muted">{check.feedback ?? (check.graded ? "" : "Compare what you wrote with each point and tick the ones your explanation really had. Be honest: the misses are your study list, not a score.")}</p>
      {text.trim() && (
        <details className="mt-3 rounded-xl bg-card2 p-3 text-sm">
          <summary className="-my-2 cursor-pointer py-2.5 font-bold">What you wrote</summary>
          <p className="mt-2 whitespace-pre-wrap text-muted">{text.trim()}</p>
        </details>
      )}
      <ul className="mt-4 space-y-2">
        {check.points.map((p, i) => {
          const wrong = p.status === "wrong" && !had[i];
          return (
            <li key={i}>
              <button type="button" aria-pressed={had[i]} onClick={() => setHad(had.map((v, k) => (k === i ? !v : v)))} className="choice flex w-full items-start gap-3 rounded-2xl p-3 text-left">
                <span className="choice-icon mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg">{had[i] ? <Check size={15} /> : wrong ? <X size={15} /> : <Minus size={15} />}</span>
                <span>
                  <span className="block text-[0.95rem]">{p.text}</span>
                  {!had[i] && p.note && <span className="choice-sub mt-0.5 block text-sm">{wrong ? "Fix: " : "Add: "}{p.note}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted">{check.graded ? "Checked by the AI tutor. Tap a point if it judged you wrongly." : "Filled = your explanation had it. Tap to change."}</p>
      <button type="button" className="btn btn-primary btn-lg mt-5 w-full" disabled={saving} onClick={() => startSave(async () => { await onSubmit({ text, covered, total, latencyMs: Date.now() - shownAt.current }); })}>{saving ? "Saving…" : continueLabel}</button>
    </div>
  );
}
