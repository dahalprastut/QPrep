/** Empties the browser-test database before the test server starts (used by playwright.config.ts). */
import { prepareTestDb, TEST_DB } from "../tests/setup/db";

prepareTestDb(TEST_DB.e2e)
  .then((stop) => stop())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
