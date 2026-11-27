"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Lightbulb, Send, Flag } from "lucide-react";
import { startTutorAction, wrapUpTutorAction } from "@/app/actions";
import { Markdown } from "./markdown";

type Msg = { role: "user" | "assistant"; content: string };
type Session = { id: string; style: string; fadingLevel: number; messages: Msg[] };
type Assessment = { coverage: number; understanding: number; summary: string };

export function TutorChat({ topicId, conceptId, conceptName, onWrapped, inStudy = false }: { topicId: string; conceptId: string; conceptName: string; onWrapped?: () => void; inStudy?: boolean }) {
  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(0);
  const [done, setDone] = useState<Assessment | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const send = useCallback(async (sid: string, body: { content?: string; hint?: boolean }) => {
    setBusy(true);
    if (body.content) setMessages((m) => [...m, { role: "user", content: body.content! }]);
    if (body.hint) setMessages((m) => [...m, { role: "user", content: "💡 Hint, please" }]);
    setMessages((m) => [...m, { role: "assistant", content: "" }]);
    try {
      const res = await fetch(`/api/tutor/${sid}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok || !res.body) throw new Error(await res.text());
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done: d, value } = await reader.read();
        if (d) break;
        const piece = dec.decode(value, { stream: true });
        setMessages((m) => [...m.slice(0, -1), { role: "assistant", content: m[m.length - 1].content + piece }]);
      }
    } catch (e) {
      setMessages((m) => [...m.slice(0, -1), { role: "assistant", content: `_${e instanceof Error && e.message ? e.message : "The tutor could not reply. Please try again."}_` }]);
    }
    setBusy(false);
  }, []);

  const open = useCallback(async (style?: string) => {
    const s = await startTutorAction(topicId, conceptId, style);
    setSession(s);
    setMessages(s.messages);
    setHint(0);
    setDone(null);
    if (!s.messages.length) await send(s.id, {});
  }, [topicId, conceptId, send]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    open();
  }, [open]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages]);

  async function wrap() {
    if (!session) return;
    setBusy(true);
    const a = await wrapUpTutorAction(topicId, session.id);
    setBusy(false);
    if (a) setDone(a);
    onWrapped?.();
  }
  const submit = () => {
    const t = input.trim();
    if (!t || busy || !session) return;
    setInput("");
    setHint(0);
    send(session.id, { content: t });
  };
  const userTurns = messages.filter((m) => m.role === "user").length;

  return (
    <div className="flex flex-col">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-line p-0.5" role="group" aria-label="Tutor style">
          {[["SOCRATIC", "🤔 Socratic"], ["WORKED_EXAMPLE", "✍️ Worked examples"]].map(([k, l]) => (
            <button key={k} disabled={busy || !session} aria-pressed={session?.style === k} onClick={() => session?.style !== k && open(k)} className={`rounded-[10px] px-3 py-1.5 text-xs font-bold ${session?.style === k ? "bg-primary text-on-primary" : "text-muted"}`}>{l}</button>
          ))}
        </div>
        {session?.style === "WORKED_EXAMPLE" && (
          <span className="chip" title="How much help the tutor gives. It fades as you get stronger.">Support {"●".repeat(4 - session.fadingLevel)}{"○".repeat(session.fadingLevel)}</span>
        )}
      </div>
      <div className="space-y-3" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[88%] rounded-2xl px-4 py-2.5 ${m.role === "user" ? "bg-primary text-on-primary" : "border border-line bg-card"}`}>
              {m.role === "assistant" && !m.content ? <span className="inline-flex gap-1 py-1.5">{[0, 1, 2].map((d) => <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${d * 0.12}s` }} />)}</span> : m.role === "user" ? <p className="whitespace-pre-wrap">{m.content}</p> : <Markdown className="text-[0.95rem]">{m.content}</Markdown>}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {done ? (
        <div className="anim-pop mt-4 rounded-2xl bg-success-soft p-4">
          <p className="font-extrabold text-success">Session wrapped up · +15 XP</p>
          {done.summary && <Markdown className="mt-1 text-sm">{done.summary}</Markdown>}
          <p className="mt-2 text-sm text-muted">Saved to your notebook. {onWrapped ? "When you're ready, press “I'm done studying” to take the quick quiz." : ""}</p>
          <button className="btn btn-ghost btn-sm mt-3" onClick={() => open(session?.style)}>Start another session</button>
        </div>
      ) : (
        <div className={`sticky mt-4 rounded-2xl border border-line bg-card p-2 shadow-soft ${inStudy ? "bottom-[9.5rem] sm:bottom-24" : "bottom-20 sm:bottom-4"}`}>
          <div className="flex items-end gap-2">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }} rows={1} placeholder={`Reason it out… (about ${conceptName})`} aria-label="Your message to the tutor" className="max-h-40 min-h-11 flex-1 resize-none rounded-xl bg-transparent px-3 py-2.5 outline-none" />
            <button className="btn btn-primary !min-h-11 !px-3" onClick={submit} disabled={busy || !input.trim()} aria-label="Send"><Send size={18} /></button>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
            <button className="btn btn-ghost btn-sm" disabled={busy || !session || hint >= 4 || messages.length < 1} onClick={() => { setHint((h) => h + 1); send(session!.id, { hint: true }); }}>
              <Lightbulb size={15} /> {hint >= 4 ? "No more hints" : `Hint ${hint + 1} of 4`}
            </button>
            <button className="btn btn-soft btn-sm" disabled={busy || !session || userTurns === 0} onClick={wrap}><Flag size={15} /> Wrap up</button>
          </div>
        </div>
      )}
    </div>
  );
}
