import { describe, it, expect } from "vitest";

describe("file storage (local backend)", () => {
  it("stores, reads and deletes files", async () => {
    const { putObject, getObject, deleteObjects } = await import("@/server/storage");
    const key = `topics/test-${Date.now()}/source`;
    await putObject(key, "hello");
    expect((await getObject(key))?.toString()).toBe("hello");
    await deleteObjects([key, null, undefined]);
    expect(await getObject(key)).toBeNull();
  });
  it("refuses keys that would leave the uploads folder", async () => {
    const { putObject } = await import("@/server/storage");
    await expect(putObject("../../etc/passwd", "x")).rejects.toThrow(/Bad storage key/);
  });
  it("only accepts an upload into the learner's own folder", async () => {
    const { keys, ownsIncoming } = await import("@/server/storage");
    const k = keys.incoming("user1");
    expect(ownsIncoming("user1", k)).toBe(true);
    expect(ownsIncoming("user2", k)).toBe(false);
    expect(ownsIncoming("user1", "topics/x/source")).toBe(false);
    expect(ownsIncoming("user1", `${k}/../../other`)).toBe(false);
  });
  it("signs local upload links and rejects tampered or expired ones", async () => {
    const { createUploadTarget, verifyLocalUpload } = await import("@/server/storage");
    const t = await createUploadTarget("incoming/u/abc", "application/pdf");
    expect(t.method).toBe("PUT");
    const q = new URL(t.url, "http://x").searchParams;
    expect(verifyLocalUpload(q.get("key")!, q.get("exp")!, q.get("sig")!)).toBe(true);
    expect(verifyLocalUpload("incoming/u/other", q.get("exp")!, q.get("sig")!)).toBe(false);
    expect(verifyLocalUpload(q.get("key")!, String(Date.now() - 1), q.get("sig")!)).toBe(false);
  });
});
