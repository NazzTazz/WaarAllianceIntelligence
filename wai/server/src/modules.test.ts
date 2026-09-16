import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";

import type { QueryResult, QueryResultRow } from "pg";

import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";
import type { Database } from "./database.ts";
import {
  ADMIN_MODULE_ID,
  ADMIN_MODULE_SHA256,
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
      schema_version: 2,
      host_contract_version: MODULE_HOST_CONTRACT_VERSION,
      modules: [{
        id: ADMIN_MODULE_ID,
        version: ADMIN_MODULE_VERSION,
        host_contract_version: MODULE_HOST_CONTRACT_VERSION,
        sha256: ADMIN_MODULE_SHA256,
        role
      }]
    });
    const proof = await app.inject({
      method: "GET",
      url: "/v1/modules/wai-admin/proof",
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
      method: "GET", url: "/v1/modules/wai-admin/proof", headers: { authorization: `Bearer ${TOKEN}` }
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
    method: "GET", url: "/v1/modules/wai-admin/proof", headers: { authorization: `Bearer ${TOKEN}` }
  });
  assert.equal(proof.statusCode, 403);
  await app.close();
});

test("generic code endpoint authenticates, authorizes and serves the exact pinned ESM", async () => {
  for (const role of ["administrator", "maintainer"] as const) {
    const app = await buildApp({ config, database: discoveryDatabase([900001]), logger: false,
      modules: moduleDiscoveryConfig({ WAI_ADMIN_MODULE_ENTITLEMENTS: `900001:${role}` }) });
    try {
      const url = `/v1/modules/${ADMIN_MODULE_ID}/${ADMIN_MODULE_VERSION}/code`;
      assert.equal((await app.inject({ method: "GET", url })).statusCode, 401);
      const response = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${TOKEN}` } });
      assert.equal(response.statusCode, 200);
      assert.match(String(response.headers["content-type"]), /^text\/javascript/);
      assert.equal(response.headers["cache-control"], "private, no-store");
      assert.equal(response.headers["x-content-type-options"], "nosniff");
      assert.equal(createHash("sha256").update(response.body).digest("hex"), ADMIN_MODULE_SHA256);
      assert.match(response.body, /export default module/);
      const exported = (await import(`data:text/javascript;base64,${Buffer.from(response.body).toString("base64")}`)).default;
      assert.equal(exported.id, ADMIN_MODULE_ID);
      assert.equal(exported.version, ADMIN_MODULE_VERSION);
      assert.equal(exported.hostContractVersion, MODULE_HOST_CONTRACT_VERSION);
      assert.equal(typeof exported.mount, "function");
      assert.doesNotMatch(response.body, /Authorization|credential|token/i);
      for (const path of [`/v1/modules/unknown/${ADMIN_MODULE_VERSION}/code`, `/v1/modules/${ADMIN_MODULE_ID}/wrong/code`]) {
        const denied = await app.inject({ method: "GET", url: path, headers: { authorization: `Bearer ${TOKEN}` } });
        assert.equal(denied.statusCode, 403);
        assert.doesNotMatch(denied.body, /export default|Admin WAI/);
      }
    } finally { await app.close(); }
  }
});

test("ordinary, ambiguous and revoked credentials cannot download code directly", async () => {
  for (const fixture of [{ players: [900099], active: true }, { players: [900001, 900002], active: true }, { players: [900001], active: false }]) {
    const app = await buildApp({ config, database: discoveryDatabase(fixture.players, fixture.active), logger: false,
      modules: moduleDiscoveryConfig({ WAI_ADMIN_MODULE_ENTITLEMENTS: "900001:maintainer" }) });
    try {
      const response = await app.inject({ method: "GET", url: `/v1/modules/${ADMIN_MODULE_ID}/${ADMIN_MODULE_VERSION}/code`,
        headers: { authorization: `Bearer ${TOKEN}` } });
      assert.equal(response.statusCode, fixture.active ? 403 : 401);
      assert.doesNotMatch(response.body, /export default|Admin WAI/);
    } finally { await app.close(); }
  }
});
