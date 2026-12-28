import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

import { Pool } from "pg";

import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";
import { detailPeriod, eraPeriod } from "./status-contract.ts";

const HOUR = 3_600_000;

function parisWallTime(instant: number): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date(instant)).map(part => [part.type, part.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}:${parts.second}`;
}

test("status, estimate and army ledger only expose the current era on PostgreSQL 17", {
  skip: !process.env.DATABASE_URL
}, async () => {
  const cluster = new Pool({ connectionString: process.env.DATABASE_URL });
  const name = `wai_era_test_${process.pid}`;
  const role = `wai_era_api_${process.pid}`;
  await cluster.query(`create database ${name}`);
  const adminUrl = new URL(process.env.DATABASE_URL!); adminUrl.pathname = `/${name}`;
  const admin = new Pool({ connectionString: adminUrl.toString() });
  const apiUrl = new URL(adminUrl); apiUrl.username = role; apiUrl.password = "era_test_only";
  const pool = new Pool({ connectionString: apiUrl.toString(), max: 4 });
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  const player = 930001, target = 930002, token = "e".repeat(64), alliance = 930100;
  try {
    const directory = new URL("../../postgres/migrations/", import.meta.url);
    for (const migration of (await readdir(directory)).filter(file => file.endsWith(".sql")).sort()) {
      await admin.query(await readFile(new URL(migration, directory), "utf8"));
    }
    const seeded = await admin.query("select number, starts_at from wai_internal.eras");
    assert.deepEqual(seeded.rows, [{ number: 27, starts_at: new Date("2026-12-23T23:41:16Z") }]);

    const now = Date.now(), start = now - 48 * HOUR;
    await admin.query("delete from wai_internal.eras");
    await admin.query("insert into wai_internal.eras(number,starts_at) values(1,$1),(2,$2),(3,$3)",
      [new Date(now - 1000 * HOUR), new Date(start), new Date(now + 1000 * HOUR)]);
    await admin.query(`create role ${role} login password 'era_test_only'; grant wai_app to ${role}`);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)", [hashBearerToken(token)]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,$2,$3)",
      [hashBearerToken(token), player, `id:${alliance}`]);
    app = await buildApp({
      config: parseConfig({ DATABASE_URL: apiUrl.toString(), WAI_ALLOWED_ORIGIN: "https://waar.me" }),
      database: pool, logger: false
    });
    const call = async (url: string, payload: object) => {
      const response = await app!.inject({ method: "POST", url, headers: { authorization: `Bearer ${token}` }, payload });
      assert.equal(response.statusCode, 200, response.body);
      return response.json();
    };
    const identity = {
      schema_version: 1, source_player: { id: player, name: "Joueur" },
      source_alliance: { id: alliance, name: "Alliance" }, client: { version: "3.0.0-rc.32" }
    };
    const status = () => call("/v1/status", identity);
    const detail = async () =>
      (await call("/v1/status", { ...identity, action: "evolution_detail", period: "56d", time_zone: "Europe/Paris" })).detail;
    const estimate = () => call("/v1/modules/wai-estimate/api/calculate", { source_player_id: player, target_id: target });
    const ledger = () => call("/v1/modules/wai-army-ledger/api/context", { source_player_id: player });

    const army = (id: string, at: number, attack: number) => admin.query(
      `insert into public.army_snapshots_v2(event_id,source_player_id,alliance_key,observed_at,attaque,defense,barracks_level,barracks_multiplier)
       values($1,$2,$3,$4,$5,$5,2,1.1)`, [id, player, `id:${alliance}`, new Date(at), attack]);
    const mine = (id: string, at: number, production: number) => admin.query(
      `insert into public.mine_snapshots_v2(event_id,source_player_id,alliance_key,observed_at,production_h,taxes,production_prisonniers_h,pertes_prisonniers_h)
       values($1,$2,$3,$4,$5,0,0,0)`, [id, player, `id:${alliance}`, new Date(at), production]);
    const spy = (report: number, at: number, population: number) => admin.query(
      `insert into public.spy_reports_v2(source_player_id,report_id,event_id,alliance_key,occurred_at,observed_at,cible,cible_id,population)
       values($1,$2,$3,$4,$5,$6,'Cible',$7,$8)`,
      [player, report, `spy:${report}`, `id:${alliance}`, parisWallTime(at), new Date(at), target, population]);
    const combat = (report: number, occurredAt: string, observedAt: number, archers: number) => admin.query(
      `insert into public.combat_reports_v2(source_player_id,report_id,event_id,alliance_key,occurred_at,observed_at,direction,
         attaquant,attaquant_id,defenseur,defenseur_id,resultat_source,vainqueur,perdant,pertes_defenseur_soldats,
         pertes_defenseur_lanciers,pertes_defenseur_archers,pertes_defenseur_chevaliers)
       values($1,$2,$3,$4,$5,$6,'attaque','Joueur',$1,'Cible',$7,'victoire','Joueur','Cible',10,0,$8,0)`,
      [player, report, `combat:${report}`, `id:${alliance}`, occurredAt, new Date(observedAt), target, archers]);

    // Previous era only: nothing must leak.
    const before = start - HOUR, after = start + HOUR;
    await army("army:old", before, 111); await mine("mine:old", before, 11);
    await spy(1, before, 500); await combat(2, parisWallTime(before), before, 90);
    // Collected during the current era, but fought during the previous one.
    await combat(3, parisWallTime(before), after, 90);
    let current = await status();
    assert.deepEqual(current.evolution.army, []);
    assert.deepEqual(current.evolution.mining, []);
    assert.deepEqual(current.evolution.combats, []);
    assert.equal(current.stats.totalReports, 0);
    assert.equal((await detail()).combatEvents.length, 0);
    assert.equal((await estimate()).reason, "Aucun espionnage accessible");
    assert.equal((await ledger()).barracks, null);
    // A late report from the previous era must not invalidate a more recent army confirmation.
    await call("/v1/status", { ...identity, observations: { army: { observed_at: new Date(start + HOUR / 2).toISOString() } } });
    assert.notEqual((await status()).currentPlayer.knowledge.army.reason, "combat_since_snapshot");

    await army("army:new", after, 222); await mine("mine:new", after, 22);
    await spy(4, after, 100); await combat(5, parisWallTime(after), after, 0);
    // A malformed date falls back to the collection time and must not break the query.
    await combat(6, "99/99/9999 99:99", after, 0);
    current = await status();
    assert.deepEqual(current.evolution.army.map((point: { offense: number }) => point.offense), [222]);
    assert.deepEqual(current.evolution.mining.map((point: { net: number }) => point.net), [22]);
    assert.deepEqual(current.stats.player, { spyReports: 1, combatReports: 2 });
    assert.deepEqual(current.stats.alliance, { spyReports: 1, combatReports: 2 });
    assert.equal(current.stats.totalReports, 3);
    assert.equal(current.currentPlayer.knowledge.army.reason, "combat_since_snapshot");
    const bucketCount = () => eraPeriod(detailPeriod("56d"), start, "Europe/Paris").bucketCount;
    const earliest = bucketCount();
    const evolution = await detail();
    assert.equal(evolution.period.key, "56d");
    // Midnight may pass during the request.
    assert.ok([earliest, bucketCount()].includes(evolution.period.bucketCount));
    assert.ok(evolution.period.bucketCount <= 4);
    assert.deepEqual(evolution.army.map((point: { offense: number }) => point.offense), [222]);
    assert.deepEqual(evolution.combatEvents.map((event: { reportId: number }) => event.reportId).sort(), [5, 6]);
    const estimation = await estimate();
    assert.equal(estimation.source_spy_report_id, 4);
    assert.equal(estimation.estimate.composition.archers, 0);
    assert.deepEqual([...estimation.estimate.evidence.report_ids].sort(), [5, 6]);
    assert.equal((await ledger()).barracks.level, 2);

    // Without a registered era, the whole history stays available and nothing was deleted.
    await admin.query("delete from wai_internal.eras");
    assert.equal((await status()).stats.totalReports, 6);
    const unfiltered = await detail();
    assert.equal(unfiltered.period.bucketCount, 56);
    assert.equal(unfiltered.combatEvents.length, 4);
    await assert.rejects(() => pool.query("insert into wai_internal.eras(number,starts_at) values(9,now())"));
  } finally {
    await app?.close();
    await pool.end().catch(() => {});
    await admin.end();
    await cluster.query(`drop database if exists ${name}`);
    await cluster.query(`drop role if exists ${role}`);
    await cluster.end();
  }
});
