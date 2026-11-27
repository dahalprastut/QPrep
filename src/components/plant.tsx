/** A plant in the Memory Garden. Growth stage = how well established the memory is; health = how likely you are to recall it right now. */
export const HUES = ["#7c5cff", "#0fb5a3", "#f08a12", "#e2508f", "#2f8fe8", "#8fb82f", "#d9552f", "#9b59d0"];

export function plantStage(c: { status: string; stability?: number | null }, target: number): number {
  if (c.status === "MASTERED") return 3;
  if (c.status === "REVIEWING") return (c.stability ?? 0) >= target * 0.5 ? 2 : 1;
  return 0;
}
export function healthLabel(h: number | null): { label: string; tone: string } {
  if (h == null) return { label: "Not planted yet", tone: "text-muted" };
  if (h >= 0.9) return { label: "Thriving", tone: "text-success" };
  if (h >= 0.82) return { label: "Healthy", tone: "text-success" };
  if (h >= 0.72) return { label: "Thirsty", tone: "text-streak" };
  return { label: "Wilting", tone: "text-danger" };
}

export function Plant({ stage, health, hue = HUES[0], size = 72, animate = true }: { stage: number; health: number | null; hue?: string; size?: number; animate?: boolean }) {
  const h = health ?? 1;
  const leaf = h >= 0.9 ? "#2fb46a" : h >= 0.82 ? "#5fb955" : h >= 0.72 ? "#a9b24a" : "#b9955a";
  const droop = h >= 0.9 ? 0 : h >= 0.82 ? 6 : h >= 0.72 ? 18 : 34;
  const heights = [16, 26, 36, 40];
  const top = 62 - heights[stage];
  const pairs = [1, 2, 3, 3][stage];
  const locked = health == null && stage === 0;
  return (
    <svg width={size} height={size} viewBox="0 0 80 80" aria-hidden className={animate && h >= 0.82 && !locked ? "anim-sway" : ""}>
      <ellipse cx="40" cy="74" rx="20" ry="3.5" fill="rgba(0,0,0,.08)" />
      {!locked && (
        <g>
          <path d={`M40 62 C ${40 + droop / 6} ${62 - heights[stage] / 2}, ${40 + droop / 4} ${top + 6}, ${40 + droop / 5} ${top}`} stroke={leaf} strokeWidth="3" fill="none" strokeLinecap="round" />
          {Array.from({ length: pairs }).map((_, i) => {
            const y = 58 - ((i + 1) * heights[stage]) / (pairs + 0.6);
            const s = 9 + stage * 1.6 - i * 1.2;
            return (
              <g key={i}>
                <path d={`M40 ${y} q ${-s} ${-s * 0.9} ${-s * 1.5} ${-s * 0.1} q ${s * 0.8} ${s * 0.6} ${s * 1.5} ${s * 0.1}Z`} fill={leaf} transform={`rotate(${-droop} 40 ${y})`} />
                <path d={`M40 ${y} q ${s} ${-s * 0.9} ${s * 1.5} ${-s * 0.1} q ${-s * 0.8} ${s * 0.6} ${-s * 1.5} ${s * 0.1}Z`} fill={leaf} opacity=".88" transform={`rotate(${droop} 40 ${y})`} />
              </g>
            );
          })}
          {stage === 3 &&
            [[-11, 4, 6], [10, 0, 7], [0, -8, 8]].map(([dx, dy, r], i) => (
              <g key={i} transform={`translate(${40 + dx + droop / 5} ${top + dy + (h < 0.82 ? 4 : 0)})`} opacity={h < 0.72 ? 0.55 : 1}>
                {[0, 72, 144, 216, 288].map((a) => (
                  <ellipse key={a} cx="0" cy={-r * 0.62} rx={r * 0.42} ry={r * 0.6} fill={hue} transform={`rotate(${a})`} />
                ))}
                <circle r={r * 0.3} fill="#ffd45c" />
              </g>
            ))}
        </g>
      )}
      <path d="M26 60h28l-3.4 13.5a3 3 0 0 1-2.9 2.3H32.3a3 3 0 0 1-2.9-2.3L26 60Z" fill={locked ? "var(--line)" : "#c9744a"} />
      <rect x="24" y="57" width="32" height="5.5" rx="2.5" fill={locked ? "var(--line)" : "#b5623b"} />
      {!locked && <ellipse cx="40" cy="60" rx="11" ry="1.6" fill="#5a3a26" opacity=".55" />}
      {health != null && h < 0.82 && (
        <path d="M63 14c3.4 4.2 5 6.9 5 9.2a5 5 0 0 1-10 0c0-2.3 1.6-5 5-9.2Z" fill="#4aa8ff" stroke="#fff" strokeWidth="1.2" />
      )}
    </svg>
  );
}
