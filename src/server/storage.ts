import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_MAX_UPLOAD_MB } from "@/lib/uploads";

/**
 * File storage for uploaded books and split-book parts.
 * - Supabase Storage when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set (production on Vercel, where the
 *   server has no lasting disk). The bucket (SUPABASE_BUCKET, default "uploads") is private and created on first use.
 * - Otherwise a local folder, data/uploads (development and tests).
 * The browser uploads books straight to storage through a short-lived signed URL, because Vercel functions accept
 * request bodies of at most 4.5 MB.
 */
/** Largest upload in MB (1 MB = 1,000,000 bytes). Supabase's free plan refuses files over 50 MB whatever this says. */
export const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || DEFAULT_MAX_UPLOAD_MB;
const BUCKET = process.env.SUPABASE_BUCKET || "uploads";
const LOCAL_DIR = path.join(process.cwd(), "data", "uploads");

export const usingSupabase = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

/** Object keys used by the app. */
export const keys = {
  source: (topicId: string) => `topics/${topicId}/source`,
  /** One part of a book that was split into several quests; all parts sit under the original quest's folder. */
  part: (topicId: string, i: number) => `topics/${topicId}/parts/${i}.json`,
  incoming: (userId: string) => `incoming/${userId}/${randomBytes(12).toString("hex")}`,
};
/** A key the browser uploaded to must sit in that user's own incoming folder. */
export const ownsIncoming = (userId: string, key: string) => new RegExp(`^incoming/${userId}/[a-f0-9]{24}$`).test(key);

let client: SupabaseClient | null = null;
let bucketReady: Promise<void> | null = null;
function supabase(): SupabaseClient {
  client ??= createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}
async function bucket() {
  bucketReady ??= (async () => {
    const s = supabase().storage;
    const { data } = await s.getBucket(BUCKET);
    if (data) return;
    const { error } = await s.createBucket(BUCKET, { public: false, fileSizeLimit: `${MAX_UPLOAD_MB}MB` });
    if (error && !/already exists/i.test(error.message)) throw new Error(`Could not create the storage bucket "${BUCKET}": ${error.message}`);
  })().catch((e) => {
    bucketReady = null;
    throw e;
  });
  await bucketReady;
  return supabase().storage.from(BUCKET);
}
const localPath = (key: string) => {
  const p = path.resolve(LOCAL_DIR, key);
  if (!p.startsWith(LOCAL_DIR + path.sep)) throw new Error("Bad storage key.");
  return p;
};

export async function putObject(key: string, body: Buffer | string, contentType = "application/octet-stream"): Promise<void> {
  if (usingSupabase()) {
    const { error } = await (await bucket()).upload(key, typeof body === "string" ? Buffer.from(body, "utf8") : body, { contentType, upsert: true });
    if (error) throw new Error(`Could not save the file: ${error.message}`);
    return;
  }
  await mkdir(path.dirname(localPath(key)), { recursive: true });
  await writeFile(localPath(key), body);
}

/** Returns null when there is no such object. */
export async function getObject(key: string): Promise<Buffer | null> {
  if (usingSupabase()) {
    const { data, error } = await (await bucket()).download(key);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  }
  return readFile(localPath(key)).catch(() => null);
}

export async function deleteObjects(list: (string | null | undefined)[]): Promise<void> {
  const ks = [...new Set(list.filter((k): k is string => !!k))];
  if (!ks.length) return;
  if (usingSupabase()) {
    await (await bucket()).remove(ks).catch(() => {});
    return;
  }
  for (const k of ks) await rm(localPath(k), { force: true }).catch(() => {});
}

// ── Direct uploads from the browser ───────────────────────────────────────────
export type UploadTarget = { key: string; url: string; method: "PUT"; headers: Record<string, string> };

const sign = (s: string) => createHmac("sha256", process.env.APP_SECRET || "qprep-local-uploads").update(s).digest("hex");

/** Where the browser should PUT the file. Valid for about two hours (Supabase) or one hour (local). */
export async function createUploadTarget(key: string, contentType: string): Promise<UploadTarget> {
  if (usingSupabase()) {
    const { data, error } = await (await bucket()).createSignedUploadUrl(key, { upsert: true });
    if (error || !data) throw new Error(`Could not prepare the upload: ${error?.message ?? "unknown error"}`);
    const headers: Record<string, string> = { "content-type": contentType || "application/octet-stream", "x-upsert": "true", "cache-control": "max-age=3600" };
    const pub = process.env.SUPABASE_ANON_KEY;
    if (pub) Object.assign(headers, { apikey: pub, authorization: `Bearer ${pub}` });
    return { key, url: data.signedUrl, method: "PUT", headers };
  }
  const exp = Date.now() + 3600_000;
  return { key, url: `/api/uploads?key=${encodeURIComponent(key)}&exp=${exp}&sig=${sign(`${key}:${exp}`)}`, method: "PUT", headers: { "content-type": contentType || "application/octet-stream" } };
}

/** Checks a local upload URL's signature (development only). */
export function verifyLocalUpload(key: string, exp: string, sig: string): boolean {
  if (usingSupabase() || !key || Number(exp) < Date.now()) return false;
  const want = Buffer.from(sign(`${key}:${exp}`));
  const got = Buffer.from(String(sig));
  return want.length === got.length && timingSafeEqual(want, got);
}
