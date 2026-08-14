import assert from "node:assert/strict";
import test from "node:test";

import { Pool } from "pg";
import type { QueryResult, QueryResultRow } from "pg";

import { buildApp, LOGGER_REDACT_PATHS } from "./app.ts";
import { parseConfig } from "./config.ts";

const config = parseConfig({
  DATABASE_URL: "postgresql://wai:never-log-this@postgres:5432/wai",
  WAI_ALLOWED_ORIGIN: "https://waar.me"
});

function database(query: () => Promise<QueryResult<QueryResultRow>>) {
  let ended = false;
  return {
    async query<Row extends QueryResultRow>(): Promise<QueryResult<Row>> {
      return await query() as QueryResult<Row>;
    },
    async end() { ended = true; },
    get ended() { return ended; }
  };
}

function readyResult(): QueryResult<QueryResultRow> {
  return { rows: [{ ready: 1 }], rowCount: 1, command: "SELECT", oid: 0, fields: [] };
}

test("health is independent from PostgreSQL and close drains the pool", async () => {
  const db = database(async () => { throw new Error("database down"); });
  const app = await buildApp({ config, database: db, logger: false });
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { ok: true, status: "ok" });
  await app.close();
  assert.equal(db.ended, true);
});

test("ready reflects the real PostgreSQL state with a homogeneous error", async () => {
  const readyDb = database(async () => readyResult());
  const readyApp = await buildApp({ config, database: readyDb, logger: false });
  const ready = await readyApp.inject({ method: "GET", url: "/ready" });
  assert.equal(ready.statusCode, 200);
  assert.deepEqual(ready.json(), { ok: true, status: "ready" });
  await readyApp.close();

  const downDb = database(async () => { throw new Error(config.databaseUrl); });
  const downApp = await buildApp({ config, database: downDb, logger: false });
  const down = await downApp.inject({ method: "GET", url: "/ready" });
  assert.equal(down.statusCode, 503);
  assert.equal(down.json().error.code, "database_unavailable");
  assert.equal(down.body.includes("never-log-this"), false);
  await downApp.close();
});

test("CORS is emitted only for Waar and logger paths redact secrets", async () => {
  const db = database(async () => readyResult());
  const app = await buildApp({ config, database: db, logger: false });
  const allowed = await app.inject({ method: "GET", url: "/health", headers: { origin: "https://waar.me" } });
  const denied = await app.inject({ method: "GET", url: "/health", headers: { origin: "https://evil.example" } });
  assert.equal(allowed.headers["access-control-allow-origin"], "https://waar.me");
  assert.equal(denied.headers["access-control-allow-origin"], undefined);
  assert.ok(LOGGER_REDACT_PATHS.includes("req.headers.authorization"));
  assert.ok(LOGGER_REDACT_PATHS.includes("databaseUrl"));
  await app.close();
});

test("ready uses PostgreSQL in the integration environment", { skip: !process.env.DATABASE_URL }, async () => {
  const integrationConfig = parseConfig(process.env);
  const pool = new Pool({ connectionString: integrationConfig.databaseUrl });
  const app = await buildApp({ config: integrationConfig, database: pool, logger: false });
  const response = await app.inject({ method: "GET", url: "/ready" });
  assert.equal(response.statusCode, 200);
  await app.close();
});
