import Link from "next/link";
import type { Topic } from "@prisma/client";
import { X, Droplets, MessageCircle } from "lucide-react";
import type { gardenOf } from "@/server/services/views";
import { waterAction } from "@/app/actions";
import { Plant, HUES, plantStage, healthLabel } from "@/components/plant";
import { Bar } from "@/components/ui";
import { relativeDay } from "@/lib/dates";

type Garden = Awaited<ReturnType<typeof gardenOf>>;
const STATUS: Record<string, string> = { LOCKED: "🔒 Locked — finish its prerequisites first", AVAILABLE: "✨ Ready to learn", LEARNING: "📖 Learning", REVIEWING: "🌱 Growing — in spaced review", MASTERED: "🌸 Mastered" };

/** Bottom sheet with everything about one concept. Opened with ?c=<id>; closes by navigating back to the tab. */
export function ConceptPanel({ topic, garden, conceptId, tab, today }: { topic: Topic; garden: Garden; conceptId: string; tab: string; today: string }) {
  const c = garden.concepts.find((x) => x.id === conceptId);
  if (!c) return null;
  const msIdx = garden.milestones.findIndex((m) => m.id === c.milestoneId);
  const close = `/app/topics/${topic.id}?tab=${tab}`;
  const hl = healthLabel(c.health);
  const prereqs = c.prereqIds.map((id) => garden.concepts.find((x) => x.id === id)).filter(Boolean) as Garden["concepts"];
  const learned = c.status === "REVIEWING" || c.status === "MASTERED";
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={c.name}>
      <Link href={close} scroll={false} className="absolute inset-0 bg-black/40" aria-label="Close" />
      <div className="card anim-up relative max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-b-none p-5 sm:rounded-b-[20px]">
        <Link href={close} scroll={false} className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-xl hover:bg-card2" aria-label="Close"><X size={20} /></Link>
        <div className="flex items-center gap-3 pr-10">
          <Plant stage={plantStage(c, garden.target)} health={learned ? c.health : null} hue={HUES[msIdx % HUES.length]} size={72} />
          <div>
            <p className="text-xs font-bold text-muted">{garden.milestones[msIdx]?.title}</p>
            <h2 className="display text-xl font-semibold leading-tight">{c.name}</h2>
            <p className="text-sm">{STATUS[c.status]}</p>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted">{c.summary}</p>
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-card2 p-3">
            <p className="text-xs font-bold text-muted">Understanding</p>
            <p className="font-extrabold">{Math.round(c.pKnown * 100)}%</p>
            <Bar pct={c.pKnown * 100} height={6} className="mt-1" />
          </div>
          <div className="rounded-xl bg-card2 p-3">
            <p className="text-xs font-bold text-muted">Memory right now</p>
            <p className={`font-extrabold ${hl.tone}`}>{c.health != null ? `${Math.round(c.health * 100)}% · ${hl.label}` : "—"}</p>
            <Bar pct={(c.health ?? 0) * 100} height={6} className="mt-1" color={c.health != null && c.health < 0.82 ? "var(--streak)" : "var(--success)"} />
          </div>
          <div className="rounded-xl bg-card2 p-3">
            <p className="text-xs font-bold text-muted">Next review</p>
            <p className="font-extrabold">{c.dueDate ? (c.dueDate <= today ? "Due now" : relativeDay(c.dueDate, today)) : "After you learn it"}</p>
          </div>
          <div className="rounded-xl bg-card2 p-3">
            <p className="text-xs font-bold text-muted">Memory lasts about</p>
            <p className="font-extrabold">{c.stability ? `${Math.round(c.stability)} ${Math.round(c.stability) === 1 ? "day" : "days"}` : "—"}</p>
            <p className="text-[11px] text-muted">{c.reps} {c.reps === 1 ? "review" : "reviews"}{c.lapses ? ` · ${c.lapses} slipped` : ""}</p>
          </div>
        </div>
        {prereqs.length > 0 && (
          <p className="mt-3 text-sm"><span className="font-bold">Builds on:</span> {prereqs.map((p) => p.name).join(", ")}</p>
        )}
        {c.misconceptions.length > 0 && (
          <div className="mt-3 rounded-xl bg-streak-soft p-3 text-sm">
            <p className="font-bold text-streak">Traps you&apos;ve fallen into</p>
            <ul className="mt-1 list-disc pl-5">{c.misconceptions.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        )}
        <div className="mt-5 flex flex-wrap gap-2">
          {learned && (
            <form action={waterAction.bind(null, topic.id, [c.id])} className="flex-1"><button className="btn btn-accent w-full"><Droplets size={16} /> Water now (quick quiz)</button></form>
          )}
          {c.status !== "LOCKED" && (
            <Link href={`/app/topics/${topic.id}/tutor/${c.id}`} className="btn btn-soft flex-1"><MessageCircle size={16} /> Ask the AI tutor</Link>
          )}
        </div>
      </div>
    </div>
  );
}
