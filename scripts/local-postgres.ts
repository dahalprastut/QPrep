/** Starts the local Postgres and keeps it running: `npm run db:local [database ...]`. */
import { ensureLocalPostgres, localUrl, LOCAL_PG } from "../src/server/local-postgres";

const dbs = process.argv.slice(2).length ? process.argv.slice(2) : ["qprep", "qprep_test"];
ensureLocalPostgres(dbs)
  .then((stop) => {
    console.log(`Local Postgres is running on port ${LOCAL_PG.port}.\n${dbs.map((d) => `  ${localUrl(d)}`).join("\n")}\nPress Ctrl+C to stop.`);
    const quit = () => void stop().finally(() => process.exit(0));
    process.on("SIGINT", quit);
    process.on("SIGTERM", quit);
    setInterval(() => {}, 1 << 30);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
