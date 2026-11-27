import Link from "next/link";
import type { Topic } from "@prisma/client";
import { Lock, Swords, Check } from "lucide-react";
import type { gardenOf } from "@/server/services/views";
import { bossAction } from "@/app/actions";
import { HUES } from "@/components/plant";

type Garden = Awaited<ReturnType<typeof gardenOf>>;
const NODE: Record<string, { emoji: string; label: string }> = { LOCKED: { emoji: "🔒", label: "Locked" }, AVAILABLE: { emoji: "✨", label: "Ready" }, LEARNING: { emoji: "📖", label: "Learning" }, REVIEWING: { emoji: "🌱", label: "Growing" }, MASTERED: { emoji: "🌸", label: "Mastered" } };

export function PathTab({ topic, garden }: { topic: Topic; garden: Garden; today: string }) {
  const next = garden.concepts.find((c) => c.inScope && (c.status === "AVAILABLE" || c.status === "LEARNING"));
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Your path through the material. Each milestone ends with a boss battle that mixes everything in it.</p>
      {garden.milestones.map((m, mi) => {
        const cs = garden.concepts.filter((c) => c.milestoneId === m.id);
        const hue = HUES[mi % HUES.length];
        const learned = cs.filter((c) => c.inScope).every((c) => c.status === "REVIEWING" || c.status === "MASTERED");
        return (
          <section key={m.id} className="card overflow-hidden">
            <div className="p-4 sm:p-5" style={{ background: `color-mix(in srgb, ${hue} 12%, var(--card))` }}>
              <p className="text-xs font-extrabold uppercase tracking-wide" style={{ color: hue }}>Milestone {mi + 1}</p>
              <h2 className="display text-xl font-semibold">{m.title}</h2>
              <p className="text-sm text-muted">{m.objective}</p>
            </div>
            <ol className="relative p-4 sm:p-5">
              {cs.map((c, i) => {
                const n = NODE[c.status];
                const isNext = next?.id === c.id;
                const offset = [0, 28, 48, 28, 0, -28, -48, -28][i % 8];
                return (
                  <li key={c.id} className="relative flex items-center gap-3 py-1.5" style={{ marginLeft: `calc(50% - 150px + ${offset}px)` }}>
                    <Link href={`/app/topics/${topic.id}?tab=path&c=${c.id}`} scroll={false} className={`grid h-14 w-14 shrink-0 place-items-center rounded-full border-4 text-2xl transition hover:scale-105 ${isNext ? "anim-pulse" : ""} ${!c.inScope ? "opacity-40" : ""}`} style={{ borderColor: c.status === "LOCKED" ? "var(--line)" : hue, background: c.status === "MASTERED" ? `color-mix(in srgb, ${hue} 25%, var(--card))` : "var(--card)" }} aria-label={`${c.name}: ${n.label}`}>
                      <span aria-hidden>{n.emoji}</span>
                    </Link>
                    <Link href={`/app/topics/${topic.id}?tab=path&c=${c.id}`} scroll={false} className="min-w-0 max-w-[200px]">
                      <p className={`text-sm font-extrabold leading-tight ${c.status === "LOCKED" ? "text-muted" : ""}`}>{c.name}</p>
                      <p className="text-xs text-muted">{isNext ? "⭐ You are here" : n.label}{!c.inScope ? " · skipped (core only)" : ""}</p>
                    </Link>
                  </li>
                );
              })}
              <li className="mt-3 flex items-center justify-center">
                {m.bossStatus === "PASSED" ? (
                  <span className="inline-flex items-center gap-2 rounded-2xl bg-success-soft px-4 py-3 font-extrabold text-success"><Check size={18} /> Boss defeated{m.bossBest != null ? ` · ${Math.round(m.bossBest * 100)}%` : ""}</span>
                ) : m.bossStatus === "READY" || learned ? (
                  <form action={bossAction.bind(null, topic.id, m.id)}><button className="btn btn-primary"><Swords size={18} /> Boss battle{m.bossBest != null ? ` · best ${Math.round(m.bossBest * 100)}%` : ""}</button></form>
                ) : (
                  <span className="inline-flex items-center gap-2 rounded-2xl bg-card2 px-4 py-3 text-sm font-bold text-muted"><Lock size={16} /> Boss battle unlocks when every concept here is planted</span>
                )}
              </li>
            </ol>
          </section>
        );
      })}
    </div>
  );
}
