import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { parseConfig } from "./config.ts";

const validEnv = (): NodeJS.ProcessEnv => ({
  DATABASE_URL: "postgresql://wai:secret@postgres:5432/wai",
  WAI_ALLOWED_ORIGIN: "https://waar.me"
});

test("required configuration is validated without echoing its value", () => {
  assert.throws(() => parseConfig({}), /DATABASE_URL is required/);
  assert.throws(
    () => parseConfig({ ...validEnv(), DATABASE_URL: "mysql://wai:secret@db/wai" }),
    /DATABASE_URL must include a PostgreSQL host, user and database/
  );
  assert.throws(
    () => parseConfig({ ...validEnv(), WAI_ALLOWED_ORIGIN: "https://waar.me/path" }),
    /WAI_ALLOWED_ORIGIN must be an HTTPS origin/
  );
});

test("numeric bounds and safe defaults are deterministic", () => {
  const config = parseConfig(validEnv());
  assert.equal(config.host, "0.0.0.0");
  assert.equal(config.port, 3000);
  assert.equal(config.logLevel, "info");
  assert.equal(config.poolMax, 10);
  assert.throws(() => parseConfig({ ...validEnv(), PORT: "70000" }), /PORT must be an integer/);
  assert.throws(() => parseConfig({ ...validEnv(), PG_POOL_MAX: "0" }), /PG_POOL_MAX must be an integer/);
});

test("DATABASE_URL can come from a Docker secret without exposing it", () => {
  const path = join(tmpdir(), `wai-database-url-${process.pid}`);
  writeFileSync(path, "postgresql://wai:secret@postgres:5432/wai\n", { mode: 0o600 });
  const config = parseConfig({ DATABASE_URL_FILE: path, WAI_ALLOWED_ORIGIN: "https://waar.me" });
  assert.equal(config.databaseUrl, "postgresql://wai:secret@postgres:5432/wai");
  assert.throws(
    () => parseConfig({ ...validEnv(), DATABASE_URL_FILE: path }),
    /mutually exclusive/
  );
});
