import { NextResponse } from "next/server";
import { getUser } from "@/server/auth";
import { db } from "@/server/db";
import { todayFor } from "@/server/clock";
import { aiStatus } from "@/server/llm/gateway";
import { OUT_OF_CREDIT, POOL_EMPTY } from "@/lib/ai-providers";
import { DEMO_TITLE } from "@/server/llm/demo";
import { getObject, putObject, deleteObjects, keys, ownsIncoming } from "@/server/storage";
import { kickIngestion } from "@/server/background";
import { isWikiName, parseWikiBundle } from "@/lib/wiki";

export const maxDuration = 300;

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  const fd = await req.formData();
  const source = String(fd.get("source") ?? "file"); // file | wiki | text | demo | open
  let title = String(fd.get("title") ?? "").trim().slice(0, 80);
  const goal = String(fd.get("goal") ?? "").trim().slice(0, 2000);
  const focus = String(fd.get("focus") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
  const deadline = String(fd.get("deadline") ?? "") || null;
  const tutorStyle = ["AUTO", "SOCRATIC", "WORKED_EXAMPLE"].includes(String(fd.get("tutorStyle"))) ? String(fd.get("tutorStyle")) : "AUTO";
  const emoji = String(fd.get("emoji") ?? "📘").slice(0, 8) || "📘";
  const retainGoal = ["EXAM", "MONTHS", "YEARS"].includes(String(fd.get("retainGoal"))) ? String(fd.get("retainGoal")) : "MONTHS";
  const preferredStartMin = Math.min(1439, Math.max(0, Number(fd.get("preferredStartMin") ?? 1080) || 1080));
  let availability: number[] = [];
  try {
    availability = JSON.parse(String(fd.get("availability") ?? "[]")).map((m: number) => Math.min(480, Math.max(0, Math.round(Number(m) || 0))));
  } catch {}
  if (availability.length !== 7 || availability.every((m) => m === 0)) availability = [30, 30, 30, 30, 30, 30, 30];
  if (source === "demo" && !title) title = DEMO_TITLE;
  const subjectIdIn = String(fd.get("subjectId") ?? "");
  const subjectName = String(fd.get("subjectName") ?? "").trim().slice(0, 60);
  const plannedId = String(fd.get("plannedId") ?? "");
  const alsoPlan = String(fd.get("alsoPlan") ?? "").split("\n").map((x) => x.trim().slice(0, 80)).filter(Boolean).slice(0, 6);
  if (!title) return NextResponse.json({ error: "Give your quest a name." }, { status: 400 });
  const today = todayFor(user);
  if (deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || deadline <= today)) return NextResponse.json({ error: "Pick a deadline in the future (or leave it empty)." }, { status: 400 });

  const ai = await aiStatus(user.id);
  let buf: Buffer | null = null;
  let sourceName: string | null = null;
  let uploadKey: string | null = null;
  if (source === "file" || source === "wiki") {
    // The browser has already uploaded the file to storage (see /api/uploads); we get its key and name. A wiki folder
    // comes as one bundle of its pages, made in the browser.
    uploadKey = String(fd.get("uploadKey") ?? "");
    const fileName = String(fd.get("fileName") ?? "");
    const ext = fileName.toLowerCase().split(".").pop() ?? "";
    if (!ownsIncoming(user.id, uploadKey)) return NextResponse.json({ error: source === "wiki" ? "Choose a wiki folder to import." : "Choose a file to upload." }, { status: 400 });
    if (source === "wiki" ? !isWikiName(fileName) : !["pdf", "txt", "md", "markdown"].includes(ext)) return NextResponse.json({ error: "Please upload a PDF, TXT or Markdown file." }, { status: 400 });
    const head = await getObject(uploadKey);
    if (!head?.length) return NextResponse.json({ error: "The upload did not arrive. Please try again." }, { status: 400 });
    if (ext === "pdf" && head.subarray(0, 5).toString() !== "%PDF-") {
      await deleteObjects([uploadKey]);
      return NextResponse.json({ error: "That file does not look like a real PDF." }, { status: 400 });
    }
    if (source === "wiki") {
      try {
        parseWikiBundle(head.toString("utf8"));
      } catch (e) {
        await deleteObjects([uploadKey]);
        return NextResponse.json({ error: e instanceof Error ? e.message : "This wiki could not be read." }, { status: 400 });
      }
    }
    sourceName = fileName.replace(/[^\w.\- ]+/g, "_").slice(-80);
  } else if (source === "text") {
    const text = String(fd.get("text") ?? "");
    if (text.trim().split(/\s+/).length < 150) return NextResponse.json({ error: "Paste at least a few paragraphs (150+ words) so there is something to learn from." }, { status: 400 });
    buf = Buffer.from(text, "utf8");
    sourceName = "pasted-notes.md";
  } else if (source === "demo") {
    sourceName = "demo";
  } else if (source === "open") {
    if (ai.mode === "mock") return NextResponse.json({ error: "Learning without your own material needs an AI model. Add your own API key in Settings → AI model, upload material, or try the demo book." }, { status: 400 });
  } else return NextResponse.json({ error: "Unknown source." }, { status: 400 });
  // Out of free credit: say so now instead of failing halfway through the build. The demo book still works offline.
  if (ai.mode === "exhausted" && source !== "demo") return NextResponse.json({ error: ai.reason === "user" ? OUT_OF_CREDIT : POOL_EMPTY, code: "NO_CREDIT" }, { status: 402 });

  // Subject: an existing one of this learner's, or a new one by name. The demo book gets its own.
  let subjectId: string | null = null;
  if (subjectIdIn) subjectId = (await db.subject.findFirst({ where: { id: subjectIdIn, userId: user.id } }))?.id ?? null;
  const newName = subjectName || (source === "demo" && !subjectId ? "Probability" : "");
  if (!subjectId && newName) {
    const existing = (await db.subject.findMany({ where: { userId: user.id } })).find((x) => x.name.toLowerCase() === newName.toLowerCase());
    subjectId = existing?.id ?? (await db.subject.create({ data: { userId: user.id, name: newName, emoji } })).id;
  }

  const topic = await db.topic.create({
    data: { userId: user.id, subjectId, title, goal: goal || `Master ${title}`, focusAreasJson: JSON.stringify(focus), sourceMode: source === "open" ? "OPEN" : "STRICT_BOOK", sourceName, sourceKey: uploadKey, tutorStyle, retainGoal, deadline, startDate: today, availabilityJson: JSON.stringify(availability), preferredStartMin, emoji },
  });
  if (buf) {
    await putObject(keys.source(topic.id), buf, "text/markdown");
    await db.topic.update({ where: { id: topic.id }, data: { sourceKey: keys.source(topic.id) } });
  }
  // A planned placeholder that this quest replaces, and other topics the learner chose to keep for later.
  if (plannedId) await db.topic.deleteMany({ where: { id: plannedId, userId: user.id, status: "QUEUED", sourceName: null } });
  if (subjectId) for (const t of alsoPlan) await db.topic.create({ data: { userId: user.id, subjectId, title: t, goal: `Master ${t}`, sourceMode: "OPEN", sourceName: null, status: "QUEUED", ingestStage: "QUEUED", startDate: today, emoji, availabilityJson: JSON.stringify(availability), preferredStartMin, tutorStyle } });
  kickIngestion(topic.id);
  return NextResponse.json({ id: topic.id });
}
