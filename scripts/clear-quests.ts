/**
 * Clean slate that keeps the accounts: removes every quest and all progress, but not the users.
 *
 *   npm run db:clear-quests -- you@example.com     one account
 *   npm run db:clear-quests -- --all               every account
 *
 * Kept: login, name, time zone, reminder settings, push devices, a saved API key, and the AI spend ledger
 * (so free credit already used stays used). Removed: subjects, quests and everything inside them, answers,
 * review history, XP, level, streak, badges, daily quests, notifications and uploaded files.
 */
import { withLocalDb } from "../src/server/local-postgres";
import { db } from "../src/server/db";
import { deleteObjects } from "../src/server/storage";

async function main() {
  const stopDb = await withLocalDb();
  try {
    await clear();
  } finally {
    await stopDb();
  }
}

async function clear() {
  const arg = process.argv[2];
  if (!arg) throw new Error("Say whose quests to clear: an email address, or --all for every account.");
  const users = await db.user.findMany({ where: arg === "--all" ? {} : { email: arg.toLowerCase() } });
  if (!users.length) throw new Error(arg === "--all" ? "There are no accounts." : `No account with the email ${arg}.`);
  for (const u of users) {
    const topics = await db.topic.findMany({ where: { userId: u.id }, select: { id: true, sourceKey: true } });
    const ids = topics.map((t) => t.id);
    await deleteObjects(topics.map((t) => t.sourceKey));
    await db.$transaction([
      db.attempt.deleteMany({ where: { userId: u.id } }),
      db.reviewLog.deleteMany({ where: { topicId: { in: ids } } }),
      db.topic.deleteMany({ where: { userId: u.id } }), // concepts, questions, plans, sessions and notes go with it
      db.subject.deleteMany({ where: { userId: u.id } }),
      db.notification.deleteMany({ where: { userId: u.id } }),
      db.sendTimeStat.deleteMany({ where: { userId: u.id } }),
      db.xpEvent.deleteMany({ where: { userId: u.id } }),
      db.userBadge.deleteMany({ where: { userId: u.id } }),
      db.dailyQuest.deleteMany({ where: { userId: u.id } }),
      db.dayActivity.deleteMany({ where: { userId: u.id } }),
      db.user.update({ where: { id: u.id }, data: { xp: 0, currentStreak: 0, longestStreak: 0, streakFreezes: 0, lastActiveDate: null, lastRolloverDate: null, freezeUsedDatesJson: "[]", timeOffsetMin: 0 } }),
    ]);
    console.log(`${u.email}: removed ${ids.length} ${ids.length === 1 ? "quest" : "quests"} and all progress. The account is kept.`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => db.$disconnect());
