import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { Pool } from "pg";

import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";

const adminDatabaseUrl = process.env.DATABASE_URL;
const token = "fixture-fastify-ingest-token";
const playerId = 900001;
const allianceId = 900100;

function envelope(events: readonly unknown[], sourcePlayerId = playerId) {
  return {
    schema_version: 2,
    source_player: { id: sourcePlayerId, name: `Joueur ${sourcePlayerId}` },
    source_alliance: { id: allianceId, name: "Alliance Fixture" },
    events
  };
}

test("Fastify ingest preserves auth, idempotency, conflicts, names and atomic rollback", {
  skip: !adminDatabaseUrl
}, async () => {
  assert.ok(adminDatabaseUrl);
  const admin = new Pool({ connectionString: adminDatabaseUrl });
  const migration = await readFile(new URL("../../postgres/migrations/0001_wai_v2_baseline.sql", import.meta.url), "utf8");
  await admin.query(migration);
  await admin.query("create role wai_api_test login password 'wai_api_test_only'");
  await admin.query("grant wai_app to wai_api_test");
  await admin.query(
    "insert into public.ingestion_credentials (token_hash) values ($1)",
    [hashBearerToken(token)]
  );
  await admin.query(
    `insert into public.ingestion_credential_scopes (token_hash, source_player_id, alliance_key)
     values ($1, $2, $3)`,
    [hashBearerToken(token), playerId, `id:${allianceId}`]
  );

  const appUrl = new URL(adminDatabaseUrl);
  appUrl.username = "wai_api_test";
  appUrl.password = "wai_api_test_only";
  const appPool = new Pool({ connectionString: appUrl.toString(), max: 2 });
  const app = await buildApp({
    config: parseConfig({ DATABASE_URL: appUrl.toString(), WAI_ALLOWED_ORIGIN: "https://waar.me" }),
    database: appPool,
    logger: false
  });

  const call = async (body: object, bearer: string | null = token) => await app.inject({
    method: "POST",
    url: "/v1/ingest",
    ...(bearer ? { headers: { authorization: `Bearer ${bearer}`, origin: "https://waar.me" } } : {}),
    payload: body
  });

  try {
    assert.equal((await call(envelope([]), null)).statusCode, 401);
    assert.equal((await call({ schema_version: 1 }, "unknown")).statusCode, 401);
    assert.equal((await call(envelope([], playerId + 1))).statusCode, 403);

    const observedAt = "2026-08-14T12:00:00.000Z";
    const mine = {
      event_id: "mine:stable",
      kind: "mine",
      observed_at: observedAt,
      data: { niveau: 1, production_h: 10 }
    };
    const first = await call(envelope([mine]));
    assert.equal(first.statusCode, 200, first.body);
    assert.deepEqual(first.json(), {
      ok: true,
      accepted: 1,
      duplicates: 0,
      conflicts: 0,
      results: [{ event_id: "mine:stable", status: "ingested" }]
    });
    const storedName = await admin.query<{ source_player_name: string | null }>(
      "select source_player_name from public.raw_events_v2 where event_id = $1",
      [`${playerId}:mine:stable`]
    );
    assert.equal(storedName.rows[0]?.source_player_name, null);

    const duplicate = await call(envelope([mine]));
    assert.equal(duplicate.statusCode, 200, duplicate.body);
    assert.equal(duplicate.json().results[0].status, "already_known");
    const conflict = await call(envelope([{ ...mine, data: { niveau: 2, production_h: 20 } }]));
    assert.equal(conflict.statusCode, 200, conflict.body);
    assert.equal(conflict.json().results[0].status, "conflict");

    const rollbackMine = {
      event_id: "mine:rollback",
      kind: "mine",
      observed_at: observedAt,
      data: { niveau: 3, production_h: 30 }
    };
    const invalidCombat = {
      event_id: "combat:invalid",
      kind: "combat",
      observed_at: observedAt,
      data: { attaquant: "A", defenseur: "B" }
    };
    const failed = await call(envelope([rollbackMine, invalidCombat]));
    assert.equal(failed.statusCode, 400, failed.body);
    const retried = await call(envelope([rollbackMine]));
    assert.equal(retried.statusCode, 200, retried.body);
    assert.equal(retried.json().accepted, 1);

    const named = await call({
      ...envelope([{ ...mine, event_id: "mine:named" }]),
      source_player: { id: playerId, name: "Joueur Fixture" }
    });
    assert.equal(named.statusCode, 200, named.body);
    const realName = await admin.query<{ source_player_name: string | null }>(
      "select source_player_name from public.raw_events_v2 where event_id = $1",
      [`${playerId}:mine:named`]
    );
    assert.equal(realName.rows[0]?.source_player_name, "Joueur Fixture");
  } finally {
    await app.close();
    await admin.end();
  }
});
