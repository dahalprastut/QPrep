import { NextResponse } from "next/server";
import { maxUploadBytes, tooLargeMessage } from "@/lib/uploads";
import { isWikiName } from "@/lib/wiki";
import { getUser } from "@/server/auth";
import { createUploadTarget, keys, putObject, verifyLocalUpload, MAX_UPLOAD_MB } from "@/server/storage";

const TYPES: Record<string, string> = { pdf: "application/pdf", txt: "text/plain", md: "text/markdown", markdown: "text/markdown", wiki: "application/json" };

/** Step 1 of an upload: the browser asks where to send the file (a signed storage URL). */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  const { name, size } = (await req.json().catch(() => ({}))) as { name?: string; size?: number };
  // A wiki folder arrives as one bundle the browser made from its pages ("<folder>.wiki.json", see src/lib/wiki.ts).
  const ext = isWikiName(name) ? "wiki" : (String(name ?? "").toLowerCase().split(".").pop() ?? "");
  if (!TYPES[ext]) return NextResponse.json({ error: "Please upload a PDF, TXT or Markdown file." }, { status: 400 });
  if (!size) return NextResponse.json({ error: "This file is empty." }, { status: 400 });
  if (size > maxUploadBytes(MAX_UPLOAD_MB)) return NextResponse.json({ error: tooLargeMessage(size, MAX_UPLOAD_MB) }, { status: 413 });
  try {
    return NextResponse.json(await createUploadTarget(keys.incoming(user.id), TYPES[ext]));
  } catch (e) {
    console.error("[upload]", e);
    return NextResponse.json({ error: "The upload could not be prepared. Please try again." }, { status: 500 });
  }
}

/** Local development only: receives the file for a signed local upload URL. In production files go to Supabase. */
export async function PUT(req: Request) {
  const u = new URL(req.url);
  const key = u.searchParams.get("key") ?? "";
  if (!verifyLocalUpload(key, u.searchParams.get("exp") ?? "", u.searchParams.get("sig") ?? "")) return NextResponse.json({ error: "This upload link is not valid." }, { status: 403 });
  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length) return NextResponse.json({ error: "This file is empty." }, { status: 400 });
  // Same status and body shape as Supabase Storage, so the browser handles both the same way.
  if (buf.length > maxUploadBytes(MAX_UPLOAD_MB)) return NextResponse.json({ statusCode: "413", error: "Payload too large" }, { status: 413 });
  await putObject(key, buf, req.headers.get("content-type") ?? "application/octet-stream");
  return NextResponse.json({ ok: true });
}
