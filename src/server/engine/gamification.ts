import { CFG } from "./config";

export const XP = {
  DIAGNOSTIC: 50,
  CORRECT: 5,
  CALIBRATED_BONUS: 2,
  BOUNCE_BACK: 4,
  REVIEW_TASK: 10,
  LEARN_TASK: 20,
  LEARN_PER_MIN_CAP: 40,
  TUTOR: 15,
  BOSS_PASS: 100,
  BOSS_TRY: 30,
  COMEBACK: 25,
  MASTERED: 15,
  RECALL: 12, // explaining from memory: rewarded for the effort, whatever the score
  RECALL_STRONG: 6,
} as const;

export const xpForLevel = (level: number) => Math.round(150 * Math.pow(Math.max(0, level - 1), 1.6));
export function levelInfo(xp: number) {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  const floor = xpForLevel(level);
  const next = xpForLevel(level + 1);
  const TITLES = ["Curious", "Apprentice", "Explorer", "Scholar", "Sage", "Master", "Polymath"];
  const title = TITLES[Math.min(TITLES.length - 1, Math.floor((level - 1) / 3))];
  return { level, title, floor, next, into: xp - floor, span: next - floor, pct: Math.round(((xp - floor) / (next - floor)) * 100) };
}

export type StreakState = { currentStreak: number; longestStreak: number; streakFreezes: number; lastActiveDate: string | null };

/** Called on the first completed task of a day. */
export function streakOnActivity(s: StreakState, today: string): StreakState & { earnedFreeze: boolean; extended: boolean } {
  if (s.lastActiveDate === today) return { ...s, earnedFreeze: false, extended: false };
  const currentStreak = s.currentStreak + 1;
  const earnedFreeze = currentStreak % CFG.streak.freezeEvery === 0 && s.streakFreezes < CFG.streak.maxFreezes;
  return {
    currentStreak,
    longestStreak: Math.max(s.longestStreak, currentStreak),
    streakFreezes: s.streakFreezes + (earnedFreeze ? 1 : 0),
    lastActiveDate: today,
    earnedFreeze,
    extended: true,
  };
}

/** Called once for every day that has ended. Rest days are neutral; a freeze protects a missed study day. */
export function streakOnDayEnd(s: StreakState, day: { wasStudyDay: boolean; wasActive: boolean }): StreakState & { usedFreeze: boolean; broke: boolean } {
  if (day.wasActive || !day.wasStudyDay || s.currentStreak === 0) return { ...s, usedFreeze: false, broke: false };
  if (s.streakFreezes > 0) return { ...s, streakFreezes: s.streakFreezes - 1, usedFreeze: true, broke: false };
  return { ...s, currentStreak: 0, usedFreeze: false, broke: true };
}

export type QuestDef = { key: string; label: string; target: number; xpReward: number };

export function generateQuests(day: { tasks: number; reviewConcepts: number; budgetMinutes: number; seed: number }): QuestDef[] {
  const q: QuestDef[] = [];
  if (day.tasks > 0) q.push({ key: "FINISH_TASKS", label: `Complete today's quest (${day.tasks} ${day.tasks === 1 ? "task" : "tasks"})`, target: day.tasks, xpReward: 30 });
  if (day.reviewConcepts >= 2) q.push({ key: "WATER", label: `Water ${Math.min(day.reviewConcepts, 5)} plants in your garden`, target: Math.min(day.reviewConcepts, 5), xpReward: 20 });
  q.push({ key: "CORRECT", label: "Get 5 answers right", target: 5, xpReward: 20 });
  const extras: QuestDef[] = [
    { key: "MINUTES", label: `Study for ${Math.max(5, Math.round((day.budgetMinutes * 0.8) / 5) * 5)} minutes`, target: Math.max(5, Math.round((day.budgetMinutes * 0.8) / 5) * 5), xpReward: 20 },
    { key: "TUTOR", label: "Have a chat with the AI tutor", target: 1, xpReward: 15 },
    { key: "NOTE", label: "Write a note about something you learned", target: 1, xpReward: 15 },
    { key: "RECALL", label: "Explain one idea from memory", target: 1, xpReward: 20 },
  ];
  let i = day.seed % extras.length;
  while (q.length < 3) q.push(extras[i++ % extras.length]);
  return q.slice(0, 3);
}

export type Badge = { key: string; name: string; desc: string; emoji: string };
export const BADGES: Badge[] = [
  { key: "first-steps", name: "First Steps", desc: "Finished your first skill check", emoji: "🧭" },
  { key: "first-lesson", name: "Seed Planted", desc: "Learned your first concept", emoji: "🌱" },
  { key: "on-fire-3", name: "Warming Up", desc: "3-day streak", emoji: "🔥" },
  { key: "on-fire-7", name: "On Fire", desc: "7-day streak", emoji: "🔥" },
  { key: "on-fire-30", name: "Unstoppable", desc: "30-day streak", emoji: "🌋" },
  { key: "gardener", name: "Gardener", desc: "Watered 25 plants (reviews)", emoji: "🪴" },
  { key: "green-thumb", name: "Green Thumb", desc: "Watered 100 plants", emoji: "🌳" },
  { key: "misconception-slayer", name: "Misconception Slayer", desc: "Fixed something you were sure about but had wrong", emoji: "🗡️" },
  { key: "bounce-back", name: "Bounce Back", desc: "Got it right straight after getting it wrong", emoji: "🏀" },
  { key: "boss-slayer", name: "Boss Slayer", desc: "Won your first boss battle", emoji: "⚔️" },
  { key: "untouchable", name: "Untouchable", desc: "Perfect score in a boss battle", emoji: "🛡️" },
  { key: "comeback-kid", name: "Comeback Kid", desc: "Came back after a break", emoji: "🪃" },
  { key: "first-recall", name: "Out Loud", desc: "Explained a concept from memory", emoji: "🗣️" },
  { key: "teacher", name: "The Teacher", desc: "Explained 10 concepts from memory", emoji: "🎓" },
  { key: "slept-on-it", name: "Slept On It", desc: "Did 5 next-day recalls on the day they were due", emoji: "🌙" },
  { key: "deep-diver", name: "Deep Diver", desc: "Finished 3 tutor sessions", emoji: "🤿" },
  { key: "honest-reporter", name: "Honest Reporter", desc: "Filed 10 study reports", emoji: "📝" },
  { key: "first-mastery", name: "In Bloom", desc: "Mastered your first concept", emoji: "🌸" },
  { key: "topic-master", name: "Topic Master", desc: "Reached 100% on a topic", emoji: "🏆" },
  { key: "level-5", name: "Rising Scholar", desc: "Reached level 5", emoji: "⭐" },
];
export const badgeByKey = (k: string) => BADGES.find((b) => b.key === k);

/** Thompson sampling over time-of-day slots: learn when this person actually responds to nudges. */
export function pickSlot(stats: { slot: number; alpha: number; beta: number }[], rand: () => number, allowed: number[]): number {
  let best = allowed[0] ?? 3;
  let bestV = -1;
  for (const slot of allowed) {
    const s = stats.find((x) => x.slot === slot) ?? { alpha: 1, beta: 1 };
    const v = sampleBeta(s.alpha, s.beta, rand);
    if (v > bestV) {
      bestV = v;
      best = slot;
    }
  }
  return best;
}
function sampleBeta(a: number, b: number, rand: () => number): number {
  const g = (k: number) => {
    // Marsaglia-Tsang gamma sampler (k >= 1 here because priors start at 1)
    const d = k - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x: number, v: number;
      do {
        const u1 = Math.max(1e-9, rand());
        const u2 = rand();
        x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        v = 1 + c * x;
      } while (v <= 0);
      v = v * v * v;
      const u = Math.max(1e-9, rand());
      if (Math.log(u) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
    }
  };
  const x = g(Math.max(1, a));
  const y = g(Math.max(1, b));
  return x / (x + y);
}
export function seededRandom(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
