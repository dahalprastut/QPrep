"use client";
// Tiny sound + haptic + confetti helpers. All optional and safe to call anywhere on the client.
let ctx: AudioContext | null = null;
function tone(freq: number, start: number, dur: number, type: OscillatorType = "sine", gain = 0.06) {
  try {
    ctx = ctx ?? new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, ctx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    o.connect(g).connect(ctx.destination);
    o.start(ctx.currentTime + start);
    o.stop(ctx.currentTime + start + dur);
  } catch {}
}
export function sfx(kind: "correct" | "wrong" | "win" | "tap", enabled = true) {
  if (!enabled || typeof window === "undefined") return;
  if (kind === "correct") { tone(660, 0, 0.12); tone(880, 0.09, 0.18); }
  else if (kind === "wrong") tone(196, 0, 0.22, "triangle", 0.07);
  else if (kind === "tap") tone(520, 0, 0.05, "sine", 0.03);
  else [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.25));
  try { navigator.vibrate?.(kind === "wrong" ? [30, 40, 30] : kind === "win" ? [20, 30, 20, 30, 60] : 15); } catch {}
}
export async function confetti(big = false) {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = (await import("canvas-confetti")).default;
  const colors = ["#7c5cff", "#0fb5a3", "#f08a12", "#ffd45c", "#e2508f"];
  c({ particleCount: big ? 160 : 70, spread: big ? 100 : 70, origin: { y: 0.65 }, colors });
  if (big) setTimeout(() => c({ particleCount: 90, spread: 120, origin: { y: 0.5 }, colors }), 350);
}
