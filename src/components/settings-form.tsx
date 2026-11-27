"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bell, Clock3, LogOut } from "lucide-react";
import { updateSettingsAction, subscribePushAction, testPushAction, timeTravelAction, logoutAction, deleteAccountAction } from "@/app/actions";
import { enablePush } from "./pwa";

type U = { name: string; email: string; timezone: string; quietStartMin: number; quietEndMin: number; maxNotifsPerDay: number; pushEnabled: boolean; soundsEnabled: boolean };
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const mins = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };

export function SettingsForm({ user, vapidPublicKey, pushDevices, timeTravel, offsetDays, nowLabel, ai }: { user: U; vapidPublicKey: string; pushDevices: number; timeTravel: boolean; offsetDays: number; nowLabel: string; ai: { mock: boolean; model: string; spent: number; budget: number; calls: number } }) {
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [qs, setQs] = useState(hhmm(user.quietStartMin));
  const [qe, setQe] = useState(hhmm(user.quietEndMin));
  const [max, setMax] = useState(user.maxNotifsPerDay);
  const [sounds, setSounds] = useState(user.soundsEnabled);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const say = (m: string) => { setMsg(m); setTimeout(() => setMsg(null), 4000); };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="display text-2xl font-semibold">Settings</h1>
      {msg && <p role="status" className="rounded-xl bg-success-soft px-4 py-2 text-sm font-bold text-success">{msg}</p>}

      <section className="card space-y-4 p-5">
        <h2 className="font-extrabold">Profile</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="n">Name</label><input id="n" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><span className="label">Email</span><p className="input flex items-center text-muted">{user.email}</p></div>
        </div>
        <p className="text-sm text-muted">Time zone: {user.timezone} <button className="font-bold text-primary underline" onClick={() => start(async () => { await updateSettingsAction({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }); say("Time zone updated to this device."); })}>Use this device&apos;s</button></p>
        <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={sounds} onChange={(e) => setSounds(e.target.checked)} /><span className="font-bold">Sound effects and vibration</span></label>
        <button className="btn btn-primary" disabled={pending} onClick={() => start(async () => { await updateSettingsAction({ name, soundsEnabled: sounds }); say("Saved."); })}>Save profile</button>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="flex items-center gap-2 font-extrabold"><Bell size={18} /> Reminders</h2>
        <p className="text-sm text-muted">Gentle nudges at your study time, when plants get thirsty, or when a streak is at risk. Never during quiet hours. {pushDevices ? `Push is on for ${pushDevices} ${pushDevices === 1 ? "device" : "devices"}.` : "Push is not set up on any device yet."}</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" disabled={pending} onClick={() => start(async () => {
            const sub = await enablePush(vapidPublicKey);
            if ("error" in sub) return say(sub.error);
            await subscribePushAction(sub as { endpoint: string; keys: { p256dh: string; auth: string } });
            say("Push notifications are on for this device.");
            router.refresh();
          })}>Turn on push on this device</button>
          <button className="btn btn-ghost" disabled={pending} onClick={() => start(async () => { const r = await testPushAction(); say(r.sent ? "Test notification sent." : "Added a test message to your inbox (no push device yet)."); })}>Send a test</button>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><label className="label" htmlFor="qs">Quiet from</label><input id="qs" type="time" className="input" value={qs} onChange={(e) => setQs(e.target.value)} /></div>
          <div><label className="label" htmlFor="qe">Quiet until</label><input id="qe" type="time" className="input" value={qe} onChange={(e) => setQe(e.target.value)} /></div>
          <div><label className="label" htmlFor="mx">Max per day</label><input id="mx" type="number" min={0} max={6} className="input" value={max} onChange={(e) => setMax(Number(e.target.value))} /></div>
        </div>
        <button className="btn btn-primary" disabled={pending} onClick={() => start(async () => { await updateSettingsAction({ quietStartMin: mins(qs), quietEndMin: mins(qe), maxNotifsPerDay: max }); say("Reminder settings saved."); })}>Save reminders</button>
        <p className="text-xs text-muted">On iPhone or iPad: open QPrep in Safari, tap Share → “Add to Home Screen”, open it from there, then turn push on.</p>
      </section>

      {timeTravel && (
        <section className="card space-y-3 p-5">
          <h2 className="flex items-center gap-2 font-extrabold"><Clock3 size={18} /> Time machine <span className="chip bg-gold-soft text-gold">testing tool</span></h2>
          <p className="text-sm text-muted">Spaced repetition plays out over days and weeks. Jump forward to see reviews come due, plants wilt and the plan re-adjust — without waiting. For you it is now <b className="text-ink">{nowLabel}</b>{offsetDays ? ` (${offsetDays} days ahead of real time)` : ""}.</p>
          <div className="flex flex-wrap gap-2">
            {[[0, 3, "+3 hours"], [1, 0, "+1 day"], [3, 0, "+3 days"], [7, 0, "+1 week"], [30, 0, "+30 days"]].map(([d, h, l]) => (
              <button key={l as string} className="btn btn-ghost btn-sm" disabled={pending} onClick={() => start(async () => { await timeTravelAction({ days: d as number, hours: h as number }); say(`Jumped ${l}.`); router.refresh(); })}>{l}</button>
            ))}
            <button className="btn btn-danger btn-sm" disabled={pending || !offsetDays} onClick={() => start(async () => { await timeTravelAction({ reset: true }); say("Back to the present."); router.refresh(); })}>Back to now</button>
          </div>
          <p className="text-xs text-muted">Turn this off in production with ENABLE_TIME_TRAVEL=false.</p>
        </section>
      )}

      <section className="card space-y-2 p-5">
        <h2 className="font-extrabold">AI model</h2>
        {ai.mock ? (
          <p className="text-sm text-muted">Running in <b className="text-ink">offline mode</b>: the demo book has hand-written questions; other material gets simple auto-generated ones and a scripted tutor. Connect a real model (see the README) for much better questions, study guides and tutoring.</p>
        ) : (
          <p className="text-sm text-muted">Connected to <b className="text-ink">{ai.model}</b>. Spent ${ai.spent.toFixed(4)} of the ${ai.budget.toFixed(2)} budget over {ai.calls} calls. Calls stop automatically at the budget.</p>
        )}
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <form action={logoutAction}><button className="btn btn-ghost"><LogOut size={16} /> Log out</button></form>
        <button className="btn btn-danger" disabled={pending} onClick={() => { if (confirm("Delete your account and all your data? This cannot be undone.")) start(() => deleteAccountAction()); }}>Delete my account</button>
      </section>
    </div>
  );
}
