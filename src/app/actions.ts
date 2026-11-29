"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, j } from "@/server/db";
import { createSession, destroySession, hashPassword, verifyPassword, requireUser, requireTopic } from "@/server/auth";
import { nowFor, todayFor, timeTravelEnabled } from "@/server/clock";
import { startDiagnostic, answerDiagnostic, diagnosticView, acceptPlan } from "@/server/services/diagnostic";
import { whatIf, recomputePlan, ensureFresh } from "@/server/services/plan";
import { startTask, submitReport, answerRun, runView, getGuide, createReviewRun, createBossRun, checkRecall, answerRecall } from "@/server/services/learn";
import { startTutor, wrapUpTutor } from "@/server/services/tutor";
import { bumpQuest } from "@/server/services/game";
import { kickIngestion } from "@/server/background";
import { deleteObjects } from "@/server/storage";
import { sendPush, tick, notify } from "@/server/services/notify";
import { budgetFor } from "@/server/engine/planner";
import { aiStatus } from "@/server/llm/gateway";
import { saveOwnKey, setOwnModel, removeOwnKey, type SaveKeyResult } from "@/server/services/ai";
import { OUT_OF_CREDIT, POOL_EMPTY } from "@/lib/ai-providers";
import { addDays } from "@/lib/dates";

type FormState = { error?: string } | undefined;

export async function signupAction(_: FormState, fd: FormData): Promise<FormState> {
  const name = String(fd.get("name") ?? "").trim();
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const timezone = String(fd.get("timezone") ?? "UTC") || "UTC";
  if (!name) return { error: "Please tell us your name." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "That email address doesn't look right." };
  if (password.length < 8) return { error: "Use at least 8 characters for your password." };
  if (await db.user.findUnique({ where: { email } })) return { error: "An account with this email already exists. Try logging in." };
  const user = await db.user.create({ data: { name, email, passwordHash: hashPassword(password), timezone } });
  await createSession(user.id);
  redirect("/app/welcome"); // first stop: connect an AI model with their own key (or skip)
}

export async function loginAction(_: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !verifyPassword(password, user.passwordHash)) return { error: "Email or password is incorrect." };
  const timezone = String(fd.get("timezone") ?? "");
  if (timezone && timezone !== user.timezone) await db.user.update({ where: { id: user.id }, data: { timezone } });
  await createSession(user.id);
  redirect("/app");
}

export async function logoutAction() {
  await destroySession();
  redirect("/");
}

// ── Diagnostic ────────────────────────────────────────────────────────────────
export async function startDiagnosticAction(topicId: string) {
  const { user, topic } = await requireTopic(topicId);
  if (topic.status === "READY_FOR_DIAGNOSTIC" || topic.status === "DIAGNOSING") await startDiagnostic(topic, user);
  redirect(`/app/topics/${topicId}/diagnostic`);
}

export async function answerDiagnosticAction(topicId: string, a: { questionId: string; optionId: string | null; idk: boolean; confidence: number | null; latencyMs: number }) {
  const { user, topic } = await requireTopic(topicId);
  const r = await answerDiagnostic(topic, user, a);
  if (r.done) return { done: true as const, view: null };
  return { done: false as const, view: await diagnosticView(topicId) };
}

export async function estimateAction(topicId: string, o: { dailyMinutes?: number; deadline?: string | null; scope?: string }) {
  const { user, topic } = await requireTopic(topicId);
  return whatIf(topic, user, o);
}

export async function acceptPlanAction(topicId: string, o: { deadline: string | null; dailyMinutes?: number; scope: string }) {
  const { user, topic } = await requireTopic(topicId);
  if (topic.status === "AWAITING_CONFIRMATION") await acceptPlan(topic, user, o);
  redirect(`/app/topics/${topicId}?welcome=1`);
}

// ── Daily loop ────────────────────────────────────────────────────────────────
export async function startTaskAction(topicId: string, taskId: string) {
  const { user, topic } = await requireTopic(topicId);
  const { url } = await startTask(topic, user, taskId);
  redirect(url);
}

export async function submitReportAction(topicId: string, sessionId: string, r: { minutes: number; coveragePct: number; difficulty: number; confidence: number; notes: string; recall?: { text: string; covered: number; total: number } }) {
  const { user, topic } = await requireTopic(topicId);
  return submitReport(topic, user, sessionId, r);
}

/** Feedback on a closed-book explanation of one concept. */
export async function checkRecallAction(topicId: string, conceptId: string, text: string) {
  const { topic } = await requireTopic(topicId);
  return checkRecall(topic, conceptId, String(text ?? "").slice(0, 6000));
}

export async function answerRecallAction(topicId: string, runId: string, a: { conceptId: string; text: string; covered: number; total: number; latencyMs: number }) {
  const { user, topic } = await requireTopic(topicId);
  return answerRecall(topic, user, runId, { ...a, text: String(a.text ?? "").slice(0, 6000) });
}

export async function answerRunAction(topicId: string, runId: string, a: { questionId: string; optionId: string | null; idk: boolean; confidence: number | null; latencyMs: number }) {
  const { user, topic } = await requireTopic(topicId);
  return answerRun(topic, user, runId, a);
}

export async function getRunAction(topicId: string, runId: string) {
  const { topic } = await requireTopic(topicId);
  return runView(topic, runId);
}

export async function guideAction(topicId: string, conceptId: string): Promise<{ markdown?: string; error?: string }> {
  const { topic } = await requireTopic(topicId);
  try {
    return { markdown: await getGuide(topic, conceptId) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The study guide could not be created right now." };
  }
}

/** Water plants: an on-demand review of one concept, or of everything that is due / wilting. */
export async function waterAction(topicId: string, conceptIds: string[]) {
  const { user, topic } = await requireTopic(topicId);
  const run = await createReviewRun(topic, user, conceptIds.slice(0, 12), null);
  redirect(`/app/topics/${topicId}/quiz/${run.id}`);
}

export async function bossAction(topicId: string, milestoneId: string) {
  const { user, topic } = await requireTopic(topicId);
  const ms = await db.milestone.findFirst({ where: { id: milestoneId, topicId } });
  if (!ms || ms.bossStatus === "LOCKED") redirect(`/app/topics/${topicId}?tab=path`);
  const task = await db.planTask.findFirst({ where: { topicId, milestoneId, type: "MILESTONE_TEST", date: todayFor(user), status: { in: ["PENDING", "IN_PROGRESS"] } } });
  if (task) {
    const { url } = await startTask(topic, user, task.id);
    redirect(url);
  }
  const run = await createBossRun(topic, user, milestoneId, null);
  redirect(`/app/topics/${topicId}/quiz/${run.id}`);
}

/** "I have more time today": widen today's budget and unblock anything parked for tomorrow. */
export async function addTimeAction(topicId: string, minutes: number) {
  const { user, topic } = await requireTopic(topicId);
  const today = todayFor(user);
  const blackouts = j<Record<string, number>>(topic.blackoutsJson, {});
  const done = await db.planTask.aggregate({ where: { topicId, date: today, status: "DONE" }, _sum: { estMinutes: true } });
  const base = budgetFor(today, { availability: j<number[]>(topic.availabilityJson, []), blackouts });
  blackouts[today] = Math.max(base, done._sum.estMinutes ?? 0) + Math.min(120, Math.max(5, minutes));
  await db.topic.update({ where: { id: topicId }, data: { blackoutsJson: JSON.stringify(blackouts) } });
  await db.concept.updateMany({ where: { topicId, status: "LEARNING", againStreak: 0 }, data: { lastReview: null } });
  await recomputePlan(topicId);
  revalidatePath(`/app/topics/${topicId}`);
}

// ── Topic settings ────────────────────────────────────────────────────────────
export async function updateTopicAction(topicId: string, o: { title?: string; deadline?: string | null; availability?: number[]; preferredStartMin?: number; scope?: string; tutorStyle?: string; blackouts?: Record<string, number>; emoji?: string }) {
  const { topic } = await requireTopic(topicId);
  await db.topic.update({
    where: { id: topicId },
    data: {
      ...(o.title?.trim() ? { title: o.title.trim().slice(0, 80) } : {}),
      ...(o.deadline !== undefined ? { deadline: o.deadline || null } : {}),
      ...(o.availability?.length === 7 ? { availabilityJson: JSON.stringify(o.availability.map((m) => Math.min(480, Math.max(0, Math.round(m))))) } : {}),
      ...(o.preferredStartMin != null ? { preferredStartMin: o.preferredStartMin } : {}),
      ...(o.scope ? { scope: o.scope } : {}),
      ...(o.tutorStyle ? { tutorStyle: o.tutorStyle } : {}),
      ...(o.blackouts ? { blackoutsJson: JSON.stringify(o.blackouts) } : {}),
      ...(o.emoji ? { emoji: o.emoji } : {}),
    },
  });
  if (topic.status === "ACTIVE" || topic.status === "COMPLETED") await recomputePlan(topicId);
  revalidatePath(`/app/topics/${topicId}`);
}

export async function setTopicStatusAction(topicId: string, status: "PAUSED" | "ACTIVE") {
  const { topic } = await requireTopic(topicId);
  if (status === "PAUSED" && topic.status === "ACTIVE") await db.topic.update({ where: { id: topicId }, data: { status: "PAUSED" } });
  if (status === "ACTIVE" && topic.status === "PAUSED") {
    await db.topic.update({ where: { id: topicId }, data: { status: "ACTIVE" } });
    await recomputePlan(topicId);
  }
  revalidatePath(`/app/topics/${topicId}`);
}

export async function deleteTopicAction(topicId: string) {
  const { topic } = await requireTopic(topicId);
  await db.topic.delete({ where: { id: topicId } });
  await deleteObjects([topic.sourceKey]);
  redirect("/app");
}

export async function retryIngestionAction(topicId: string) {
  const { topic } = await requireTopic(topicId);
  if (topic.status === "FAILED") {
    await db.topic.update({ where: { id: topicId }, data: { status: "INGESTING", ingestStage: "QUEUED", ingestProgress: 0, ingestError: null } });
    kickIngestion(topicId);
  }
  redirect(`/app/topics/${topicId}/building`);
}

/** Starts a queued quest: one part of a book that was split, waiting in its subject. */
export async function startQueuedTopicAction(topicId: string): Promise<{ error: string } | void> {
  const { user, topic } = await requireTopic(topicId);
  if (topic.status !== "QUEUED") redirect(`/app/topics/${topicId}`);
  if (!topic.sourceName) redirect(`/app/topics/new?planned=${topicId}`); // planned only: needs material first
  const ai = await aiStatus(user.id);
  if (ai.mode === "exhausted") return { error: ai.reason === "user" ? OUT_OF_CREDIT : POOL_EMPTY };
  const today = todayFor(user);
  await db.topic.update({ where: { id: topicId }, data: { status: "INGESTING", ingestStage: "QUEUED", ingestProgress: 0, ingestError: null, startDate: today, deadline: addDays(today, 30) } });
  kickIngestion(topicId);
  redirect(`/app/topics/${topicId}/building`);
}

// ── Subjects ──────────────────────────────────────────────────────────────────
export async function renameSubjectAction(subjectId: string, name: string) {
  const user = await requireUser();
  const n = name.trim().slice(0, 60);
  if (n) await db.subject.updateMany({ where: { id: subjectId, userId: user.id }, data: { name: n } });
  revalidatePath("/app");
}
/** Removes the subject heading. Its quests are kept and move to "Other quests". */
export async function deleteSubjectAction(subjectId: string) {
  const user = await requireUser();
  await db.subject.deleteMany({ where: { id: subjectId, userId: user.id } });
  revalidatePath("/app");
}

// ── AI model: bring your own key ──────────────────────────────────────────────
export async function saveAiKeyAction(o: { provider: string; apiKey: string; model?: string }): Promise<SaveKeyResult> {
  const user = await requireUser();
  const r = await saveOwnKey(user.id, o);
  revalidatePath("/app", "layout");
  return r;
}
export async function setAiModelAction(model: string) {
  const user = await requireUser();
  await setOwnModel(user.id, model);
  revalidatePath("/app", "layout");
}
export async function removeAiKeyAction() {
  const user = await requireUser();
  await removeOwnKey(user.id);
  revalidatePath("/app", "layout");
}

// ── Notebook ──────────────────────────────────────────────────────────────────
export async function saveNoteAction(topicId: string, o: { id?: string; conceptId?: string | null; title: string; body: string }) {
  const { user } = await requireTopic(topicId);
  const title = o.title.trim().slice(0, 120) || "Untitled note";
  if (o.id) await db.note.updateMany({ where: { id: o.id, topicId }, data: { title, body: o.body } });
  else {
    await db.note.create({ data: { topicId, conceptId: o.conceptId ?? null, kind: "USER_NOTE", title, body: o.body, createdAt: nowFor(user) } });
    await bumpQuest(user, "NOTE", 1);
  }
  revalidatePath(`/app/topics/${topicId}`);
}
export async function deleteNoteAction(topicId: string, id: string) {
  await requireTopic(topicId);
  await db.note.deleteMany({ where: { id, topicId } });
  revalidatePath(`/app/topics/${topicId}`);
}

// ── Tutor ─────────────────────────────────────────────────────────────────────
export async function startTutorAction(topicId: string, conceptId: string, style?: string) {
  const { user, topic } = await requireTopic(topicId);
  const s = await startTutor(topic, user, conceptId, null, style);
  return { id: s.id, style: s.style, fadingLevel: s.fadingLevel, messages: j<{ role: "user" | "assistant"; content: string }[]>(s.messagesJson, []) };
}
export async function wrapUpTutorAction(topicId: string, sessionId: string) {
  const { user, topic } = await requireTopic(topicId);
  return wrapUpTutor(topic, user, sessionId);
}

// ── Settings, notifications, time machine ─────────────────────────────────────
export async function updateSettingsAction(o: { name?: string; timezone?: string; quietStartMin?: number; quietEndMin?: number; maxNotifsPerDay?: number; pushEnabled?: boolean; soundsEnabled?: boolean }) {
  const user = await requireUser();
  await db.user.update({
    where: { id: user.id },
    data: {
      ...(o.name?.trim() ? { name: o.name.trim().slice(0, 60) } : {}),
      ...(o.timezone ? { timezone: o.timezone } : {}),
      ...(o.quietStartMin != null ? { quietStartMin: o.quietStartMin } : {}),
      ...(o.quietEndMin != null ? { quietEndMin: o.quietEndMin } : {}),
      ...(o.maxNotifsPerDay != null ? { maxNotifsPerDay: Math.min(6, Math.max(0, o.maxNotifsPerDay)) } : {}),
      ...(o.pushEnabled != null ? { pushEnabled: o.pushEnabled } : {}),
      ...(o.soundsEnabled != null ? { soundsEnabled: o.soundsEnabled } : {}),
    },
  });
  revalidatePath("/app", "layout");
}

export async function subscribePushAction(sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  const user = await requireUser();
  await db.pushSubscription.upsert({ where: { endpoint: sub.endpoint }, create: { userId: user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth }, update: { userId: user.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
  await db.user.update({ where: { id: user.id }, data: { pushEnabled: true } });
}
export async function testPushAction() {
  const user = await requireUser();
  await notify(user, { type: "TEST", topicId: null, title: "🔔 Notifications are working", body: "This is how QPrep will nudge you when it is time to study or water your garden.", url: "/app", dedupeKey: `TEST:${Date.now()}` }, false);
  const sent = await sendPush(user.id, { title: "🔔 Notifications are working", body: "This is how QPrep will nudge you.", url: "/app" }).catch(() => 0);
  revalidatePath("/app", "layout");
  return { sent };
}
export async function markReadAction() {
  const user = await requireUser();
  await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: nowFor(user) } });
  revalidatePath("/app", "layout");
}

/** Dev time machine: jump forward (or reset) so spaced reviews can be tried without waiting days. */
export async function timeTravelAction(o: { days?: number; hours?: number; reset?: boolean }) {
  const user = await requireUser();
  if (!timeTravelEnabled()) return;
  const offset = o.reset ? 0 : Math.max(0, user.timeOffsetMin + Math.round((o.days ?? 0) * 1440 + (o.hours ?? 0) * 60));
  const u = await db.user.update({ where: { id: user.id }, data: { timeOffsetMin: offset, ...(o.reset ? { lastRolloverDate: null } : {}) } });
  const fresh = await ensureFresh(u);
  await tick(fresh).catch(() => null);
  revalidatePath("/app", "layout");
}

export async function deleteAccountAction() {
  const user = await requireUser();
  const files = await db.topic.findMany({ where: { userId: user.id }, select: { sourceKey: true } });
  await db.user.delete({ where: { id: user.id } });
  await deleteObjects(files.map((f) => f.sourceKey));
  await destroySession().catch(() => {});
  redirect("/");
}
