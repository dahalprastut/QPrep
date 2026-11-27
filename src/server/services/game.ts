import type { User } from "@prisma/client";
import { db } from "../db";
import { nowFor, todayFor } from "../clock";
import { XP, levelInfo, streakOnActivity, BADGES } from "../engine/gamification";
import { diffDays } from "@/lib/dates";

export async function awardXp(user: Pick<User, "id" | "timezone" | "timeOffsetMin">, topicId: string | null, amount: number, reason: string) {
  if (amount <= 0) return;
  const now = nowFor(user);
  const today = todayFor(user);
  await db.$transaction([
    db.xpEvent.create({ data: { userId: user.id, topicId, amount, reason, createdAt: now } }),
    db.user.update({ where: { id: user.id }, data: { xp: { increment: amount } } }),
    db.dayActivity.upsert({ where: { userId_date: { userId: user.id, date: today } }, create: { userId: user.id, date: today, xp: amount }, update: { xp: { increment: amount } } }),
  ]);
}

export async function grantBadge(user: Pick<User, "id" | "timezone" | "timeOffsetMin">, key: string): Promise<boolean> {
  if (!BADGES.some((b) => b.key === key)) return false;
  const exists = await db.userBadge.findUnique({ where: { userId_badgeKey: { userId: user.id, badgeKey: key } } });
  if (exists) return false;
  await db.userBadge.create({ data: { userId: user.id, badgeKey: key, awardedAt: nowFor(user) } });
  return true;
}

export async function bumpQuest(user: Pick<User, "id" | "timezone" | "timeOffsetMin">, key: string, n: number): Promise<string[]> {
  if (n <= 0) return [];
  const today = todayFor(user);
  const q = await db.dailyQuest.findUnique({ where: { userId_date_key: { userId: user.id, date: today, key } } });
  if (!q || q.done) return [];
  const progress = Math.min(q.target, q.progress + n);
  const done = progress >= q.target;
  await db.dailyQuest.update({ where: { id: q.id }, data: { progress, done } });
  if (done) {
    await awardXp(user, null, q.xpReward, "QUEST");
    return [q.label];
  }
  return [];
}

export type ActivityResult = { streak: number; extended: boolean; earnedFreeze: boolean; comeback: boolean; questsDone: string[]; badges: string[] };

/** Record finished work: day totals, streak, quests, and any badges that follow from them. */
export async function recordActivity(userIn: User, d: { minutes?: number; tasksDone?: number; reviews?: number; correct?: number; answered?: number }): Promise<ActivityResult> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userIn.id } });
  const today = todayFor(user);
  await db.dayActivity.upsert({
    where: { userId_date: { userId: user.id, date: today } },
    create: { userId: user.id, date: today, minutes: d.minutes ?? 0, tasksDone: d.tasksDone ?? 0, reviews: d.reviews ?? 0, correct: d.correct ?? 0, answered: d.answered ?? 0 },
    update: { minutes: { increment: d.minutes ?? 0 }, tasksDone: { increment: d.tasksDone ?? 0 }, reviews: { increment: d.reviews ?? 0 }, correct: { increment: d.correct ?? 0 }, answered: { increment: d.answered ?? 0 } },
  });
  const res: ActivityResult = { streak: user.currentStreak, extended: false, earnedFreeze: false, comeback: false, questsDone: [], badges: [] };
  if ((d.tasksDone ?? 0) > 0 && user.lastActiveDate !== today) {
    const gap = user.lastActiveDate ? diffDays(user.lastActiveDate, today) : 0;
    const s = streakOnActivity(user, today);
    await db.user.update({ where: { id: user.id }, data: { currentStreak: s.currentStreak, longestStreak: s.longestStreak, streakFreezes: s.streakFreezes, lastActiveDate: today } });
    res.streak = s.currentStreak;
    res.extended = true;
    res.earnedFreeze = s.earnedFreeze;
    const missed = gap >= 3 ? await db.planTask.count({ where: { topic: { userId: user.id }, status: "MISSED", date: { gt: user.lastActiveDate!, lt: today } } }) : 0;
    if (gap >= 3 && missed > 0) {
      res.comeback = true;
      await awardXp(user, null, XP.COMEBACK, "COMEBACK");
      if (await grantBadge(user, "comeback-kid")) res.badges.push("comeback-kid");
    }
    for (const [n, key] of [[3, "on-fire-3"], [7, "on-fire-7"], [30, "on-fire-30"]] as const) if (s.currentStreak >= n && (await grantBadge(user, key))) res.badges.push(key);
  }
  res.questsDone.push(...(await bumpQuest(user, "FINISH_TASKS", d.tasksDone ?? 0)));
  res.questsDone.push(...(await bumpQuest(user, "WATER", d.reviews ?? 0)));
  res.questsDone.push(...(await bumpQuest(user, "CORRECT", d.correct ?? 0)));
  res.questsDone.push(...(await bumpQuest(user, "MINUTES", d.minutes ?? 0)));
  if ((d.reviews ?? 0) > 0) {
    const total = (await db.dayActivity.aggregate({ where: { userId: user.id }, _sum: { reviews: true } }))._sum.reviews ?? 0;
    if (total >= 25 && (await grantBadge(user, "gardener"))) res.badges.push("gardener");
    if (total >= 100 && (await grantBadge(user, "green-thumb"))) res.badges.push("green-thumb");
  }
  const fresh = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  if (levelInfo(fresh.xp).level >= 5 && (await grantBadge(user, "level-5"))) res.badges.push("level-5");
  return res;
}
