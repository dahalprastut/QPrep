import { describe, it, expect } from "vitest";
import { maxUploadBytes, formatMb, tooLargeMessage } from "@/lib/uploads";

describe("upload size limit", () => {
  it("counts MB the way Supabase Storage does (1 MB = 1,000,000 bytes)", () => {
    expect(maxUploadBytes(50)).toBe(50_000_000);
    // A "51 MB" book is under 50 × 1024 × 1024 bytes, so it must be caught here, not by storage.
    expect(51_000_000 > maxUploadBytes(50)).toBe(true);
    expect(51_000_000 < 50 * 1024 * 1024).toBe(true);
  });
  it("names the file's size and the limit", () => {
    expect(formatMb(51_234_567)).toBe("51.2 MB");
    expect(tooLargeMessage(51_000_000, 50)).toMatch(/51\.0 MB.*limit is 50 MB/);
  });
});
