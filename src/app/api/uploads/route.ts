import { NextResponse } from "next/server";
import { getUser } from "@/server/auth";
import { createUploadTarget, keys, putObject, verifyLocalUpload, MAX_UPLOAD_MB } from "@/server/storage";

const TYPES: Record<string, string> = { pdf: "application/pdf", txt: "text/plain", md: "text/markdown", markdown: "text/markdown" };

/** Step 1 of an upload: the browser asks where to send the file (a signed storage URL). */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  const { name, size } = (await req.json().catch(() => ({}))) as { name?: string; size?: number };
  const ext = String(name ?? "").toLowerCase().split(".").pop() ?? "";
  if (!TYPES[ext]) return NextResponse.json({ error: "Please upload a PDF, TXT or Markdown file." }, { status: 400 });
  if (!size || size > MAX_UPLOAD_MB * 1024 * 1024) return NextResponse.json({ error: `That file is larger than ${MAX_UPLOAD_MB} MB.` }, { status: 400 });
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
  if (!buf.length || buf.length > MAX_UPLOAD_MB * 1024 * 1024) return NextResponse.json({ error: `The file must be between 1 byte and ${MAX_UPLOAD_MB} MB.` }, { status: 400 });
  await putObject(key, buf, req.headers.get("content-type") ?? "application/octet-stream");
  return NextResponse.json({ ok: true });
}
