/**
 * Creates or updates the database tables to match prisma/schema.prisma: `npm run db:setup`.
 * With the local Postgres it is started for the duration of the command. With Supabase, set DATABASE_URL and
 * DIRECT_URL to your project's connection strings first (see docs/DEPLOY.md).
 */
import { execSync } from "node:child_process";
import { withLocalDb } from "../src/server/local-postgres";

async function main() {
  const stop = await withLocalDb();
  try {
    execSync("npx prisma db push --skip-generate", { stdio: "inherit" });
  } finally {
    await stop();
  }
}
main().catch(() => process.exit(1));
