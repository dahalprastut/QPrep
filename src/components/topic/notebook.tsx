import Link from "next/link";
import type { Topic } from "@prisma/client";
import { Download, Search } from "lucide-react";
import { db, j } from "@/server/db";
import type { gardenOf } from "@/server/services/views";
import { Markdown } from "@/components/markdown";
import { NoteEditor, DeleteNote } from "./note-editor";

type Garden = Awaited<ReturnType<typeof gardenOf>>;
const KIND: Record<string, string> = { USER_NOTE: "📝 My note", SESSION_NOTE: "📖 Study notes", TUTOR_SUMMARY: "🤖 Tutor summary" };

/** The per-topic knowledge base: your notes, tutor summaries, a log of mistakes, and every concept you have learned. */
export async function NotebookTab({ topic, q, garden }: { topic: Topic; q: string; garden: Garden }) {
  const query = q.trim();
  const [notes, misses] = await Promise.all([
    db.note.findMany({ where: { topicId: topic.id, ...(query ? { OR: [{ title: { contains: query } }, { body: { contains: query } }] } : {}) }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.attempt.findMany({ where: { topicId: topic.id, correct: false, context: { not: "DIAGNOSTIC" } }, orderBy: { createdAt: "desc" }, take: 40 }),
  ]);
  const qs = await db.question.findMany({ where: { id: { in: [...new Set(misses.map((m) => m.questionId))] } } });
  const qById = new Map(qs.map((x) => [x.id, x]));
  const cName = new Map(garden.concepts.map((c) => [c.id, c.name]));
  const seen = new Set<string>();
  const mistakes = misses.filter((m) => !seen.has(m.questionId) && seen.add(m.questionId)).filter((m) => !query || (qById.get(m.questionId)?.stem ?? "").toLowerCase().includes(query.toLowerCase()) || (cName.get(m.conceptId) ?? "").toLowerCase().includes(query.toLowerCase())).slice(0, 15);
  const learned = garden.concepts.filter((c) => (c.status === "REVIEWING" || c.status === "MASTERED") && (!query || `${c.name} ${c.summary}`.toLowerCase().includes(query.toLowerCase())));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <form className="relative min-w-0 flex-1" action={`/app/topics/${topic.id}`}>
          <input type="hidden" name="tab" value="notebook" />
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={query} className="input !pl-9" placeholder="Search your notes, mistakes and concepts" aria-label="Search notebook" />
        </form>
        <a href={`/api/topics/${topic.id}/export`} className="btn btn-ghost"><Download size={16} /> Export</a>
      </div>
      <NoteEditor topicId={topic.id} concepts={garden.concepts.map((c) => ({ id: c.id, name: c.name }))} />

      <section>
        <h2 className="mb-2 font-extrabold">Notes {query && <span className="font-normal text-muted">matching “{query}”</span>}</h2>
        {notes.length ? (
          <ul className="space-y-2.5">
            {notes.map((n) => (
              <li key={n.id} className="card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-muted">{KIND[n.kind] ?? n.kind}{n.conceptId ? ` · ${cName.get(n.conceptId) ?? ""}` : ""} · {n.createdAt.toISOString().slice(0, 10)}</p>
                    <h3 className="font-extrabold">{n.title}</h3>
                  </div>
                  <DeleteNote topicId={topic.id} id={n.id} />
                </div>
                <Markdown className="mt-1 text-sm">{n.body}</Markdown>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card p-5 text-center text-sm text-muted">{query ? "No notes match your search." : "No notes yet. Notes you write after study sessions and summaries of tutor chats are collected here."}</p>
        )}
      </section>

      <section>
        <h2 className="mb-1 font-extrabold">Mistakes log</h2>
        <p className="mb-2 text-sm text-muted">Questions you missed, with the explanation. Mistakes are the most useful pages in any notebook.</p>
        {mistakes.length ? (
          <ul className="space-y-2.5">
            {mistakes.map((m) => {
              const qu = qById.get(m.questionId);
              if (!qu) return null;
              const opts = j<{ id: string; text: string }[]>(qu.optionsJson, []);
              return (
                <li key={m.id} className="card p-4 text-sm">
                  <p className="text-xs font-bold text-muted">{cName.get(m.conceptId)}{m.errorType === "MISCONCEPTION" ? " · mix-up" : m.errorType === "SLIP" ? " · slip" : ""}</p>
                  <Markdown className="font-semibold">{qu.stem}</Markdown>
                  <p className="mt-1 text-danger">You said: {m.idk ? "I don't know yet" : opts.find((o) => o.id === m.selectedOptionId)?.text}</p>
                  <p className="text-success">Answer: {opts.find((o) => o.id === qu.correctOptionId)?.text}</p>
                  <Markdown className="mt-1 text-muted">{qu.explanation}</Markdown>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="card p-5 text-center text-sm text-muted">Nothing here yet.</p>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-extrabold">What you&apos;ve learned ({learned.length})</h2>
        {learned.length ? (
          <ul className="card divide-y divide-line">
            {learned.map((c) => (
              <li key={c.id} className="p-3.5">
                <Link href={`/app/topics/${topic.id}?tab=notebook&c=${c.id}`} scroll={false} className="font-extrabold hover:text-primary-text">{c.status === "MASTERED" ? "🌸" : "🌱"} {c.name}</Link>
                <p className="text-sm text-muted">{c.summary}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card p-5 text-center text-sm text-muted">Concepts appear here as you learn them.</p>
        )}
      </section>
    </div>
  );
}
