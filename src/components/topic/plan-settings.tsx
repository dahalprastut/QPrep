"use client";

import { useState, useTransition } from "react";
import { updateTopicAction, setTopicStatusAction, deleteTopicAction } from "@/app/actions";
import { addDays, formatDate } from "@/lib/dates";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
type Init = { title: string; deadline: string; availability: number[]; preferredStartMin: number; scope: string; tutorStyle: string; blackouts: Record<string, number>; status: string };

export function PlanSettings({ topicId, today, initial }: { topicId: string; today: string; initial: Init }) {
  const [title, setTitle] = useState(initial.title);
  const [deadline, setDeadline] = useState(initial.deadline);
  const [avail, setAvail] = useState(initial.availability);
  const [time, setTime] = useState(`${String(Math.floor(initial.preferredStartMin / 60)).padStart(2, "0")}:${String(initial.preferredStartMin % 60).padStart(2, "0")}`);
  const [scope, setScope] = useState(initial.scope);
  const [style, setStyle] = useState(initial.tutorStyle);
  const [blackouts, setBlackouts] = useState(initial.blackouts);
  const [off, setOff] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const future = Object.entries(blackouts).filter(([d]) => d >= today).sort();

  function save() {
    const [h, m] = time.split(":").map(Number);
    start(async () => {
      await updateTopicAction(topicId, { title, deadline: deadline || null, availability: avail, preferredStartMin: h * 60 + m, scope, tutorStyle: style, blackouts });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    });
  }
  return (
    <div className="space-y-4">
      <section className="card space-y-5 p-5">
        <div>
          <h2 className="display text-lg font-semibold">Your schedule</h2>
          <p className="text-sm text-muted">Life changes — change this any time. Your plan is rebuilt the moment you save.</p>
        </div>
        <div>
          <label className="label" htmlFor="t">Quest name</label>
          <input id="t" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
        </div>
        <div>
          <span className="label">Minutes per day <span className="font-normal text-muted">(0 = rest day)</span></span>
          <div className="grid grid-cols-7 gap-1.5">
            {DAYS.map((d, i) => (
              <label key={d} className="text-center">
                <span className="block text-xs font-bold text-muted">{d}</span>
                <input type="number" inputMode="numeric" min={0} max={480} step={5} className="input !min-h-11 !px-1 text-center" value={avail[i]} onChange={(e) => setAvail(avail.map((v, k) => (k === i ? Math.max(0, Number(e.target.value) || 0) : v)))} aria-label={`Minutes on ${d}`} />
              </label>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {[15, 30, 45, 60].map((m) => <button key={m} type="button" aria-pressed={avail.some((v) => v > 0) && avail.filter((v) => v > 0).every((v) => v === m)} className="choice btn btn-sm" onClick={() => setAvail(avail.map((v) => (v > 0 ? m : 0)))}>{m} min on study days</button>)}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="dl">Deadline</label>
            <div className="flex gap-2">
              <input id="dl" type="date" className="input" value={deadline} min={addDays(today, 1)} onChange={(e) => setDeadline(e.target.value)} />
              {deadline && <button type="button" className="btn btn-ghost" onClick={() => setDeadline("")}>None</button>}
            </div>
          </div>
          <div>
            <label className="label" htmlFor="tm">Usual study time (for reminders)</label>
            <input id="tm" type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <div>
          <span className="label">Days off <span className="font-normal text-muted">(holidays, busy days)</span></span>
          <div className="flex gap-2">
            <input type="date" className="input max-w-52" value={off} min={today} onChange={(e) => setOff(e.target.value)} aria-label="Add a day off" />
            <button type="button" className="btn btn-ghost" disabled={!off} onClick={() => { setBlackouts({ ...blackouts, [off]: 0 }); setOff(""); }}>Add day off</button>
          </div>
          {future.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {future.map(([d, m]) => (
                <button key={d} type="button" className="chip hover:bg-danger-soft hover:text-danger" title="Remove" onClick={() => { const b = { ...blackouts }; delete b[d]; setBlackouts(b); }}>{formatDate(d, { weekday: "short", month: "short", day: "numeric" })}: {m === 0 ? "off" : `${m} min`} ✕</button>
              ))}
            </div>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="sc">What to cover</label>
            <select id="sc" className="input" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="FULL">Everything in the material</option>
              <option value="CORE">Core concepts only (faster)</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="ts">AI tutor style</label>
            <select id="ts" className="input" value={style} onChange={(e) => setStyle(e.target.value)}>
              <option value="AUTO">Auto (best fit per concept)</option>
              <option value="SOCRATIC">Socratic questioning</option>
              <option value="WORKED_EXAMPLE">Worked examples</option>
            </select>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button className="btn btn-primary" disabled={pending} onClick={save}>{pending ? "Rebuilding plan…" : "Save and rebuild my plan"}</button>
          {saved && <span className="text-sm font-bold text-success" role="status">Saved — plan updated ✓</span>}
        </div>
      </section>
      <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="font-extrabold">{initial.status === "PAUSED" ? "Resume this quest" : "Need a break?"}</h2>
          <p className="text-sm text-muted">Pausing stops reminders and keeps your streak safe. Everything is kept.</p>
        </div>
        <div className="flex gap-2">
          {initial.status === "PAUSED" ? (
            <button className="btn btn-primary" disabled={pending} onClick={() => start(() => setTopicStatusAction(topicId, "ACTIVE"))}>Resume</button>
          ) : initial.status === "ACTIVE" ? (
            <button className="btn btn-ghost" disabled={pending} onClick={() => start(() => setTopicStatusAction(topicId, "PAUSED"))}>Pause quest</button>
          ) : null}
          <button className="btn btn-danger" disabled={pending} onClick={() => { if (confirm("Delete this quest and everything in it? This cannot be undone.")) start(() => deleteTopicAction(topicId)); }}>Delete</button>
        </div>
      </section>
    </div>
  );
}
