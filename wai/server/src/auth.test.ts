import assert from "node:assert/strict";
import test from "node:test";

import type { QueryResult, QueryResultRow } from "pg";

import { extractBearerToken, hashBearerToken, resolveCredentialScope } from "./auth.ts";
import { ForbiddenScopeError, UnauthorizedError } from "./errors.ts";

function result<Row extends QueryResultRow>(rows: Row[]): QueryResult<Row> {
  return { rows, rowCount: rows.length, command: "SELECT", oid: 0, fields: [] };
}

test("Bearer parsing is strict, bounded and the hash is deterministic", () => {
  assert.equal(extractBearerToken("Bearer abc.def"), "abc.def");
  assert.equal(extractBearerToken("bearer token"), "token");
  assert.equal(extractBearerToken("Basic token"), null);
  assert.equal(extractBearerToken("Bearer two tokens"), null);
  assert.equal(extractBearerToken(`Bearer ${"a".repeat(257)}`), null);
  assert.match(hashBearerToken("token"), /^[0-9a-f]{64}$/);
  assert.equal(hashBearerToken("token"), hashBearerToken("token"));
  assert.notEqual(hashBearerToken("token"), hashBearerToken("other"));
});

test("credential and alliance scope are resolved without retaining the raw token", async () => {
  const statements: Array<{ text: string; values?: unknown[] }> = [];
  const database = {
    async query<Row extends QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<Row>> {
      statements.push(values ? { text, values } : { text });
      if (text.startsWith("select 1")) return result([{ one: 1 }] as unknown as Row[]);
      if (text.includes("ingestion_credential_scopes")) {
        return result([{ source_player_id: "958", alliance_key: "id:42" }] as unknown as Row[]);
      }
      return result([] as Row[]);
    }
  };

  const scope = await resolveCredentialScope(database, "Bearer raw-secret", 958, "id:42");
  assert.deepEqual(scope, {
    tokenHash: hashBearerToken("raw-secret"),
    sourcePlayerId: 958,
    allianceKey: "id:42"
  });
  assert.equal(JSON.stringify(statements).includes("raw-secret"), false);
  assert.equal(statements.length, 2);
});

test("unknown credentials and unauthorized scopes stay distinct", async () => {
  const missingCredential = { async query<Row extends QueryResultRow>(): Promise<QueryResult<Row>> { return result([]); } };
  await assert.rejects(
    resolveCredentialScope(missingCredential, "Bearer unknown", 958, "id:42"),
    UnauthorizedError
  );

  let queryNumber = 0;
  const missingScope = {
    async query<Row extends QueryResultRow>(): Promise<QueryResult<Row>> {
      queryNumber += 1;
      return queryNumber === 1 ? result([{ one: 1 }] as unknown as Row[]) : result([]);
    }
  };
  await assert.rejects(
    resolveCredentialScope(missingScope, "Bearer known", 958, "id:42"),
    ForbiddenScopeError
  );
});
