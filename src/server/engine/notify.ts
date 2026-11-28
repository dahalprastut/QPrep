import { CFG } from "./config";

/** Pure notification policy: given the situation right now, which (single) nudge — if any — should go out? */
export type NotifyTopic = {
  id: string;
  title: string;
  emoji: string;
  preferredStartMin: number;
  pendingTasks: number;
  pendingReviewConcepts: number;
  pendingMinutes: number;
  nextConceptName: string | null;
  missedStudyDays: number; // consecutive study days with nothing done
  day1Reviews?: number; // concepts learned yesterday whose first recall is due today
  day1Name?: string | null;
  daysToDeadline?: number | null;
};
export type NotifyInput = {
  nowMin: number; // local minutes since midnight
  today: string;
  dayIndex: number; // days since epoch, for cooldown buckets
  quietStartMin: number;
  quietEndMin: number;
  maxPerDay: number;
  sentToday: { type: string; topicId: string | null; minutesAgo: number }[];
  minutesSinceLastActivity: number | null;
  activeToday: boolean;
  streak: number;
  backoff: boolean; // recent nudges were ignored: send fewer
  casualSlot: number;
  topics: NotifyTopic[];
};
export type NotifyOut = { type: string; topicId: string | null; title: string; body: string; url: string; dedupeKey: string; slot: number | null };

export function inQuietHours(nowMin: number, start: number, end: number): boolean {
  return start > end ? nowMin >= start || nowMin < end : nowMin >= start && nowMin < end;
}
export function slotOf(nowMin: number): number | null {
  const i = CFG.notify.slots.findIndex(([a, b]) => nowMin >= a && nowMin < b);
  return i === -1 ? null : i;
}

export function decide(i: NotifyInput): NotifyOut | null {
  if (inQuietHours(i.nowMin, i.quietStartMin, i.quietEndMin)) return null;
  if (i.sentToday.length >= i.maxPerDay) return null;
  if (i.sentToday.some((s) => s.minutesAgo < CFG.notify.minGapMin)) return null;
  if (i.minutesSinceLastActivity != null && i.minutesSinceLastActivity < 60) return null;
  const pending = i.topics.filter((t) => t.pendingTasks > 0);
  if (!pending.length) return null;
  const sent = (type: string, topicId?: string) => i.sentToday.some((s) => s.type === type && (!topicId || s.topicId === topicId));
  const slot = slotOf(i.nowMin);

  // Welcome back (no guilt), at most once every 3 days.
  const away = pending.find((t) => t.missedStudyDays >= 2 && i.nowMin >= t.preferredStartMin);
  if (away && !sent("COMEBACK")) {
    return {
      type: "COMEBACK",
      topicId: away.id,
      title: `${away.emoji} Welcome back anytime`,
      body: `Your ${away.title} plan already adjusted itself. Start with just one question?`,
      url: `/app/topics/${away.id}`,
      dedupeKey: `COMEBACK:${away.id}:${Math.floor(i.dayIndex / 3)}`,
      slot,
    };
  }

  // Daily plan at the time the learner said they like to study.
  const ready = pending.filter((t) => t.missedStudyDays < 2 && i.nowMin >= t.preferredStartMin && i.nowMin < t.preferredStartMin + 240 && !sent("DAILY_PLAN", t.id));
  if (ready.length && !sent("DAILY_PLAN")) {
    // The first recall after a night's sleep, and the last recall before a test, are the two reviews that matter
    // most: when one is due it leads the message.
    const exam = ready.find((t) => t.daysToDeadline != null && t.daysToDeadline > 0 && t.daysToDeadline <= 3 && t.pendingReviewConcepts > 0);
    const day1 = ready.find((t) => (t.day1Reviews ?? 0) > 0);
    if (exam) {
      return {
        type: "DAILY_PLAN",
        topicId: exam.id,
        title: `🎯 ${exam.daysToDeadline} ${exam.daysToDeadline === 1 ? "day" : "days"} to go: final recall for ${exam.title}`,
        body: `Recall ${exam.pendingReviewConcepts} ${exam.pendingReviewConcepts === 1 ? "idea" : "ideas"} from memory once more (about ${exam.pendingMinutes} min), then sleep on it. A rested recall beats a late-night cram.`,
        url: `/app/topics/${exam.id}`,
        dedupeKey: `DAILY_PLAN:${exam.id}:${i.today}`,
        slot,
      };
    }
    if (day1) {
      const n = day1.day1Reviews!;
      return {
        type: "DAILY_PLAN",
        topicId: day1.id,
        title: `🌙 Slept on it? Recall ${n === 1 && day1.day1Name ? day1.day1Name : `yesterday's ${n} ideas`}`,
        body: `You learned ${n === 1 ? "it" : "them"} yesterday. Memory fades fastest in the first day, so today's recall is the one that counts most · about ${day1.pendingMinutes} min in ${day1.title}.`,
        url: `/app/topics/${day1.id}`,
        dedupeKey: `DAILY_PLAN:${day1.id}:${i.today}`,
        slot,
      };
    }
    const t = ready[0];
    const multi = ready.length > 1;
    const parts = [t.pendingReviewConcepts ? `${t.pendingReviewConcepts} quick ${t.pendingReviewConcepts === 1 ? "review" : "reviews"}` : null, t.nextConceptName].filter(Boolean).join(" + ");
    return {
      type: "DAILY_PLAN",
      topicId: multi ? null : t.id,
      title: multi ? `☀️ ${ready.length} quests are ready` : `☀️ Today's ${t.title} quest`,
      body: multi ? ready.map((x) => `${x.emoji} ${x.title} (~${x.pendingMinutes} min)`).join(" · ") : `${parts || "A short session"} · about ${t.pendingMinutes} min.`,
      url: multi ? "/app" : `/app/topics/${t.id}`,
      dedupeKey: `DAILY_PLAN:${multi ? "all" : t.id}:${i.today}`,
      slot,
    };
  }

  // Streak protection in the evening.
  const untilQuiet = (i.quietStartMin - i.nowMin + 1440) % 1440;
  if (i.streak >= 2 && !i.activeToday && untilQuiet <= 150 && !sent("STREAK_RISK")) {
    return {
      type: "STREAK_RISK",
      topicId: pending[0].id,
      title: `🔥 Keep your ${i.streak}-day streak alive`,
      body: "One 2-minute review is all it takes.",
      url: `/app/topics/${pending[0].id}`,
      dedupeKey: `STREAK_RISK:${i.today}`,
      slot,
    };
  }

  // Reviews still waiting a few hours after the daily plan went out.
  const waiting = pending.find((t) => t.pendingReviewConcepts > 0);
  const daily = i.sentToday.find((s) => s.type === "DAILY_PLAN");
  if (waiting && daily && daily.minutesAgo >= 240 && !sent("REVIEW_DUE")) {
    return {
      type: "REVIEW_DUE",
      topicId: waiting.id,
      title: (waiting.day1Reviews ?? 0) > 0 ? "🌱 Yesterday's lesson is fading" : "🌱 Your garden is thirsty",
      body: `${waiting.pendingReviewConcepts} ${waiting.pendingReviewConcepts === 1 ? "idea needs" : "ideas need"} watering in ${waiting.title} — about ${Math.max(1, Math.ceil(waiting.pendingReviewConcepts * 1.5))} minutes.`,
      url: `/app/topics/${waiting.id}`,
      dedupeKey: `REVIEW_DUE:${waiting.id}:${i.today}`,
      slot,
    };
  }

  // A casual nudge at the time of day this learner tends to respond.
  if (!i.backoff && slot === i.casualSlot && !sent("CASUAL_NUDGE") && !daily) {
    const t = pending[0];
    return {
      type: "CASUAL_NUDGE",
      topicId: t.id,
      title: "Got 5 minutes?",
      body: t.pendingReviewConcepts ? `A quick refresher in ${t.title} keeps it fresh.` : `${t.nextConceptName ?? t.title} is waiting whenever you are.`,
      url: `/app/topics/${t.id}`,
      dedupeKey: `CASUAL_NUDGE:${i.today}`,
      slot,
    };
  }
  return null;
}
