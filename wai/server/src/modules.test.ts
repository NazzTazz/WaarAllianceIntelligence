import assert from "node:assert/strict";
import test from "node:test";

import type { QueryResult, QueryResultRow } from "pg";

import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";
import type { Database } from "./database.ts";
import {
  ADMIN_MODULE_ID,
  ADMIN_MODULE_VERSION,
  MODULE_HOST_CONTRACT_VERSION,
  moduleDiscoveryConfig
} from "./modules.ts";

const TOKEN = "a".repeat(64);
const config = parseConfig({
  DATABASE_URL: "postgresql://wai:test@postgres:5432/wai",
  WAI_ALLOWED_ORIGIN: "https://waar.me"
});

function result<Row extends QueryResultRow>(rows: Row[]): QueryResult<Row> {
  return { rows, rowCount: rows.length, command: "SELECT", oid: 0, fields: [] };
}

function discoveryDatabase(playerIds: number[], active = true): Database {
  return {
    async query<Row extends QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<Row>> {
      if (sql.includes("from public.ingestion_credentials")) {
        assert.deepEqual(values, [hashBearerToken(TOKEN)]);
        return result(active ? [{ found: 1 }] : []) as unknown as QueryResult<Row>;
      }
      if (sql.includes("from public.ingestion_credential_scopes")) {
        assert.deepEqual(values, [hashBearerToken(TOKEN)]);
        return result(playerIds.slice(0, 2).map(sourcePlayerId => ({ source_player_id: String(sourcePlayerId) }))) as unknown as QueryResult<Row>;
      }
      throw new Error(`unexpected query: ${sql}`);
    },
    async end() {}
  };
}

test("module entitlement configuration is explicit and strict", () => {
  assert.equal(moduleDiscoveryConfig({}).entitlements.size, 0);
  const parsed = moduleDiscoveryConfig({ WAI_ADMIN_MODULE_ENTITLEMENTS: "900001:administrator,900002:maintainer" });
  assert.equal(parsed.entitlements.get(900001), "administrator");
  assert.equal(parsed.entitlements.get(900002), "maintainer");
  assert.throws(() => moduleDiscoveryConfig({ WAI_ADMIN_MODULE_ENTITLEMENTS: "900001:owner" }), /player_id:administrator/);
  assert.throws(() => moduleDiscoveryConfig({ WAI_ADMIN_MODULE_ENTITLEMENTS: "900001:administrator,900001:maintainer" }), /duplicate/);
});

for (const role of ["administrator", "maintainer"] as const) {
  test(`an individually identified ${role} discovers the pinned module`, async () => {
    const modules = moduleDiscoveryConfig({ WAI_ADMIN_MODULE_ENTITLEMENTS: `900001:${role}` });
    const app = await buildApp({ config, database: discoveryDatabase([900001]), logger: false, modules });
    const response = await app.inject({
      method: "GET",
      url: "/v1/modules",
      headers: { authorization: `Bearer ${TOKEN}`, origin: "https://waar.me" }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["cache-control"], "private, no-store");
    assert.equal(response.headers.vary, "Authorization, Origin");
    assert.equal(response.headers["access-control-allow-origin"], "https://waar.me");
    assert.deepEqual(response.json(), {
      ok: true,
      schema_version: 1,
      host_contract_version: MODULE_HOST_CONTRACT_VERSION,
      modules: [{
        id: ADMIN_MODULE_ID,
        version: ADMIN_MODULE_VERSION,
        host_contract_version: MODULE_HOST_CONTRACT_VERSION,
        role
      }]
    });
    const proof = await app.inject({
      method: "GET",
      url: "/v1/modules/wai-admin/poc",
      headers: { authorization: `Bearer ${TOKEN}` }
    });
    assert.equal(proof.statusCode, 200);
    assert.deepEqual(proof.json(), {
      ok: true,
      module: ADMIN_MODULE_ID,
      module_version: ADMIN_MODULE_VERSION,
      host_contract_version: MODULE_HOST_CONTRACT_VERSION,
      player_id: 900001,
      role
    });
    await app.close();
  });
}

test("ordinary and ambiguous shared credentials receive no executable entitlement", async () => {
  const modules = moduleDiscoveryConfig({ WAI_ADMIN_MODULE_ENTITLEMENTS: "900001:maintainer" });
  for (const playerIds of [[900099], [900001, 900002]]) {
    const app = await buildApp({ config, database: discoveryDatabase(playerIds), logger: false, modules });
    const response = await app.inject({ method: "GET", url: "/v1/modules", headers: { authorization: `Bearer ${TOKEN}` } });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().modules, []);
    const proof = await app.inject({
      method: "GET", url: "/v1/modules/wai-admin/poc", headers: { authorization: `Bearer ${TOKEN}` }
    });
    assert.equal(proof.statusCode, 403);
    assert.equal(proof.json().error.code, "module_forbidden");
    await app.close();
  }
});

test("a revoked credential is rejected before module discovery", async () => {
  const modules = moduleDiscoveryConfig({ WAI_ADMIN_MODULE_ENTITLEMENTS: "900001:maintainer" });
  const app = await buildApp({ config, database: discoveryDatabase([900001], false), logger: false, modules });
  const response = await app.inject({ method: "GET", url: "/v1/modules", headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error.code, "unauthorized");
  assert.equal(response.headers["cache-control"], "private, no-store");
  await app.close();
});

test("removing the operator entitlement removes the module on the next discovery", async () => {
  const app = await buildApp({
    config,
    database: discoveryDatabase([900001]),
    logger: false,
    modules: moduleDiscoveryConfig({})
  });
  const response = await app.inject({ method: "GET", url: "/v1/modules", headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().modules, []);
  const proof = await app.inject({
    method: "GET", url: "/v1/modules/wai-admin/poc", headers: { authorization: `Bearer ${TOKEN}` }
  });
  assert.equal(proof.statusCode, 403);
  await app.close();
});
