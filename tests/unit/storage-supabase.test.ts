import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";

/**
 * The Supabase Storage backend, against a fake Storage API on localhost (no real Supabase project is touched).
 * Checks the requests our code makes: bucket creation, upload, download, delete and signed upload URLs.
 */
let server: http.Server;
const seen: { method: string; url: string; auth?: string; body: string }[] = [];
const files = new Map<string, Buffer>();
let bucketExists = false;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const url = req.url ?? "";
      seen.push({ method: req.method ?? "", url, auth: req.headers.authorization, body: body.toString("utf8").slice(0, 200) });
      const json = (code: number, data: unknown) => {
        res.writeHead(code, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (req.method === "GET" && url === "/storage/v1/bucket/uploads") return bucketExists ? json(200, { id: "uploads", name: "uploads", public: false }) : json(404, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" });
      if (req.method === "POST" && url === "/storage/v1/bucket") {
        bucketExists = true;
        return json(200, { name: "uploads" });
      }
      const sign = url.match(/^\/storage\/v1\/object\/upload\/sign\/uploads\/(.+)$/);
      if (req.method === "POST" && sign) return json(200, { url: `/object/upload/sign/uploads/${sign[1]}?token=tok123` });
      const obj = url.match(/^\/storage\/v1\/object\/uploads\/(.+)$/);
      if (obj && (req.method === "POST" || req.method === "PUT")) {
        files.set(decodeURIComponent(obj[1]), body);
        return json(200, { Key: `uploads/${obj[1]}` });
      }
      const get = url.match(/^\/storage\/v1\/object\/(?:authenticated\/)?uploads\/(.+)$/);
      if (req.method === "GET" && get) {
        const f = files.get(decodeURIComponent(get[1]));
        if (!f) return json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
        res.writeHead(200, { "Content-Type": "application/octet-stream" });
        return res.end(f);
      }
      if (req.method === "DELETE" && url === "/storage/v1/object/uploads") {
        for (const p of (JSON.parse(body.toString()) as { prefixes: string[] }).prefixes) files.delete(p);
        return json(200, []);
      }
      json(404, { message: `unhandled ${req.method} ${url}` });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
  process.env.SUPABASE_ANON_KEY = "publishable-key";
});
afterAll(async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;
  await new Promise((r) => server.close(r));
});

describe("file storage (Supabase backend)", () => {
  it("creates the private bucket once, then stores, reads and deletes files", async () => {
    const { usingSupabase, putObject, getObject, deleteObjects } = await import("@/server/storage");
    expect(usingSupabase()).toBe(true);
    await putObject("topics/t1/source", "hello book");
    await putObject("topics/t1/parts/0.json", "{}");
    const created = seen.filter((s) => s.method === "POST" && s.url === "/storage/v1/bucket");
    expect(created).toHaveLength(1);
    expect(JSON.parse(created[0].body)).toMatchObject({ name: "uploads", public: false });
    expect(seen.every((s) => s.auth === "Bearer service-key")).toBe(true); // the server always uses the secret key
    expect((await getObject("topics/t1/source"))?.toString()).toBe("hello book");
    expect(await getObject("topics/none/source")).toBeNull();
    await deleteObjects(["topics/t1/source", null]);
    expect(files.has("topics/t1/source")).toBe(false);
    expect(files.has("topics/t1/parts/0.json")).toBe(true);
  });

  it("hands the browser a signed upload URL with only the public key", async () => {
    const { createUploadTarget, verifyLocalUpload } = await import("@/server/storage");
    const t = await createUploadTarget("incoming/u1/abc", "application/pdf");
    expect(t.method).toBe("PUT");
    expect(t.url).toBe(`${process.env.SUPABASE_URL}/storage/v1/object/upload/sign/uploads/incoming/u1/abc?token=tok123`);
    expect(t.headers).toMatchObject({ "content-type": "application/pdf", "x-upsert": "true", apikey: "publishable-key", authorization: "Bearer publishable-key" });
    expect(JSON.stringify(t)).not.toContain("service-key");
    expect(verifyLocalUpload("incoming/u1/abc", String(Date.now() + 1000), "x")).toBe(false); // local upload route is off
  });
});
