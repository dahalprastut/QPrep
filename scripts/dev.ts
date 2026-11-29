/**
 * `npm run dev`: starts the local Postgres (when DATABASE_URL points at it), then the Next.js dev server.
 * Extra arguments go to `next dev`, for example `npm run dev -- -p 3001`.
 */
import { spawn } from "node:child_process";
import { withLocalDb } from "../src/server/local-postgres";

async function main() {
  const stopDb = await withLocalDb();
  const child = spawn("npx", ["next", "dev", ...process.argv.slice(2)], { stdio: "inherit", env: process.env });
  const stop = (signal: NodeJS.Signals) => child.kill(signal);
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
  child.on("exit", async (code) => {
    await stopDb();
    process.exit(code ?? 0);
  });
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
