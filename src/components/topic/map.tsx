import Link from "next/link";
import type { Topic } from "@prisma/client";
import type { gardenOf } from "@/server/services/views";
import { HUES } from "@/components/plant";

type Garden = Awaited<ReturnType<typeof gardenOf>>;
const W = 168, H = 54, GX = 56, GY = 18;

/** The prerequisite graph: columns are "how many steps of prior knowledge a concept needs". */
export function MapTab({ topic, garden }: { topic: Topic; garden: Garden }) {
  const byId = new Map(garden.concepts.map((c) => [c.id, c]));
  const depth = new Map<string, number>();
  const d = (id: string, seen = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const c = byId.get(id)!;
    const v = c.prereqIds.filter((p) => byId.has(p)).reduce((m, p) => Math.max(m, d(p, seen) + 1), 0);
    depth.set(id, v);
    return v;
  };
  garden.concepts.forEach((c) => d(c.id));
  const cols: Garden["concepts"][] = [];
  for (const c of garden.concepts) (cols[depth.get(c.id)!] ??= []).push(c);
  const pos = new Map<string, { x: number; y: number }>();
  const rows = Math.max(...cols.map((c) => c.length));
  cols.forEach((col, ci) => col.forEach((c, ri) => pos.set(c.id, { x: 12 + ci * (W + GX), y: 12 + ri * (H + GY) + ((rows - col.length) * (H + GY)) / 2 })));
  const width = 24 + cols.length * (W + GX) - GX;
  const height = 24 + rows * (H + GY) - GY;
  const msIdx = new Map(garden.milestones.map((m, i) => [m.id, i]));
  const fill = (s: string, hue: string) => (s === "MASTERED" ? `color-mix(in srgb, ${hue} 30%, var(--card))` : s === "REVIEWING" ? `color-mix(in srgb, ${hue} 14%, var(--card))` : "var(--card)");
  const icon: Record<string, string> = { LOCKED: "🔒", AVAILABLE: "✨", LEARNING: "📖", REVIEWING: "🌱", MASTERED: "🌸" };
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">How the ideas build on each other. Arrows point from a prerequisite to what it unlocks. Tap a concept for details.</p>
      <div className="card overflow-x-auto p-3">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Prerequisite map of all concepts">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 10 5 0 10z" fill="var(--muted)" /></marker>
          </defs>
          {garden.concepts.flatMap((c) =>
            c.prereqIds.filter((p) => pos.has(p)).map((p) => {
              const a = pos.get(p)!, b = pos.get(c.id)!;
              const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x - 3, y2 = b.y + H / 2;
              const done = ["REVIEWING", "MASTERED"].includes(byId.get(p)!.status);
              return <path key={`${p}-${c.id}`} d={`M${x1} ${y1} C ${x1 + GX / 2} ${y1}, ${x2 - GX / 2} ${y2}, ${x2} ${y2}`} fill="none" stroke={done ? "var(--primary)" : "var(--line)"} strokeWidth="2" markerEnd="url(#arrow)" opacity={done ? 0.8 : 1} />;
            }),
          )}
          {garden.concepts.map((c) => {
            const { x, y } = pos.get(c.id)!;
            const hue = HUES[(msIdx.get(c.milestoneId) ?? 0) % HUES.length];
            return (
              <Link key={c.id} href={`/app/topics/${topic.id}?tab=map&c=${c.id}`} scroll={false} aria-label={`${c.name}: ${c.status.toLowerCase()}`}>
                <g opacity={c.inScope ? 1 : 0.4}>
                  <rect x={x} y={y} width={W} height={H} rx="14" fill={fill(c.status, hue)} stroke={c.status === "LOCKED" ? "var(--line)" : hue} strokeWidth="2" />
                  <rect x={x} y={y + H - 6} width={Math.max(0, (W - 0) * c.pKnown)} height="6" rx="3" fill={hue} opacity=".55" clipPath={`inset(0 round 0 0 14px 14px)`} />
                  <text x={x + 12} y={y + 31} fontSize="16">{icon[c.status]}</text>
                  <foreignObject x={x + 34} y={y + 5} width={W - 40} height={H - 14}>
                    <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.2, height: "100%", display: "flex", alignItems: "center", color: c.status === "LOCKED" ? "var(--muted)" : "var(--ink)", overflow: "hidden" }}>
                      <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{c.name}</span>
                    </div>
                  </foreignObject>
                </g>
              </Link>
            );
          })}
        </svg>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {garden.milestones.map((m, i) => <span key={m.id} className="chip" style={{ color: HUES[i % HUES.length] }}>● {m.title}</span>)}
        <span className="chip">The bar under each box = how well you understand it</span>
      </div>
    </div>
  );
}
