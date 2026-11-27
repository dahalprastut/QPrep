import { NextResponse } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getUser } from "@/server/auth";
import { db } from "@/server/db";
import { todayFor } from "@/server/clock";
import { isMock } from "@/server/llm/gateway";
import { runIngestion, uploadPath } from "@/server/ingestion/pipeline";
import { DEMO_TITLE } from "@/server/llm/demo";

const MAX_MB = Number(process.env.MAX_UPLOAD_MB ?? 50);

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  const fd = await req.formData();
  const source = String(fd.get("source") ?? "file"); // file | text | demo | open
  let title = String(fd.get("title") ?? "").trim().slice(0, 80);
  const goal = String(fd.get("goal") ?? "").trim().slice(0, 2000);
  const focus = String(fd.get("focus") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
  const deadline = String(fd.get("deadline") ?? "") || null;
  const tutorStyle = ["AUTO", "SOCRATIC", "WORKED_EXAMPLE"].includes(String(fd.get("tutorStyle"))) ? String(fd.get("tutorStyle")) : "AUTO";
  const emoji = String(fd.get("emoji") ?? "📘").slice(0, 8) || "📘";
  const preferredStartMin = Math.min(1439, Math.max(0, Number(fd.get("preferredStartMin") ?? 1080) || 1080));
  let availability: number[] = [];
  try {
    availability = JSON.parse(String(fd.get("availability") ?? "[]")).map((m: number) => Math.min(480, Math.max(0, Math.round(Number(m) || 0))));
  } catch {}
  if (availability.length !== 7 || availability.every((m) => m === 0)) availability = [30, 30, 30, 30, 30, 30, 30];
  if (source === "demo" && !title) title = DEMO_TITLE;
  if (!title) return NextResponse.json({ error: "Give your quest a name." }, { status: 400 });
  const today = todayFor(user);
  if (deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || deadline <= today)) return NextResponse.json({ error: "Pick a deadline in the future (or leave it empty)." }, { status: 400 });

  let buf: Buffer | null = null;
  let sourceName: string | null = null;
  if (source === "file") {
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });
    if (file.size > MAX_MB * 1024 * 1024) return NextResponse.json({ error: `That file is larger than ${MAX_MB} MB.` }, { status: 400 });
    const ext = file.name.toLowerCase().split(".").pop() ?? "";
    if (!["pdf", "txt", "md", "markdown"].includes(ext)) return NextResponse.json({ error: "Please upload a PDF, TXT or Markdown file." }, { status: 400 });
    buf = Buffer.from(await file.arrayBuffer());
    if (ext === "pdf" && buf.subarray(0, 5).toString() !== "%PDF-") return NextResponse.json({ error: "That file does not look like a real PDF." }, { status: 400 });
    sourceName = file.name.replace(/[^\w.\- ]+/g, "_").slice(-80);
  } else if (source === "text") {
    const text = String(fd.get("text") ?? "");
    if (text.trim().split(/\s+/).length < 150) return NextResponse.json({ error: "Paste at least a few paragraphs (150+ words) so there is something to learn from." }, { status: 400 });
    buf = Buffer.from(text, "utf8");
    sourceName = "pasted-notes.md";
  } else if (source === "demo") {
    sourceName = "demo";
  } else if (source === "open") {
    if (isMock()) return NextResponse.json({ error: "Learning without your own material needs an AI model to be connected. Upload material or try the demo book." }, { status: 400 });
  } else return NextResponse.json({ error: "Unknown source." }, { status: 400 });

  const topic = await db.topic.create({
    data: { userId: user.id, title, goal: goal || `Master ${title}`, focusAreasJson: JSON.stringify(focus), sourceMode: source === "open" ? "OPEN" : "STRICT_BOOK", sourceName, tutorStyle, deadline, startDate: today, availabilityJson: JSON.stringify(availability), preferredStartMin, emoji },
  });
  if (buf) {
    await mkdir(path.dirname(uploadPath(topic.id)), { recursive: true });
    await writeFile(uploadPath(topic.id), buf);
  }
  void runIngestion(topic.id);
  return NextResponse.json({ id: topic.id });
}
