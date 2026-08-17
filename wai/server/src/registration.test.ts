import assert from "node:assert/strict";
import test from "node:test";

import type { QueryResult, QueryResultRow } from "pg";

import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";

const config = parseConfig({
  DATABASE_URL: "postgresql://wai:test@postgres:5432/wai",
  WAI_ALLOWED_ORIGIN: "https://waar.me"
});

function result<Row extends QueryResultRow>(rows: Row[]): QueryResult<Row> {
  return { rows, rowCount: rows.length, command: "SELECT", oid: 0, fields: [] };
}

test("registration hashes one credential per browser and accepts a shared player/alliance scope", async () => {
  const statements: Array<{ text: string; values?: unknown[] }> = [];
  const database = {
    async query<Row extends QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<Row>> {
      if (text.includes("wai_register_credential")) {
        statements.push(values ? { text, values } : { text });
        return result([{
          result: {
            ok: true,
            registered: true,
            source_player_id: Number(values?.[1]),
            alliance_id: Number(values?.[2]),
            alliance_key: "id:42"
          }
        }] as unknown as Row[]);
      }
      return result([{ ready: 1 }] as unknown as Row[]);
    },
    async end() {}
  };
  const app = await buildApp({ config, database, logger: false });
  const payload = {
    schema_version: 1,
    source_player: { id: 958, name: "Nazz" },
    source_alliance: { id: 42, name: "Alliance" },
    client: { version: "3.0.0-rc.18" }
  };

  for (const token of ["a".repeat(64), "b".repeat(64), "a".repeat(64)]) {
    const response = await app.inject({
      method: "POST",
      url: "/v1/register",
      headers: { authorization: "Bearer " + token, origin: "https://waar.me" },
      payload
    });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().alliance_key, "id:42");
  }

  assert.equal(statements.length, 3);
  assert.equal(statements[0]?.values?.[0], hashBearerToken("a".repeat(64)));
  assert.equal(statements[1]?.values?.[0], hashBearerToken("b".repeat(64)));
  assert.notEqual(statements[0]?.values?.[0], statements[1]?.values?.[0]);
  assert.deepEqual(statements.map(statement => statement.values?.slice(1)), [
    [958, 42],
    [958, 42],
    [958, 42]
  ]);
  assert.equal(JSON.stringify(statements).includes("a".repeat(64)), false);
  await app.close();
});

test("registration rejects malformed identity and missing credentials", async () => {
  const database = {
    async query<Row extends QueryResultRow>(): Promise<QueryResult<Row>> {
      return result([] as Row[]);
    },
    async end() {}
  };
  const app = await buildApp({ config, database, logger: false });
  const missingCredential = await app.inject({
    method: "POST",
    url: "/v1/register",
    payload: {
      schema_version: 1,
      source_player: { id: 958 },
      source_alliance: { id: 42 }
    }
  });
  assert.equal(missingCredential.statusCode, 401);

  const invalidPlayer = await app.inject({
    method: "POST",
    url: "/v1/register",
    headers: { authorization: "Bearer " + "c".repeat(64) },
    payload: {
      schema_version: 1,
      source_player: { id: 0 },
      source_alliance: { id: 42 }
    }
  });
  assert.equal(invalidPlayer.statusCode, 400);
  await app.close();
});
