import { execSync } from "node:child_process";
import { ensureLocalPostgres, localUrl } from "../../src/server/local-postgres";

/**
 * Test databases live in the local embedded Postgres, separate from your development data:
 * qprep_test for the unit tests, qprep_e2e for the browser tests. Each run starts from an empty database.
 */
export const TEST_DB = { unit: "qprep_test", e2e: "qprep_e2e" } as const;

export async function prepareTestDb(name: string): Promise<() => Promise<void>> {
  const stop = await ensureLocalPostgres([name], { fresh: true });
  const url = localUrl(name);
  execSync("npx prisma db push --skip-generate", { stdio: "ignore", env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url } });
  return stop;
}
