import type { Topic, User } from "@prisma/client";
import { db, j } from "../db";
import { nowFor, todayFor } from "../clock";
import { progressOf, healthOf, targetFor, inScope } from "./plan";
import { addDays, localDate } from "@/lib/dates";

export type TaskView = { id: string; type: string; status: string; estMinutes: number; title: string; subtitle: string; conceptIds: string[]; milestoneId: string | null; partLabel: string | null };

export async function tasksFor(topic: Topic, date: string): Promise<TaskView[]> {
  const [tasks, concepts, milestones] = await Promise.all([
    db.planTask.findMany({ where: { topicId: topic.id, date }, orderBy: { ordinal: "asc" } }),
    db.concept.findMany({ where: { topicId: topic.id }, select: { id: true, name: true, summary: true } }),
    db.milestone.findMany({ where: { topicId: topic.id } }),
  ]);
  const cById = new Map(concepts.map((c) => [c.id, c]));
  const mById = new Map(milestones.map((m) => [m.id, m]));
  return tasks.map((t) => {
    const ids = j<string[]>(t.conceptIdsJson, []);
    const first = cById.get(ids[0]);
    const names = ids.map((id) => cById.get(id)?.name).filter(Boolean) as string[];
    const title = t.type === "REVIEW" ? `Water ${ids.length} ${ids.length === 1 ? "plant" : "plants"}` : t.type === "MILESTONE_TEST" ? `Boss battle: ${mById.get(t.milestoneId ?? "")?.title ?? ""}` : t.type === "RELEARN" ? `Refresher: ${first?.name ?? ""}` : (first?.name ?? "Learn");
    const subtitle = t.type === "REVIEW" ? names.slice(0, 3).join(" · ") + (names.length > 3 ? ` +${names.length - 3}` : "") : t.type === "MILESTONE_TEST" ? "Mixed questions from the whole milestone" : (first?.summary ?? "");
    return { id: t.id, type: t.type, status: t.status, estMinutes: t.estMinutes, title, subtitle, conceptIds: ids, milestoneId: t.milestoneId, partLabel: t.partLabel };
  });
}

export async function topicCard(topic: Topic, user: User) {
  const today = todayFor(user);
  const now = nowFor(user);
  const concepts = await db.concept.findMany({ where: { topicId: topic.id } });
  const p = progressOf(topic, concepts);
  const tasks = topic.status === "ACTIVE" || topic.status === "COMPLETED" ? await tasksFor(topic, today) : [];
  const pending = tasks.filter((t) => t.status === "PENDING" || t.status === "IN_PROGRESS");
  const thirsty = concepts.filter((c) => inScope(topic, c)).filter((c) => {
    const h = healthOf(c, now);
    return h != null && h < 0.82;
  }).length;
  const next = pending.length ? null : await db.planTask.findFirst({ where: { topicId: topic.id, date: { gt: today }, status: "PENDING" }, orderBy: [{ date: "asc" }, { ordinal: "asc" }] });
  return { topic, progress: p, tasks, pending, pendingMinutes: pending.reduce((s, t) => s + t.estMinutes, 0), doneToday: tasks.filter((t) => t.status === "DONE").length, thirsty, nextDate: next?.date ?? null, counts: j<{ concepts?: number; questions?: number; chapters?: number }>(topic.ingestCountsJson, {}) };
}

export async function weekStrip(user: User) {
  const today = todayFor(user);
  const from = addDays(today, -6);
  const rows = await db.dayActivity.findMany({ where: { userId: user.id, date: { gte: from, lte: today } } });
  const frozen = new Set(j<string[]>(user.freezeUsedDatesJson, []));
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(from, i);
    const r = rows.find((x) => x.date === date);
    return { date, active: (r?.tasksDone ?? 0) > 0, minutes: r?.minutes ?? 0, frozen: frozen.has(date), isToday: date === today };
  });
}

export async function gardenOf(topic: Topic, user: User) {
  const now = nowFor(user);
  const today = todayFor(user);
  const target = targetFor(topic);
  const [concepts, milestones] = await Promise.all([db.concept.findMany({ where: { topicId: topic.id }, orderBy: { ordinal: "asc" } }), db.milestone.findMany({ where: { topicId: topic.id }, orderBy: { ordinal: "asc" } })]);
  return {
    target,
    milestones,
    concepts: concepts.map((c) => ({
      id: c.id, name: c.name, summary: c.summary, milestoneId: c.milestoneId, status: c.status, pKnown: c.pKnown, stability: c.stability, reps: c.reps, lapses: c.lapses, kind: c.kind, difficulty: c.difficulty,
      inScope: inScope(topic, c), prereqIds: j<string[]>(c.prereqIdsJson, []), health: healthOf(c, now), dueDate: c.due && (c.status === "REVIEWING" || c.status === "MASTERED") ? localDate(c.due, user.timezone) : null,
      isDue: !!c.due && (c.status === "REVIEWING" || c.status === "MASTERED") && localDate(c.due, user.timezone) <= today, misconceptions: j<string[]>(c.misconceptionsJson, []), diagnosed: c.diagnosed, estMinutes: c.estMinutes, ordinal: c.ordinal,
    })),
  };
}
