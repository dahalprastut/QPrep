import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { __prisma?: PrismaClient; __prismaReady?: Promise<unknown> };
export const db = g.__prisma ?? new PrismaClient();
g.__prisma = db;
// SQLite: write-ahead logging lets pages keep reading while a book is being ingested in the background.
g.__prismaReady ??= db.$queryRawUnsafe("PRAGMA journal_mode=WAL").then(() => db.$queryRawUnsafe("PRAGMA busy_timeout=15000")).catch(() => {});

export function j<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
