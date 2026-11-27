import Link from "next/link";
import type { Topic } from "@prisma/client";
import { Droplets } from "lucide-react";
import type { gardenOf } from "@/server/services/views";
import { waterAction } from "@/app/actions";
import { Plant, HUES, plantStage, healthLabel } from "@/components/plant";
import { relativeDay } from "@/lib/dates";

type Garden = Awaited<ReturnType<typeof gardenOf>>;

export function GardenTab({ topic, garden, today }: { topic: Topic; garden: Garden; today: string }) {
  const planted = garden.concepts.filter((c) => c.health != null);
  const thirsty = planted.filter((c) => c.health! < 0.82);
  const avg = planted.length ? Math.round((planted.reduce((s, c) => s + c.health!, 0) / planted.length) * 100) : null;
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="display text-lg font-semibold">Memory Garden</h2>
          <p className="text-sm text-muted">
            {planted.length ? `${planted.length} planted · average memory strength ${avg}%.` : "Nothing planted yet — learn your first concept and it will sprout here."} Plants droop as a memory fades; a short quiz waters them.
          </p>
        </div>
        {thirsty.length > 0 && (
          <form action={waterAction.bind(null, topic.id, thirsty.sort((a, b) => a.health! - b.health!).map((c) => c.id))}>
            <button className="btn btn-accent"><Droplets size={16} /> Water {thirsty.length} thirsty</button>
          </form>
        )}
      </div>
      {garden.milestones.map((m, mi) => {
        const cs = garden.concepts.filter((c) => c.milestoneId === m.id);
        return (
          <section key={m.id} className="card p-4">
            <h3 className="text-sm font-extrabold" style={{ color: HUES[mi % HUES.length] }}>{m.title}</h3>
            <div className="mt-2 grid grid-cols-3 gap-2 rounded-2xl p-2 sm:grid-cols-4 md:grid-cols-6" style={{ background: "linear-gradient(180deg, transparent 55%, color-mix(in srgb, #8b5a2b 14%, transparent) 55%)" }}>
              {cs.map((c) => {
                const hl = healthLabel(c.health);
                return (
                  <Link key={c.id} href={`/app/topics/${topic.id}?tab=garden&c=${c.id}`} scroll={false} className={`flex flex-col items-center rounded-2xl p-1.5 text-center transition hover:bg-card2 ${!c.inScope ? "opacity-40" : ""}`}>
                    <Plant stage={plantStage(c, garden.target)} health={c.health} hue={HUES[mi % HUES.length]} size={76} />
                    <span className="line-clamp-2 text-xs font-bold leading-tight">{c.name}</span>
                    <span className={`text-[11px] font-bold ${hl.tone}`}>{c.health != null ? `${Math.round(c.health * 100)}% · ${hl.label}` : c.status === "LOCKED" ? "Locked" : "Not planted"}</span>
                    {c.dueDate && <span className="text-[10px] text-muted">{c.dueDate <= today ? "water today" : `water ${relativeDay(c.dueDate, today)}`}</span>}
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
      <div className="card flex flex-wrap items-center justify-center gap-x-5 gap-y-2 p-3 text-xs text-muted">
        <span>🌱 seedling = just learned</span><span>🌿 sapling = a few reviews in</span><span>🌳 tree = memory lasting weeks</span><span>🌸 flowers = mastered</span><span>💧 = needs water</span>
      </div>
    </div>
  );
}
