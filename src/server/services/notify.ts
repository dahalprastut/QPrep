import type { User } from "@prisma/client";
import * as webpushNs from "web-push";
// web-push is CommonJS: depending on the bundler the API is on the namespace or on its default export.
const webpush = ((webpushNs as unknown as { default?: typeof webpushNs }).default ?? webpushNs) as typeof webpushNs;
import { db, j } from "../db";
import { nowFor, todayFor, minutesFor } from "../clock";
import { decide, inQuietHours, type NotifyTopic } from "../engine/notify";
import { pickSlot, seededRandom } from "../engine/gamification";
import { CFG } from "../engine/config";
import { addDays, diffDays, localDate } from "@/lib/dates";

const NUDGES = ["DAILY_PLAN", "REVIEW_DUE", "STREAK_RISK", "CASUAL_NUDGE", "COMEBACK"];

export async function vapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const row = await db.setting.findUnique({ where: { key: "vapid" } });
  if (row) return JSON.parse(row.value);
  const keys = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY } : webpush.generateVAPIDKeys();
  await db.setting.upsert({ where: { key: "vapid" }, create: { key: "vapid", value: JSON.stringify(keys) }, update: {} });
  return JSON.parse((await db.setting.findUniqueOrThrow({ where: { key: "vapid" } })).value);
}

export async function sendPush(userId: string, payload: { title: string; body: string; url: string }): Promise<number> {
  const subs = await db.pushSubscription.findMany({ where: { userId } });
  if (!subs.length) return 0;
  const keys = await vapidKeys();
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@qprep.local", keys.publicKey, keys.privateKey);
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
    }
  }
  return sent;
}

/** In-app notification (+ push when the user has subscribed). Safe to call twice: dedupeKey is unique. */
export async function notify(user: User, n: { type: string; topicId: string | null; title: string; body: string; url: string; dedupeKey: string; slot?: number | null }, push = true) {
  try {
    await db.notification.create({ data: { userId: user.id, topicId: n.topicId, type: n.type, title: n.title, body: n.body, url: n.url, dedupeKey: `${user.id}:${n.dedupeKey}`, slot: n.slot ?? null, sentAt: nowFor(user) } });
  } catch {
    return false; // already sent
  }
  if (push && user.pushEnabled) await sendPush(user.id, { title: n.title, body: n.body, url: n.url }).catch(() => 0);
  return true;
}

/** Decide whether a nudge should go out right now for this user, and learn from how past nudges landed. */
export async function tick(user: User): Promise<string | null> {
  const now = nowFor(user);
  const today = todayFor(user);
  const nowMin = minutesFor(user);

  // Outcome tracking: did the learner act within 12 hours of each nudge?
  const open = await db.notification.findMany({ where: { userId: user.id, resolved: false, type: { in: NUDGES } } });
  for (const n of open) {
    const ageH = (now.getTime() - n.sentAt.getTime()) / 3600000;
    const acted = await db.attempt.findFirst({ where: { userId: user.id, createdAt: { gt: n.sentAt, lt: new Date(n.sentAt.getTime() + 12 * 3600000) }, context: { not: "DIAGNOSTIC" } } });
    if (!acted && ageH < 12) continue;
    await db.notification.update({ where: { id: n.id }, data: { resolved: true, actedAt: acted?.createdAt ?? null } });
    if (n.slot != null)
      await db.sendTimeStat.upsert({ where: { userId_slot: { userId: user.id, slot: n.slot } }, create: { userId: user.id, slot: n.slot, alpha: acted ? 2 : 1, beta: acted ? 1 : 2 }, update: acted ? { alpha: { increment: 1 } } : { beta: { increment: 1 } } });
  }
  if (inQuietHours(nowMin, user.quietStartMin, user.quietEndMin)) return null;

  // Completed quests are included: their upkeep reviews still need a nudge.
  const topics = await db.topic.findMany({ where: { userId: user.id, status: { in: ["ACTIVE", "COMPLETED"] } } });
  if (!topics.length) return null;
  const list: NotifyTopic[] = [];
  for (const t of topics) {
    const tasks = await db.planTask.findMany({ where: { topicId: t.id, date: { gte: addDays(today, -7), lte: today } }, orderBy: [{ date: "asc" }, { ordinal: "asc" }] });
    const todays = tasks.filter((x) => x.date === today && (x.status === "PENDING" || x.status === "IN_PROGRESS"));
    let missed = 0;
    for (let i = 1; i <= 7; i++) {
      const d = tasks.filter((x) => x.date === addDays(today, -i));
      if (!d.length) continue;
      if (d.some((x) => x.status === "DONE")) break;
      missed++;
    }
    const learn = todays.find((x) => x.type === "LEARN" || x.type === "RELEARN");
    const name = learn ? (await db.concept.findUnique({ where: { id: j<string[]>(learn.conceptIdsJson, [])[0] } }))?.name ?? null : null;
    // First recalls: concepts learned but never reviewed yet. Forgetting is steepest in the first day.
    const reviewIds = todays.filter((x) => x.type === "REVIEW").flatMap((x) => j<string[]>(x.conceptIdsJson, []));
    const firsts = reviewIds.length ? await db.concept.findMany({ where: { id: { in: reviewIds }, reps: 1, lapses: 0 }, select: { name: true }, orderBy: { ordinal: "asc" } }) : [];
    list.push({ id: t.id, title: t.title, emoji: t.emoji, preferredStartMin: t.preferredStartMin, pendingTasks: todays.length, pendingReviewConcepts: reviewIds.length, pendingMinutes: todays.reduce((s, x) => s + x.estMinutes, 0), nextConceptName: name, missedStudyDays: missed, day1Reviews: firsts.length, day1Name: firsts[0]?.name ?? null, daysToDeadline: t.deadline ? diffDays(today, t.deadline) : null });
  }
  const sent = (await db.notification.findMany({ where: { userId: user.id, type: { in: NUDGES }, sentAt: { gt: new Date(now.getTime() - 36 * 3600000) } } })).filter((n) => localDate(n.sentAt, user.timezone) === today);
  const lastAttempt = await db.attempt.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  const recent = await db.notification.findMany({ where: { userId: user.id, resolved: true, type: { in: NUDGES }, sentAt: { gt: new Date(now.getTime() - 7 * 86400000) } }, orderBy: { sentAt: "desc" }, take: 3 });
  const stats = await db.sendTimeStat.findMany({ where: { userId: user.id } });
  const dayIndex = diffDays("2026-01-01", today);
  const allowed = CFG.notify.slots.map((_, i) => i).filter((i) => !inQuietHours(CFG.notify.slots[i][0], user.quietStartMin, user.quietEndMin));
  const seed = dayIndex * 31 + [...user.id].reduce((s, ch) => s + ch.charCodeAt(0), 0);
  const out = decide({
    nowMin, today, dayIndex, quietStartMin: user.quietStartMin, quietEndMin: user.quietEndMin, maxPerDay: user.maxNotifsPerDay,
    sentToday: sent.map((n) => ({ type: n.type, topicId: n.topicId, minutesAgo: Math.round((now.getTime() - n.sentAt.getTime()) / 60000) })),
    minutesSinceLastActivity: lastAttempt ? Math.round((now.getTime() - lastAttempt.createdAt.getTime()) / 60000) : null,
    activeToday: user.lastActiveDate === today, streak: user.currentStreak,
    backoff: recent.length === 3 && recent.every((n) => !n.actedAt),
    casualSlot: pickSlot(stats, seededRandom(seed), allowed.length ? allowed : [1]),
    topics: list,
  });
  if (!out) return null;
  const ok = await notify(user, out);
  return ok ? out.type : null;
}
