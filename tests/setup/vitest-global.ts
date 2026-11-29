import { prepareTestDb, TEST_DB } from "./db";

/** Vitest global setup: an empty test database in the local Postgres, stopped again afterwards if we started it. */
export default async function setup() {
  return prepareTestDb(TEST_DB.unit);
}
