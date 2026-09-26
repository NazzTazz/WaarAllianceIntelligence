import assert from "node:assert/strict";
import test from "node:test";
import type { FastifyRequest } from "fastify";
import type { QueryResult } from "pg";
import { recordClientActivity } from "./client-activity.ts";
import type { Database } from "./database.ts";

test("client activity records the forwarded IP only through a trusted proxy", async () => {
  const queries: { sql: string; values: unknown[] | undefined }[] = [];
  const database: Database = {
    query: async (sql, values) => {
      queries.push({ sql, values });
      return { rows: [], rowCount: 0 } as unknown as QueryResult;
    },
    end: async () => {}
  };
  const request = (trusted: boolean) => ({
    ip: "203.0.113.10",
    ips: trusted ? ["172.20.0.5", "203.0.113.10"] : undefined,
    log: { warn: () => {} }
  }) as unknown as FastifyRequest;

  await recordClientActivity(database, request(false), 900001, "status", "3.0.0-test");
  assert.equal(queries.length, 2);
  assert.match(queries[0]!.sql, /client_usage_daily/);
  assert.match(queries[1]!.sql, /client_observations/);
  assert.deepEqual(queries[1]!.values, [900001,"3.0.0-test"]);

  await recordClientActivity(database, request(true), 900001, "ingest", "inconnue", 2);
  assert.equal(queries.length, 5);
  assert.deepEqual(queries[3]!.values, [900001,null]);
  assert.match(queries[4]!.sql, /client_ip_daily/);
  assert.deepEqual(queries[4]!.values, [900001, "203.0.113.10"]);
});
