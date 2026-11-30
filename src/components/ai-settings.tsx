"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Sparkles } from "lucide-react";
import { PROVIDERS, parseProvider, type AiStatus } from "@/lib/ai-providers";
import { saveAiKeyAction, setAiModelAction, removeAiKeyAction } from "@/app/actions";
import { Bar } from "./ui";

export const money = (n: number) => `$${n.toFixed(2)}`;

/** Free-credit meter. Used in the header strip and in Settings. */
export function CreditMeter({ spent, limit, compact = false }: { spent: number; limit: number; compact?: boolean }) {
  const left = Math.max(0, limit - spent);
  const pct = limit > 0 ? (left / limit) * 100 : 0;
  const color = pct <= 15 ? "var(--danger)" : pct <= 40 ? "var(--streak)" : "var(--primary)";
  return (
    <div className={`flex items-center gap-2 ${compact ? "text-xs" : "text-sm"} font-bold`}>
      <span className="flex shrink-0 items-center gap-1 text-muted"><Sparkles size={compact ? 12 : 14} aria-hidden /> Free AI credit</span>
      <Bar pct={pct} color={color} height={compact ? 6 : 10} label={`Free AI credit: ${money(left)} of ${money(limit)} left`} />
      <span className="shrink-0 tabular-nums">{money(left)} left</span>
    </div>
  );
}

export function AiSettings({ status, onSaved, heading = true }: { status: AiStatus; onSaved: (msg: string) => void; heading?: boolean }) {
  const router = useRouter();
  const own = status.mode === "own" ? status : null;
  const current = parseProvider(own?.provider);
  const [provider, setProvider] = useState(current?.preset.id ?? "deepseek");
  const [cn, setCn] = useState(current?.cn ?? false);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(own?.model ?? "");
  const [models, setModels] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const preset = PROVIDERS.find((p) => p.id === provider)!;
  const sameProvider = !!own && current?.preset.id === provider && current.cn === (cn && !!preset.baseUrlCn);
  const suggestions = [...new Set([...preset.preferred, ...models])];
  // Quick picks: the recommended models this key can use (all of them before a key is checked).
  const picks = (models.length ? preset.preferred.filter((m) => models.includes(m)) : preset.preferred).slice(0, 4);

  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveAiKeyAction({ provider: cn && preset.baseUrlCn ? `${preset.id}-cn` : preset.id, apiKey, model: model.trim() || undefined });
      if (!r.ok) return setError(r.error);
      setApiKey("");
      setModel(r.model);
      setModels(r.models);
      onSaved(r.verified ? `${preset.label} key saved. AI now runs on your key, using ${r.model}.` : `${preset.label} key saved. It could not be checked right now; the first AI request will confirm it.`);
      router.refresh();
    });

  return (
    <section id="ai" className="card scroll-mt-28 space-y-4 p-5">
      {heading && <h2 className="flex items-center gap-2 font-extrabold"><KeyRound size={18} /> AI model</h2>}

      {status.mode === "free" && (
        <div className="space-y-2">
          <CreditMeter spent={status.spent} limit={status.limit} />
          <p className="text-sm text-muted">Every account starts with {money(status.limit)} of free AI credit. It pays for building quests from your material, study guides and the tutor. Reviews, plans and reminders never use it.</p>
        </div>
      )}
      {status.mode === "exhausted" && (
        <div className="space-y-2">
          {status.reason === "user" && <CreditMeter spent={status.spent} limit={status.limit} />}
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">
            {status.reason === "user" ? "Your free AI credits have run out. Add your own API key below to keep using AI features." : "Free AI credits are not available right now. Add your own API key below to use AI features."} Your quests, reviews and progress keep working either way.
          </p>
        </div>
      )}
      {status.mode === "mock" && heading && <p className="text-sm text-muted">Running in <b className="text-ink">offline mode</b>: the demo book has hand-written questions; other material gets simple auto-generated ones and a scripted tutor. Add your own API key below for much better questions, study guides, tutoring and checking of your explanations. Your provider bills you directly, usually a few cents per book.</p>}
      {own && (
        <p className="rounded-xl bg-success-soft px-3 py-2 text-sm font-semibold text-success">
          Using your {own.label} key ending in {own.hint || "••••"}, with the model {own.model}. Your provider bills you directly; free credit is not used.
        </p>
      )}

      <div>
        <span className="label" id="prov-label">{own ? "Change provider or key" : "Use your own API key"}</span>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="group" aria-labelledby="prov-label">
          {PROVIDERS.map((p) => (
            <button key={p.id} type="button" aria-pressed={provider === p.id} onClick={() => { setProvider(p.id); setModel(""); setModels([]); setError(null); }} className="choice btn btn-sm">{p.label}</button>
          ))}
        </div>
      </div>
      {preset.baseUrlCn && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-bold">Where was the key issued?</span>
          <button type="button" aria-pressed={!cn} onClick={() => setCn(false)} className="choice btn btn-sm">International</button>
          <button type="button" aria-pressed={cn} onClick={() => setCn(true)} className="choice btn btn-sm">Mainland China</button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="ai-key">{preset.label} API key</label>
          <input id="ai-key" className="input" type="password" autoComplete="off" spellCheck={false} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={sameProvider ? `Saved (ends in ${own?.hint}). Paste a new key to replace it` : preset.keyHint} />
          <p className="mt-1 text-xs text-muted"><a className="font-bold text-primary-text underline" href={preset.keyUrl} target="_blank" rel="noreferrer">Get a {preset.label} key</a>. It is stored encrypted and never shown again.</p>
        </div>
        <div>
          <label className="label" htmlFor="ai-model">Model <span className="font-normal text-muted">(optional)</span></label>
          <input id="ai-model" className="input" list="ai-models" value={model} onChange={(e) => setModel(e.target.value)} placeholder={preset.fallbackModel} spellCheck={false} />
          <datalist id="ai-models">{suggestions.map((m) => <option key={m} value={m} />)}</datalist>
          {picks.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Suggested models">
              {picks.map((m) => <button key={m} type="button" aria-pressed={model.trim() === m} onClick={() => setModel(m)} className="choice btn btn-sm !min-h-8 !px-2.5 !text-xs">{m}</button>)}
            </div>
          )}
          <p className="mt-1 text-xs text-muted">Pick one, type any model name your key can use, or leave it empty for a good default.</p>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={pending || apiKey.trim().length < 12} onClick={save}>{pending ? "Checking key…" : "Save key"}</button>
        {sameProvider && model.trim() && model.trim() !== own?.model && !apiKey && (
          <button className="btn btn-ghost" disabled={pending} onClick={() => start(async () => { await setAiModelAction(model); onSaved(`Model changed to ${model.trim()}.`); router.refresh(); })}>Use this model</button>
        )}
        {own && (
          <button className="btn btn-danger" disabled={pending} onClick={() => { if (confirm("Remove your API key from QPrep?")) start(async () => { await removeAiKeyAction(); setModel(""); onSaved("Your API key was removed."); router.refresh(); }); }}>Remove my key</button>
        )}
      </div>
    </section>
  );
}
