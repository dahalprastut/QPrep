/**
 * A real Postgres for local development and tests, with no Docker or install needed. Production uses Supabase.
 * Data lives in data/pg (git-ignored). Port 5433, user and password "postgres".
 *
 * `npm run dev`, the scripts and the test runners start it on demand, so there is normally nothing to do.
 * `npm run db:local` starts it on its own and keeps it running (Ctrl+C to stop).
 */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import net from "node:net";
import path from "node:path";

export const LOCAL_PG = { port: 5433, user: "postgres", password: "postgres" };
export const localUrl = (db: string) => `postgresql://${LOCAL_PG.user}:${LOCAL_PG.password}@localhost:${LOCAL_PG.port}/${db}`;

const reachable = () =>
  new Promise<boolean>((resolve) => {
    const s = net.connect(LOCAL_PG.port, "127.0.0.1");
    s.once("connect", () => (s.end(), resolve(true)));
    s.once("error", () => resolve(false));
  });

/** Starts the local Postgres unless one is already listening, and makes sure the databases exist. */
export async function ensureLocalPostgres(databases: string[], opts: { fresh?: boolean } = {}): Promise<() => Promise<void>> {
  const dir = path.join(process.cwd(), "data", "pg");
  const pg = new EmbeddedPostgres({ databaseDir: dir, port: LOCAL_PG.port, user: LOCAL_PG.user, password: LOCAL_PG.password, persistent: true, onLog: () => {} });
  let started = false;
  if (!(await reachable())) {
    if (!existsSync(path.join(dir, "PG_VERSION"))) await pg.initialise();
    await pg.start();
    started = true;
  }
  const client = pg.getPgClient("postgres", "localhost");
  await client.connect();
  for (const name of databases) {
    if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Bad database name: ${name}`);
    // Test runs start from an empty database: drop it (closing any connections) and create it again.
    if (opts.fresh) await client.query(`drop database if exists "${name}" with (force)`);
    const r = await client.query("select 1 from pg_database where datname = $1", [name]);
    if (!r.rowCount) await client.query(`create database "${name}"`);
  }
  await client.end();
  return async () => {
    if (started) await pg.stop();
  };
}

/** True when a database URL points at the local Postgres this helper manages. */
export const isLocalDbUrl = (url: string | undefined) => !!url && /@(localhost|127\.0\.0\.1):5433\//.test(url);
export const dbNameOf = (url: string) => new URL(url).pathname.replace(/^\//, "") || "postgres";

/**
 * Scripts run outside Next.js, so they do not read the env files. Load only the two database settings from them
 * (.env.local wins over .env), never the AI settings: a script must not pick up a real API key by accident.
 */
export function loadDbEnv() {
  for (const f of [".env.local", ".env"]) {
    if (!existsSync(f)) continue;
    const vars = parseEnv(readFileSync(f, "utf8"));
    for (const k of ["DATABASE_URL", "DIRECT_URL"]) if (!process.env[k] && vars[k]) process.env[k] = vars[k];
  }
}

/** For scripts: when DATABASE_URL is the local Postgres, start it (if needed) for the duration of the script. */
export async function withLocalDb(): Promise<() => Promise<void>> {
  loadDbEnv();
  const url = process.env.DATABASE_URL;
  if (!isLocalDbUrl(url)) return async () => {};
  return ensureLocalPostgres([dbNameOf(url!)]);
}
