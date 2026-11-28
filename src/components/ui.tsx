import type { ReactNode } from "react";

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

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 font-bold">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="9" fill="var(--primary)" />
        <path d="M16 24V13" stroke="var(--on-primary)" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M16 15c0-4 3-6 7-6 0 4-3 6-7 6Z" fill="var(--on-primary)" />
        <path d="M16 18c0-3-2.4-4.6-5.6-4.6 0 3 2.4 4.6 5.6 4.6Z" fill="var(--on-primary)" opacity=".75" />
      </svg>
      <span className="display text-xl">QPrep</span>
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
