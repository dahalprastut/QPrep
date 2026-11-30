import { useId, type ReactNode } from "react";

export function Ring({ pct, size = 64, stroke = 7, children, color = "var(--primary)" }: { pct: number; size?: number; stroke?: number; children?: ReactNode; color?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.min(100, Math.max(0, pct));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${Math.round(p)}% complete`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)} style={{ transition: "stroke-dashoffset .8s ease" }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

export function Bar({ pct, color = "var(--primary)", height = 10, className = "", label }: { pct: number; color?: string; height?: number; className?: string; label?: string }) {
  return (
    <div className={`w-full overflow-hidden rounded-full bg-line ${className}`} style={{ height }} role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color, transition: "width .6s ease" }} />
    </div>
  );
}

const FEAS: Record<string, { label: string; cls: string }> = {
  ON_TRACK: { label: "On track", cls: "bg-success-soft text-success" },
  TIGHT: { label: "Tight but doable", cls: "bg-gold-soft text-gold" },
  AT_RISK: { label: "At risk", cls: "bg-streak-soft text-streak" },
  INFEASIBLE: { label: "Needs a change", cls: "bg-danger-soft text-danger" },
};
export function FeasibilityChip({ value }: { value: string | null | undefined }) {
  const f = FEAS[value ?? ""] ?? null;
  if (!f) return null;
  return <span className={`chip ${f.cls}`}>{f.label}</span>;
}

/**
 * The Q lockup from the Q design system: the gradient Q mark followed by "Prep" in the wordmark style,
 * so it reads as one word. `size` is the name's font size; the mark is as tall, its ring on the baseline
 * and the diamond dropping below like a descender. The SVG is copied from designSystem/Q/assets/Logos/q-mark.svg.
 */
export function Logo({ size = 28, name = "Prep" }: { size?: number; name?: string }) {
  const id = `qg${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <span role="img" aria-label={`Q${name}`} className="inline-flex items-baseline text-ink" style={{ gap: size * 0.06 }}>
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="block flex-none relative" style={{ top: size * 0.14 }}>
        <defs>
          <linearGradient id={id} x1="8" y1="8" x2="58" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#7432E8" />
            <stop offset="1" stopColor="#F0379B" />
          </linearGradient>
        </defs>
        <path d="M35.85 49.13A20 20 0 1 1 49.13 35.85" fill="none" stroke={`url(#${id})`} strokeWidth="10" />
        <rect x="42.5" y="42.5" width="13" height="13" rx="1.5" transform="rotate(45 49 49)" fill={`url(#${id})`} />
      </svg>
      <span aria-hidden style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: size, lineHeight: 1, letterSpacing: "-0.01em" }}>{name}</span>
    </span>
  );
}

export function Empty({ emoji, title, children }: { emoji: string; title: string; children?: ReactNode }) {
  return (
    <div className="card p-8 text-center">
      <div className="text-5xl mb-3" aria-hidden>{emoji}</div>
      <h3 className="display text-xl font-semibold">{title}</h3>
      {children && <div className="text-muted mt-2 max-w-md mx-auto">{children}</div>}
    </div>
  );
}
