"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { saveNoteAction, deleteNoteAction } from "@/app/actions";

export function NoteEditor({ topicId, concepts }: { topicId: string; concepts: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [conceptId, setConceptId] = useState("");
  const [pending, start] = useTransition();
  if (!open) return <button className="btn btn-soft w-full" onClick={() => setOpen(true)}><Plus size={16} /> Write a note</button>;
  return (
    <div className="card space-y-3 p-4">
      <input className="input" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Note title" autoFocus />
      <textarea className="input min-h-28" placeholder="What clicked? What is still confusing? (Markdown works)" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Note text" />
      <select className="input" value={conceptId} onChange={(e) => setConceptId(e.target.value)} aria-label="Related concept">
        <option value="">Not tied to a concept</option>
        {concepts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <div className="flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn btn-primary" disabled={pending || !body.trim()} onClick={() => start(async () => { await saveNoteAction(topicId, { title, body, conceptId: conceptId || null }); setOpen(false); setTitle(""); setBody(""); })}>{pending ? "Saving…" : "Save note"}</button>
      </div>
    </div>
  );
}

export function DeleteNote({ topicId, id }: { topicId: string; id: string }) {
  const [pending, start] = useTransition();
  return (
    <button className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger" aria-label="Delete note" disabled={pending} onClick={() => { if (confirm("Delete this note?")) start(() => deleteNoteAction(topicId, id)); }}>
      <Trash2 size={16} />
    </button>
  );
}
