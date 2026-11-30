"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRight, MoreHorizontal } from "lucide-react";
import { startQueuedTopicAction, deleteTopicAction, renameSubjectAction, deleteSubjectAction } from "@/app/actions";

/** A quest that is waiting in its subject: one part of a split book (ready to start) or a planned topic (needs material). */
export function QueuedCard({ id, title, emoji, planned, upNext }: { id: string; title: string; emoji: string; planned: boolean; upNext: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="card flex flex-col p-5">
      <div className="flex items-start gap-4">
        <span className="grid h-[68px] w-[68px] shrink-0 place-items-center rounded-full border-2 border-dashed border-line text-2xl" aria-hidden>{emoji}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-extrabold">{title}</h3>
          <p className="text-sm text-muted">{planned ? "Planned. Add your material when you are ready to begin." : "Waiting. Nothing is built, and no AI credit is used, until you start it."}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="chip">{planned ? "Planned" : "Not started"}</span>
            {upNext && <span className="chip bg-primary-soft text-primary-text">Up next</span>}
          </div>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{error} <Link href="/app/settings#ai" className="underline">Open settings</Link></p>}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3 text-sm">
        <button className="font-semibold text-muted underline" disabled={pending} onClick={() => { if (confirm(`Remove “${title}”?`)) start(() => deleteTopicAction(id)); }}>Remove</button>
        {planned ? (
          <Link href={`/app/topics/new?planned=${id}`} className="inline-flex items-center gap-1 font-extrabold text-primary-text">Add material <ArrowRight size={16} /></Link>
        ) : (
          <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => start(async () => { const r = await startQueuedTopicAction(id); if (r?.error) setError(r.error); })}>{pending ? "Starting…" : "Start this quest"} <ArrowRight size={16} /></button>
        )}
      </div>
    </div>
  );
}

export function SubjectMenu({ id, name }: { id: string; name: string }) {
  const [, start] = useTransition();
  return (
    <details className="relative">
      <summary className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-xl text-muted hover:bg-card2" aria-label={`Options for ${name}`}><MoreHorizontal size={18} /></summary>
      <div className="card absolute right-0 z-10 mt-1 w-56 p-1.5 text-sm">
        <button className="block w-full rounded-lg px-3 py-2 text-left font-semibold hover:bg-card2" onClick={() => { const n = prompt("Rename subject", name); if (n?.trim()) start(() => renameSubjectAction(id, n)); }}>Rename subject</button>
        <button className="block w-full rounded-lg px-3 py-2 text-left font-semibold text-danger hover:bg-danger-soft" onClick={() => { if (confirm(`Remove the subject “${name}”? Its quests are kept.`)) start(() => deleteSubjectAction(id)); }}>Remove subject (keeps quests)</button>
      </div>
    </details>
  );
}
