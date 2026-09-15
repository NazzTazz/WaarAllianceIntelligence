import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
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
  for (const name of [
    "0001_wai_v2_baseline.sql",
    "0002_automatic_installation_registration.sql",
    "0003_personal_report_scope_access.sql"
  ]) {
    const migration = await readFile(new URL(`../../postgres/migrations/${name}`, import.meta.url), "utf8");
    await admin.query(migration);
  }
  const testRole = `wai_api_test_${process.pid}`;
  await admin.query(`create role ${testRole} login password 'wai_api_test_only'`);
  await admin.query(`grant wai_app to ${testRole}`);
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
  appUrl.username = testRole;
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
  const hoursAgo = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString();

  try {
    // Exercise the actual operator script and psql against this empty test DB.
    // Docker transport is adapted locally; SQL, randomness and hashing are real.
    if (process.env.WAI_TEST_OPERATOR === "1") {
      const execute = promisify(execFile);
      const script = fileURLToPath(new URL("../../../ops/wai/provision-player.sh", import.meta.url));
      const transport = `
docker() {
  if [[ $1 == ps ]]; then printf 'isolated-postgres\\n'; return; fi
  [[ $1 == exec && $2 == -i && $3 == isolated-postgres ]] || return 1
  shift 7
  psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"
}
export -f docker
bash "$@"`;
      const provision = async (collisionToken?: string) => {
        const generator = collisionToken ? `
openssl() { if [[ $1 == rand ]]; then printf '%s' "$TEST_COLLISION_TOKEN"; else command openssl "$@"; fi; }
export -f openssl
` : "";
        const result = await execute(process.env.WAI_TEST_BASH ?? "bash", ["-c", generator + transport, "operator-test", script, "900080", "900100"], {
          env: { ...process.env, ...(collisionToken ? { TEST_COLLISION_TOKEN: collisionToken } : {}) }
        });
        const manualToken = result.stdout.split(/\r?\n/).find((line) => /^[0-9a-f]{64}$/.test(line));
        assert.ok(manualToken, "operator must emit a token after commit");
        return manualToken;
      };
      const firstToken = await provision();
      const secondToken = await provision();
      assert.notEqual(firstToken, secondToken);
      await assert.rejects(() => provision(firstToken));
      const credentials = await admin.query(
        `select c.token_hash, s.source_player_id::text, s.alliance_key
         from public.ingestion_credentials c join public.ingestion_credential_scopes s using (token_hash)
         where s.source_player_id = 900080`
      );
      assert.equal(credentials.rowCount, 2);
      for (const row of credentials.rows) {
        assert.ok([hashBearerToken(firstToken), hashBearerToken(secondToken)].includes(row.token_hash));
        assert.equal(row.alliance_key, "id:900100");
      }
      const operatorCall = async (url: string, payload: object, bearer = firstToken) => await app.inject({
        method: "POST", url, headers: { authorization: `Bearer ${bearer}` }, payload
      });
      const identity = { source_player: { id: 900080 }, source_alliance: { id: 900100 } };
      const confirmed = await operatorCall("/v1/register", { schema_version: 1, ...identity });
      assert.equal(confirmed.statusCode, 200, confirmed.body);
      assert.equal(confirmed.json().registered, false);
      assert.equal((await operatorCall("/v1/ingest", { schema_version: 2, ...identity, events: [{
        event_id: "mine:manual", kind: "mine", observed_at: hoursAgo(1), data: { niveau: 1, production_h: 10 }
      }] })).statusCode, 200);
      assert.equal((await operatorCall("/v1/status", { schema_version: 1, action: "status", ...identity })).statusCode, 200);
      assert.equal((await operatorCall("/v1/register", {
        schema_version: 1, ...identity, source_player: { id: 900081 }
      })).statusCode, 403);
      // A scope insertion failure must roll back the preceding credential insert.
      await admin.query(`create function public.test_reject_manual_scope() returns trigger language plpgsql as $$
        begin if new.source_player_id = 900080 then raise exception 'synthetic scope failure'; end if; return new; end $$`);
      await admin.query(`create trigger test_reject_manual_scope before insert on public.ingestion_credential_scopes
        for each row execute function public.test_reject_manual_scope()`);
      const before = await admin.query("select count(*)::int as n from public.ingestion_credentials");
      await assert.rejects(() => provision());
      const after = await admin.query("select count(*)::int as n from public.ingestion_credentials");
      assert.equal(after.rows[0].n, before.rows[0].n);
      await admin.query("drop trigger test_reject_manual_scope on public.ingestion_credential_scopes");
      await admin.query("drop function public.test_reject_manual_scope()");
      await admin.query("update public.ingestion_credentials set active = false where token_hash = $1", [hashBearerToken(firstToken)]);
      assert.equal((await operatorCall("/v1/register", { schema_version: 1, ...identity })).statusCode, 401);
      assert.equal((await operatorCall("/v1/ingest", { schema_version: 2, ...identity, events: [] })).statusCode, 401);
      assert.equal((await operatorCall("/v1/status", { schema_version: 1, action: "status", ...identity })).statusCode, 401);
      assert.equal((await operatorCall("/v1/simulate", { requests: [{ attacker_id: 900080, target_id: 900081 }] })).statusCode, 401);
      assert.equal((await operatorCall("/v1/register", { schema_version: 1, ...identity }, secondToken)).statusCode, 200);
      const thirdToken = await provision();
      const documentation = await readFile(new URL("../../../ops/wai/CREDENTIALS.md", import.meta.url), "utf8");
      const recipes = [...documentation.matchAll(/```sql\r?\n([\s\S]*?)```/g)].map((match) => match[1]);
      assert.equal(recipes.length, 4);
      const [revokeInstallation, revokeScope, changeAlliance, audit] = recipes;
      assert.ok(revokeInstallation && revokeScope && changeAlliance && audit);
      const recipe = async (sql: string, hash: string) => await new Promise<void>((resolve, reject) => {
        const child = spawn("psql", [adminDatabaseUrl, "-X", "-q", "-v", "ON_ERROR_STOP=1",
          "-v", `token_hash=${hash}`, "-v", "player_id=900080", "-v", "new_scope=id:900101", "-v", "scope=id:900101"]);
        let errors = "";
        child.stdout.resume();
        child.stderr.on("data", (data: Buffer) => { errors += data.toString(); });
        child.on("error", reject);
        child.on("close", (code) => { if (code === 0) resolve(); else reject(new Error(errors)); });
        child.stdin.end(sql);
      });
      await recipe(audit, hashBearerToken(secondToken)); // Read-only audit.
      await assert.rejects(() => recipe(changeAlliance, hashBearerToken(firstToken))); // Revoked credential stays revoked.
      await recipe(changeAlliance, hashBearerToken(secondToken));
      const newIdentity = { ...identity, source_alliance: { id: 900101 } };
      assert.equal((await operatorCall("/v1/register", { schema_version: 1, ...newIdentity }, secondToken)).statusCode, 200);
      assert.equal((await operatorCall("/v1/register", { schema_version: 1, ...identity }, secondToken)).statusCode, 403);
      assert.equal((await operatorCall("/v1/register", { schema_version: 1, ...identity }, thirdToken)).statusCode, 403);
      await recipe(revokeScope, hashBearerToken(secondToken));
      assert.equal((await operatorCall("/v1/register", { schema_version: 1, ...newIdentity }, secondToken)).statusCode, 403);
      const active = await admin.query("select active from public.ingestion_credentials where token_hash = $1", [hashBearerToken(secondToken)]);
      assert.equal(active.rows[0].active, true);
      await recipe(revokeInstallation, hashBearerToken(secondToken));
      assert.equal((await operatorCall("/v1/register", { schema_version: 1, ...newIdentity }, secondToken)).statusCode, 401);
      const retained = await admin.query("select count(*)::int as n from public.raw_events_v2 where source_player_id = 900080");
      assert.equal(retained.rows[0].n, 1);
      // Remove only synthetic data created by this subflow, keeping existing count assertions intact.
      await admin.query("delete from public.raw_events_v2 where source_player_id = 900080");
      await admin.query("delete from public.mine_snapshots_v2 where source_player_id = 900080");
      await admin.query("delete from public.player_knowledge_v2 where player_id = 900080");
    }
    assert.equal((await call(envelope([]), null)).statusCode, 401);
    assert.equal((await call({ schema_version: 1 }, "unknown")).statusCode, 401);
    assert.equal((await call(envelope([], playerId + 1))).statusCode, 403);

    const observedAt = hoursAgo(4);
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

    const reports = await call(envelope([
      {
        event_id: "spy:status",
        kind: "spy",
        observed_at: hoursAgo(3),
        data: { report_id: 9910002, cible: "Cible", cible_id: 900010, or: 100, population: 20, glwaare: 1 }
      },
      {
        event_id: "combat:status",
        kind: "combat",
        observed_at: hoursAgo(2),
        data: {
          report_id: 9910001,
          attaquant: "Joueur Fixture",
          attaquant_id: playerId,
          defenseur: "Adversaire",
          defenseur_id: 900010,
          resultat_source: "victoire",
          butin_or: 50,
          glwaare: 2,
          pertes_attaquant: { soldats: 3 },
          pertes_defenseur: { soldats: 4 }
        }
      },
      {
        event_id: "army:status",
        kind: "army",
        observed_at: observedAt,
        data: {
          soldats: 4,
          lanciers: 3,
          archers: 2,
          chevaliers: 1,
          attaque: 999_999,
          defense: 888_888,
          moral: 110,
          boosted: true,
          barracks_level: 4
        }
      }
    ]));
    assert.equal(reports.statusCode, 200, reports.body);
    const storedPower = await admin.query<{ attaque: string; defense: string }>(
      "select attaque, defense from public.army_snapshots_v2 where event_id = $1",
      [`${playerId}:army:status`]
    );
    assert.deepEqual(
      { attaque: Number(storedPower.rows[0]?.attaque), defense: Number(storedPower.rows[0]?.defense) },
      { attaque: 554, defense: 444 }
    );

    const statusBody = {
      schema_version: 1,
      source_player: { id: playerId, name: `Joueur ${playerId}` },
      source_alliance: { id: allianceId, name: "Alliance Fixture" },
      client: { version: "3.0.0-rc.14" },
      observations: {
        identity: { observed_at: hoursAgo(1) },
        alliance: { observed_at: hoursAgo(1) },
        army: { observed_at: observedAt, fingerprint: "army-fixture" }
      }
    };
    const status = await app.inject({
      method: "POST",
      url: "/v1/status",
      headers: { authorization: `Bearer ${token}`, origin: "https://waar.me" },
      payload: statusBody
    });
    assert.equal(status.statusCode, 200, status.body);
    const statusPayload = status.json();
    const rc23Status = await app.inject({method:'POST',url:'/v1/status',headers:{authorization:`Bearer ${token}`},payload:{...statusBody,client:{version:'3.0.0-rc.23'}}});
    assert.equal(rc23Status.statusCode,200,rc23Status.body);
    assert.equal(rc23Status.json().connection.serverVersion,'5');
    assert.equal(rc23Status.json().client.updateRequired,false);
    assert.equal(statusPayload.currentPlayer.name, "Joueur Fixture");
    assert.deepEqual(statusPayload.stats.player, { spyReports: 1, combatReports: 1 });
    assert.deepEqual(statusPayload.stats.alliance, { spyReports: 1, combatReports: 1 });
    assert.equal(statusPayload.stats.totalReports, 2);
    assert.equal(statusPayload.currentPlayer.knowledge.army.status, "fresh");

    const persistedName = await admin.query<{ player_name: string | null }>(
      "select player_name from public.player_knowledge_v2 where player_id = $1 and alliance_key = $2",
      [playerId, `id:${allianceId}`]
    );
    assert.equal(persistedName.rows[0]?.player_name, "Joueur Fixture");

    const invalidated = await app.inject({
      method: "POST",
      url: "/v1/status",
      headers: { authorization: `Bearer ${token}` },
      payload: { ...statusBody, observations: {} }
    });
    assert.equal(invalidated.statusCode, 200, invalidated.body);
    assert.equal(invalidated.json().currentPlayer.knowledge.army.reason, "combat_since_snapshot");

    const detail = await app.inject({
      method: "POST",
      url: "/v1/status",
      headers: { authorization: `Bearer ${token}` },
      payload: { ...statusBody, action: "evolution_detail", period: "24h", time_zone: "Europe/Paris" }
    });
    assert.equal(detail.statusCode, 200, detail.body);
    assert.equal(detail.json().detail.period.timeZone, "Europe/Paris");
    assert.equal(detail.json().detail.army.at(-1).offense, 554);
    assert.equal(detail.json().detail.army.at(-1).defense, 444);
    assert.match(detail.json().detail.combats[0].bucket, /^\d{4}-\d{2}-\d{2}T\d{2}:00$/);
    assert.equal(detail.json().detail.combatEvents[0].losses, 3);

    const simulation = await app.inject({
      method: "POST",
      url: "/v1/simulate",
      headers: { authorization: `Bearer ${token}`, origin: "https://waar.me" },
      payload: {
        mode: "summary",
        weather: "clear",
        requests: [{ attacker_id: playerId, target_id: 900010, viewed_report_id: 9910000 }]
      }
    });
    assert.equal(simulation.statusCode, 200, simulation.body);
    const simulationResult = simulation.json().results[`${playerId}:900010:9910000`];
    assert.equal(simulationResult.source_spy_report_id, 9910002);
    assert.equal(simulationResult.attacker.name, "Joueur Fixture");
    assert.equal(simulationResult.intelligence.newer.origin, "personal");
    assert.equal(simulationResult.intelligence.composition.origin, "combat_reports");
    assert.equal(simulationResult.simulation.attacker_attack, 1279);
    assert.equal(simulationResult.attacker.moral, 110);
    assert.equal(simulationResult.attacker.boosted, true);
    assert.equal(simulationResult.attacker.barracks_level, 4);
    assert.equal(simulationResult.attacker.barracks_multiplier, 1.05);

    const boskanReports = await call(envelope([
      {
        event_id: "spy:boskan",
        kind: "spy",
        observed_at: hoursAgo(1),
        data: { report_id: 9910030, cible: "Boskan", cible_id: 900050, population: 12000 }
      },
      {
        event_id: "combat:boskan:1",
        kind: "combat",
        observed_at: hoursAgo(1),
        data: {
          report_id: 9910031,
          attaquant: "Boskan",
          attaquant_id: null,
          defenseur: "Joueur Fixture",
          defenseur_id: playerId,
          pertes_attaquant: { soldats: 70, lanciers: 0, archers: 0, chevaliers: 0 },
          pertes_defenseur: { soldats: 1 }
        }
      },
      {
        event_id: "combat:boskan:2",
        kind: "combat",
        observed_at: hoursAgo(1),
        data: {
          report_id: 9910032,
          attaquant: "Joueur Fixture",
          attaquant_id: playerId,
          defenseur: " BOSKAN   ",
          defenseur_id: null,
          pertes_attaquant: { soldats: 1 },
          pertes_defenseur: { soldats: 60, lanciers: 0, archers: 0, chevaliers: 0 }
        }
      }
    ]));
    assert.equal(boskanReports.statusCode, 200, boskanReports.body);
    const boskanSimulation = await app.inject({
      method: "POST",
      url: "/v1/simulate",
      headers: { authorization: `Bearer ${token}`, origin: "https://waar.me" },
      payload: {
        requests: [{
          attacker_id: playerId,
          target_id: 900050,
          defender_mode: "npc",
          defender_population: 12000
        }]
      }
    });
    assert.equal(boskanSimulation.statusCode, 200, boskanSimulation.body);
    const boskanResult = boskanSimulation.json().results[`${playerId}:900050:npc:12000`];
    assert.deepEqual(boskanResult.inference.composition, {
      soldats: 12000,
      lanciers: 0,
      archers: 0,
      chevaliers: 0
    });
    assert.equal(boskanResult.inference.kind, "inferred");
    assert.equal(boskanResult.inference.confidence, "haute");
    assert.notEqual(boskanResult.inference.confidence, "exacte");

    const nextAllianceId = allianceId + 1;
    const switchRequest = {
      method: "POST" as const,
      url: "/v1/register",
      headers: { authorization: `Bearer ${token}`, origin: "https://waar.me" },
      payload: {
        schema_version: 1,
        source_player: { id: playerId },
        source_alliance: { id: nextAllianceId }
      }
    };
    const deniedSwitch = await app.inject(switchRequest);
    assert.equal(deniedSwitch.statusCode, 403, deniedSwitch.body);
    const unchangedScopes = await admin.query<{ alliance_key: string }>(
      `select alliance_key from public.ingestion_credential_scopes
        where token_hash = $1 and source_player_id = $2 and active`,
      [hashBearerToken(token), playerId]
    );
    assert.deepEqual(unchangedScopes.rows.map(row => row.alliance_key), [`id:${allianceId}`]);
    // Only the operator connection may provision the verified alliance change.
    await admin.query("select public.wai_register_credential($1, $2, $3)",
      [hashBearerToken(token), playerId, nextAllianceId]);
    const switched = await app.inject(switchRequest);
    assert.equal(switched.statusCode, 200, switched.body);
    assert.equal(switched.json().alliance_key, `id:${nextAllianceId}`);
    const activeScopes = await admin.query<{ alliance_key: string }>(
      `select alliance_key from public.ingestion_credential_scopes
        where token_hash = $1 and source_player_id = $2 and active`,
      [hashBearerToken(token), playerId]
    );
    assert.deepEqual(activeScopes.rows.map((row) => row.alliance_key), [`id:${nextAllianceId}`]);

    const switchedStatusBody = {
      ...statusBody,
      source_alliance: { id: nextAllianceId, name: "Nouvelle Alliance" }
    };
    const switchedStatus = await app.inject({
      method: "POST",
      url: "/v1/status",
      headers: { authorization: `Bearer ${token}` },
      payload: switchedStatusBody
    });
    assert.equal(switchedStatus.statusCode, 200, switchedStatus.body);
    assert.deepEqual(switchedStatus.json().stats.player, { spyReports: 2, combatReports: 3 });
    assert.deepEqual(switchedStatus.json().stats.alliance, { spyReports: 0, combatReports: 0 });
    assert.equal(switchedStatus.json().evolution.army.at(-1).offense, 554);

    const switchedDetail = await app.inject({
      method: "POST",
      url: "/v1/status",
      headers: { authorization: `Bearer ${token}` },
      payload: { ...switchedStatusBody, action: "evolution_detail", period: "24h" }
    });
    assert.equal(switchedDetail.statusCode, 200, switchedDetail.body);
    assert.equal(switchedDetail.json().detail.army.at(-1).offense, 554);
    assert.equal(switchedDetail.json().detail.combatEvents[0].reportId, 9910001);

    const simulate = async (bearer: string, attackerId: number, targetId: number) => await app.inject({
      method: "POST",
      url: "/v1/simulate",
      headers: { authorization: `Bearer ${bearer}` },
      payload: { requests: [{ attacker_id: attackerId, target_id: targetId }] }
    });
    const personalAfterSwitch = await simulate(token, playerId, 900010);
    assert.equal(personalAfterSwitch.statusCode, 200, personalAfterSwitch.body);
    assert.equal(personalAfterSwitch.json().results[`${playerId}:900010`].source_spy_report_id, 9910002);

    await admin.query(
      `insert into public.spy_reports_v2 (
         source_player_id, report_id, event_id, alliance_key, observed_at,
         cible, cible_id, population
       ) values ($1, 9910005, 'foreign:spy:9910005', 'id:900300', now(), 'Cible', 900010, 999)`,
      [playerId + 20]
    );
    const foreignSpyExcluded = await simulate(token, playerId, 900010);
    assert.equal(foreignSpyExcluded.statusCode, 200, foreignSpyExcluded.body);
    assert.equal(foreignSpyExcluded.json().results[`${playerId}:900010`].source_spy_report_id, 9910002);

    const allyToken = "fixture-new-alliance-member-token";
    const allyPlayerId = playerId + 2;
    const allyRequest = {
      method: "POST" as const,
      url: "/v1/register",
      headers: { authorization: `Bearer ${allyToken}` },
      payload: {
        schema_version: 1,
        source_player: { id: allyPlayerId },
        source_alliance: { id: nextAllianceId }
      }
    };
    const deniedAlly = await app.inject(allyRequest);
    assert.equal(deniedAlly.statusCode, 401, deniedAlly.body);
    const unknownCredential = await admin.query(
      "select 1 from public.ingestion_credentials where token_hash = $1",
      [hashBearerToken(allyToken)]
    );
    assert.equal(unknownCredential.rowCount, 0);
    await admin.query("select public.wai_register_credential($1, $2, $3)",
      [hashBearerToken(allyToken), allyPlayerId, nextAllianceId]);
    const allyRegistration = await app.inject(allyRequest);
    assert.equal(allyRegistration.statusCode, 200, allyRegistration.body);
    await admin.query(
      `insert into public.army_snapshots_v2 (
         event_id, source_player_id, alliance_key, observed_at,
         soldats, lanciers, archers, chevaliers, attaque, defense
       ) values ('ally:army', $1, $2, now(), 10, 0, 0, 0, 60, 60)`,
      [allyPlayerId, `id:${nextAllianceId}`]
    );
    const noRetroactiveSharing = await simulate(allyToken, allyPlayerId, 900010);
    assert.equal(noRetroactiveSharing.statusCode, 200, noRetroactiveSharing.body);
    assert.equal(noRetroactiveSharing.json().results[`${allyPlayerId}:900010`].source_spy_report_id, undefined);
    assert.equal(noRetroactiveSharing.json().results[`${allyPlayerId}:900010`].label, "Aucun espionnage accessible");

    await admin.query(
      `insert into public.combat_reports_v2 (
         source_player_id, report_id, event_id, alliance_key, observed_at,
         attaquant_id, defenseur_id, pertes_defenseur_soldats
       ) values
         ($1, 9910010, 'foreign:combat:involved', 'id:900300', now(), $2, 900010, 10),
         ($3, 9910011, 'foreign:combat:unrelated', 'id:900300', now(), 900030, 900010, 20)`,
      [900010, playerId, playerId + 20]
    );
    const involvedCombat = await simulate(token, playerId, 900010);
    assert.equal(involvedCombat.statusCode, 200, involvedCombat.body);
    const evidenceReports = involvedCombat.json().results[`${playerId}:900010`].inference.evidence.report_ids;
    assert.ok(evidenceReports.includes(9910010));
    assert.equal(evidenceReports.includes(9910011), false);

    await admin.query(
      `insert into public.spy_reports_v2 (
         source_player_id, report_id, event_id, alliance_key, observed_at,
         cible, cible_id, population
       ) values
         ($1, 9910004, 'alliance:spy:9910004', $2, now(), 'Cible', 900010, 500),
         ($3, 9910020, 'foreign:spy:involved', 'id:900300', now(), 'Joueur Fixture', $4, 100)`,
      [allyPlayerId, `id:${nextAllianceId}`, playerId + 20, playerId]
    );
    await admin.query(
      `insert into public.combat_reports_v2 (
         source_player_id, report_id, event_id, alliance_key, observed_at,
         attaquant_id, defenseur_id, pertes_defenseur_soldats
       ) values ($1, 9910005, 'alliance:combat:9910005', $2, now(), $1, 900010, 10)`,
      [allyPlayerId, `id:${nextAllianceId}`]
    );
    const allianceShared = await simulate(token, playerId, 900010);
    assert.equal(allianceShared.statusCode, 200, allianceShared.body);
    assert.equal(allianceShared.json().results[`${playerId}:900010`].source_spy_report_id, 9910004);

    const unknownModifiers = await simulate(allyToken, allyPlayerId, 900010);
    assert.equal(unknownModifiers.statusCode, 200, unknownModifiers.body);
    const unknownModifierResult = unknownModifiers.json().results[`${allyPlayerId}:900010`];
    assert.equal(unknownModifierResult.simulation.attacker_attack, 60);
    assert.equal(unknownModifierResult.attacker.moral, null);
    assert.equal(unknownModifierResult.attacker.boosted, false);
    assert.equal(unknownModifierResult.attacker.barracks_level, null);
    assert.equal(unknownModifierResult.attacker.barracks_multiplier, 1);
    const involvedSpy = await simulate(token, playerId, playerId);
    assert.equal(involvedSpy.statusCode, 200, involvedSpy.body);
    assert.equal(involvedSpy.json().results[`${playerId}:${playerId}`].source_spy_report_id, 9910020);

    const foreignAttacker = await app.inject({
      method: "POST",
      url: "/v1/simulate",
      headers: { authorization: `Bearer ${token}` },
      payload: { requests: [{ attacker_id: playerId + 1, target_id: 900010 }] }
    });
    assert.equal(foreignAttacker.statusCode, 403, foreignAttacker.body);
    const mixedAttackers = await app.inject({
      method: "POST",
      url: "/v1/simulate",
      headers: { authorization: `Bearer ${token}` },
      payload: { requests: [
        { attacker_id: playerId, target_id: 900010 },
        { attacker_id: playerId + 1, target_id: 900010 }
      ] }
    });
    assert.equal(mixedAttackers.statusCode, 400, mixedAttackers.body);
  } finally {
    await app.close();
    await admin.query(`drop role ${testRole}`);
    await admin.end();
  }
});

