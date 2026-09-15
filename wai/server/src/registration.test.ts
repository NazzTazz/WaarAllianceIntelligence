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
const manualToken = "manually-provisioned-test-token";

function result<Row extends QueryResultRow>(rows: Row[]): QueryResult<Row> {
  return { rows, rowCount: rows.length, command: "SELECT", oid: 0, fields: [] };
}

for (const scenario of [
  { name: "manual alliance access", token: manualToken, player: 101, alliance: 42, status: 200 },
  { name: "manual solo access", token: manualToken, player: 102, alliance: null, status: 200 },
  { name: "missing bearer", token: null, player: 101, alliance: 42, status: 401 },
  { name: "unknown bearer cannot enroll", token: "new-token", player: 101, alliance: 42, status: 401 },
  { name: "revoked bearer", token: manualToken, player: 101, alliance: 42, status: 401, revoked: true },
  { name: "another player cannot be claimed", token: manualToken, player: 103, alliance: 42, status: 403 },
  { name: "another alliance cannot be claimed", token: manualToken, player: 101, alliance: 43, status: 403 },
  { name: "solo scope cannot be self-granted", token: manualToken, player: 101, alliance: null, status: 403 },
  { name: "revoked scope", token: manualToken, player: 101, alliance: 42, status: 403, scopeRevoked: true },
  { name: "invalid identity", token: manualToken, player: 0, alliance: 42, status: 400 }
]) {
  test(`registration only verifies existing permissions: ${scenario.name}`, async () => {
    const statements: string[] = [];
    const database = {
      async query<Row extends QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<Row>> {
        statements.push(sql);
        // Reject every query except the two existing read-only authorization checks.
        if (sql === "select 1 from public.ingestion_credentials where token_hash = $1 and active") {
          return result((values?.[0] === hashBearerToken(manualToken) && !scenario.revoked
            ? [{ present: 1 }] : []) as unknown as Row[]);
        }
        if (sql.includes("from public.ingestion_credential_scopes") && sql.trimStart().startsWith("select ")) {
          assert.match(sql, /and active/);
          const allowed = values?.[0] === hashBearerToken(manualToken) && !scenario.scopeRevoked
            && ((values?.[1] === 101 && values?.[2] === "id:42")
              || (values?.[1] === 102 && values?.[2] === "solo:102"));
          return result((allowed ? [{ source_player_id: String(values?.[1]), alliance_key: values?.[2] }] : []) as unknown as Row[]);
        }
        assert.fail(`Unexpected database call: ${sql}`);
      },
      async end() {}
    };
    const app = await buildApp({ config, database, logger: false });
    try {
      // Repeated calls must remain read-only, including for already registered clients.
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await app.inject({
          method: "POST",
          url: "/v1/register",
          headers: scenario.token === null ? {} : { authorization: "Bearer " + scenario.token },
          payload: {
            schema_version: 1,
            source_player: { id: scenario.player },
            source_alliance: { id: scenario.alliance }
          }
        });
        assert.equal(response.statusCode, scenario.status, response.body);
        if (scenario.status === 200) {
          assert.deepEqual(response.json(), {
            ok: true,
            registered: false,
            source_player_id: scenario.player,
            alliance_id: scenario.alliance,
            alliance_key: scenario.alliance === null ? `solo:${scenario.player}` : `id:${scenario.alliance}`
          });
        }
      }
      assert.ok(statements.every(sql => !sql.includes("wai_register_credential")));
    } finally {
      await app.close();
    }
  });
}
