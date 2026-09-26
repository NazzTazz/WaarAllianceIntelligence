import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { Pool } from "pg";
import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";
import { Membership, membershipConfig } from "./membership.ts";
import { membershipFixture, testPolicy } from "./membership.fixture.ts";
import { ADMIN_MODULE_ID, ADMIN_MODULE_VERSION } from "./modules.ts";

async function awaitErrorEvent(admin: Pool, requestId: string) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const event = (await admin.query("select player_id from wai_internal.api_error_events where request_id=$1",[requestId])).rows[0];
    if (event) return event;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert.fail(`HTTP error event missing for request ${requestId}`);
}

test("membership configuration caps evidence validity and permits a separate activation kill switch", () => {
  assert.equal(membershipConfig({}), undefined);
  assert.equal(membershipConfig({}, testPolicy)?.ttlSeconds, 900);
  assert.equal(membershipConfig({ WAI_MEMBERSHIP_ENABLED: "0" }, testPolicy), undefined);
  assert.throws(() => membershipConfig({ WAI_MEMBERSHIP_ENABLED: "1" }));
  assert.throws(() => membershipConfig({ WAI_MEMBERSHIP_TTL_SECONDS: "901" }, testPolicy));
  assert.throws(() => membershipConfig({ WAI_MEMBERSHIP_INTERVAL_SECONDS: "0" }, testPolicy));
});

test("verified membership synchronizes installations, isolates lots and survives failures on PostgreSQL 17", {
  skip: !process.env.DATABASE_URL
}, async () => {
  const cluster = new Pool({ connectionString: process.env.DATABASE_URL });
  const name = "wai_membership_test_" + process.pid;
  const role = "wai_membership_api_" + process.pid;
  await cluster.query("create database " + name);
  const adminUrl = new URL(process.env.DATABASE_URL!); adminUrl.pathname = "/" + name;
  const admin = new Pool({ connectionString: adminUrl.toString() });
  const f = await membershipFixture();
  const policy = { ...testPolicy };
  const config = { policy, ttlSeconds: 900, intervalSeconds: 1 };
  const apiUrl = new URL(adminUrl); apiUrl.username = role; apiUrl.password = "membership_test_only";
  const pools: Pool[] = [];
  const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
  const player = 910001, token = "a".repeat(64), second = "b".repeat(64), revoked = "c".repeat(64);
  const hash = hashBearerToken(token);
  const identity = (alliance: number | null, id = player) => ({
    schema_version: 1, source_player: { id }, source_alliance: { id: alliance }
  });
  try {
    const directory = new URL("../../postgres/migrations/", import.meta.url);
    for (const migration of (await readdir(directory)).filter(name => name.endsWith(".sql")).sort()) {
      await admin.query("begin");
      await admin.query(await readFile(new URL(migration, directory), "utf8"));
      await admin.query("commit");
    }
    await admin.query("create role " + role + " login password 'membership_test_only'; grant wai_app to " + role);
    const unused = "f".repeat(64);
    for (const value of [token, second, revoked, unused]) {
      await admin.query("insert into public.ingestion_credentials(token_hash,active) values($1,$2)", [hashBearerToken(value), value !== revoked]);
      await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,$2,'id:910100')",
        [hashBearerToken(value), player]);
    }
    await admin.query("insert into wai_internal.admin_roles(player_id,role) values($1,'maintainer')", [player]);
    for (let i = 0; i < 2; i++) {
      const pool = new Pool({ connectionString: apiUrl.toString(), max: 4 }); pools.push(pool);
      apps.push(await buildApp({ config: parseConfig({ DATABASE_URL: apiUrl.toString(), WAI_ALLOWED_ORIGIN: testPolicy.origin }),
        database: pool, membership: config, waar: f.adapter(), logger: false }));
    }
    const call = (path: string, payload: object, bearer = token, index = 0) => apps[index]!.inject({
      method: "POST", url: "/v1/" + path, headers: { authorization: "Bearer " + bearer }, payload
    });
    const register = (alliance: number | null, bearer = token, index = 0) => call("register", identity(alliance), bearer, index);
    const permitWorker = async () => {
      await admin.query("update wai_internal.membership_worker set next_at=null");
      await admin.query("update wai_internal.membership_proofs set retry_at=null");
    };
    const expireEvidence = async () => {
      await permitWorker();
      await admin.query("update wai_internal.membership_proofs set verified_at=now()-interval '16 minutes'");
    };
    const context = (response: { json(): { membership_revision: string; alliance_key: string } }) => ({
      source_player_id: player, alliance_key: response.json().alliance_key,
      membership_revision: response.json().membership_revision
    });
    const ingest = (alliance: number | null, collection: object, eventId: string, bearer = token) =>
      call("ingest", { ...identity(alliance), schema_version: 2, collection_context: collection, events: [{
        event_id: eventId, kind: "mine", observed_at: new Date().toISOString(), data: { niveau: 1, production_h: 10 }
      }] }, bearer);

    const first = await register(910100);
    assert.equal(first.statusCode, 200, first.body);
    assert.equal(first.json().registered, false);
    const original = context(first);
    assert.equal(f.reads(), 1); assert.equal(f.logins(), 1); assert.equal(f.posts(), 0);
    assert.equal((await register(910100, second, 1)).statusCode, 200);
    assert.equal(f.reads(), 1, "evidence shared between independent API instances");
    assert.equal((await ingest(910100, original, "mine:original")).statusCode, 200);
    const oldClient = await call("ingest", { ...identity(910100), schema_version: 2, events: [] });
    assert.equal(oldClient.statusCode, 426); assert.equal(oldClient.json().error.code, "client_update_required");
    assert.equal((await call("register", identity(910100, player + 1))).statusCode, 403);
    assert.equal((await register(910100, revoked)).statusCode, 401);
    await assert.rejects(() => pools[0]!.query("select public.wai_register_credential($1,$2,$3)", [hash, player, 910101]));
    await assert.rejects(() => pools[0]!.query("update wai_internal.membership_proofs set alliance_key='id:910999'"));

    f.setAlliance(910101); await permitWorker();
    const moved = await register(910101);
    assert.equal(moved.statusCode, 200, moved.body);
    assert.notEqual(moved.json().membership_revision, original.membership_revision);
    const active = await admin.query("select token_hash,alliance_key from public.ingestion_credential_scopes where source_player_id=$1 and active", [player]);
    assert.deepEqual(active.rows.filter(row => row.token_hash !== hashBearerToken(revoked)).map(row => row.alliance_key), ["id:910101", "id:910101", "id:910101"]);
    assert.equal(active.rows.find(row => row.token_hash === hashBearerToken(revoked))?.alliance_key, "id:910100");
    const historical = await admin.query("select alliance_key from public.raw_events_v2 where event_id=$1", [player + ":mine:original"]);
    assert.equal(historical.rows[0].alliance_key, "id:910100");
    await permitWorker();
    assert.equal((await ingest(910100, original, "mine:old-tab")).statusCode, 409);
    assert.equal((await admin.query("select 1 from public.raw_events_v2 where event_id=$1", [player + ":mine:old-tab"])).rowCount, 0);
    assert.equal((await ingest(910101, context(moved), "mine:new")).statusCode, 200);
    assert.equal((await register(910101, unused)).statusCode, 200, "unused operator installation also transitions");
    await permitWorker();
    const dishonest = await register(910999);
    assert.equal(dishonest.statusCode, 200);
    assert.equal(dishonest.json().alliance_key, "id:910101", "declaration does not choose the scope");
    assert.equal((await admin.query("select 1 from public.ingestion_credential_scopes where source_player_id=$1 and alliance_key='id:910999' and active", [player])).rowCount, 0);
    assert.equal((await call("status", identity(910101))).statusCode, 200);
    assert.equal((await call("modules/wai-estimate/api/calculate", { source_player_id: player, target_id: player + 1 })).statusCode, 200);

    await admin.query("insert into wai_internal.admin_alliance_access(alliance_id,blocked) values(910101,true)");
    const denied = await register(910101, second, 1);
    assert.equal(denied.statusCode, 403); assert.equal(denied.json().error.code, "activation_alliance_denied");
    assert.equal(Number((await awaitErrorEvent(admin,denied.json().error.request_id)).player_id),player);
    assert.equal((await ingest(910101, context(moved), "mine:denied")).statusCode, 403);
    await admin.query("insert into wai_internal.admin_player_access(player_id,blocked) values($1,true)", [player]);
    assert.equal((await register(910101)).json().error.code, "activation_account_blocked");
    await admin.query("update wai_internal.admin_player_access set blocked=false where player_id=$1", [player]);
    await admin.query("update wai_internal.admin_alliance_access set blocked=false where alliance_id=910101");
    assert.equal((await register(910101)).statusCode, 200);

    f.setAlliance(null); await permitWorker();
    assert.equal((await register(null)).statusCode, 200);
    // An estimate also checks membership without trusting a declared alliance.
    f.setAlliance(910100); await expireEvidence();
    assert.equal((await call("modules/wai-estimate/api/calculate", { source_player_id: player, target_id: player + 1 })).statusCode, 200);
    const returned = await register(910100); assert.equal(returned.statusCode, 200);
    assert.notEqual(returned.json().membership_revision, original.membership_revision);
    const stale = await ingest(910100, original, "mine:revisited");
    assert.equal(stale.statusCode, 409); assert.equal(stale.json().error.code, "collection_context_stale");

    f.setFailure(true); await expireEvidence();
    const failed = await register(910100);
    assert.equal(failed.statusCode, 503); assert.equal(failed.json().error.code, "membership_pending");
    assert.equal(Number((await awaitErrorEvent(admin,failed.json().error.request_id)).player_id),player);
    assert.equal(failed.headers["retry-after"], "30"); assert.match(String(failed.headers["cache-control"]), /no-store/);
    const reads = f.reads();
    // Remove only the global interval: the per-player backoff must independently
    // prevent another API instance from hitting the failing HTTP endpoint.
    await admin.query("update wai_internal.membership_worker set next_at=null");
    assert.equal((await register(910100, second, 1)).statusCode, 503);
    assert.equal(f.reads(), reads, "shared backoff prevents another worker's scrape");
    const backoff = await admin.query("select failures, retry_at>clock_timestamp() as waiting from wai_internal.membership_proofs where player_id=$1", [player]);
    assert.equal(backoff.rows[0].failures, 1);
    assert.equal(backoff.rows[0].waiting, true);
    await permitWorker();
    assert.equal((await register(910100, second, 1)).statusCode, 503);
    assert.equal(f.reads(), reads + 1, "one new attempt is permitted after backoff expiry");
    assert.equal((await admin.query("select failures from wai_internal.membership_proofs where player_id=$1", [player])).rows[0].failures, 2);
    f.setFailure(false); f.setAmbiguous(true); await permitWorker();
    assert.equal((await register(910100)).statusCode, 503);
    const loginsBeforeExpiry = f.logins();
    f.setAmbiguous(false); f.expire(); await permitWorker();
    assert.equal((await register(910100)).statusCode, 200);
    assert.equal(f.logins(), loginsBeforeExpiry + 1);

    // A worker holding an HTTP request does not retain a database lock.
    await expireEvidence();
    const release = f.pause();
    const held = register(910100);
    // Wait for the persisted reservation rather than depending on request timing.
    for (let i = 0; i < 100; i++) {
      const lease = await admin.query("select lease from wai_internal.membership_proofs where player_id=$1", [player]);
      if (lease.rows[0]?.lease) break;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal((await register(910100, second, 1)).statusCode, 503);
    await admin.query("update public.ingestion_credentials set active=false where token_hash=$1", [hash]);
    release();
    assert.equal((await held).statusCode, 401);
    assert.equal((await register(910100)).statusCode, 401);

    // Expired lease fencing: an old result cannot overwrite a replacement.
    const secondHash = hashBearerToken(second), oldLease = "1".repeat(32), newLease = "2".repeat(32);
    await expireEvidence();
    assert.equal((await pools[1]!.query("select wai_internal.membership_begin($1,$2,null,$3,900,1) as result", [secondHash, player, oldLease])).rows[0].result.state, "reserved");
    await admin.query("update wai_internal.membership_worker set lease_until=now()-interval '1 second',next_at=null");
    await admin.query("update wai_internal.membership_proofs set lease_until=now()-interval '1 second'");
    assert.equal((await pools[1]!.query("select wai_internal.membership_begin($1,$2,null,$3,900,1) as result", [secondHash, player, newLease])).rows[0].result.state, "reserved");
    assert.equal((await pools[1]!.query("select wai_internal.membership_finish($1,$2,'id:910101') as ok", [player, oldLease])).rows[0].ok, false);
    assert.equal((await pools[1]!.query("select wai_internal.membership_finish($1,$2,'id:910100') as ok", [player, newLease])).rows[0].ok, true);

    // An explicitly revoked historical destination scope is never revived.
    await admin.query("update public.ingestion_credential_scopes set active=false where token_hash=$1 and alliance_key='id:910101'", [secondHash]);
    f.setAlliance(910101); await permitWorker();
    assert.equal((await register(910101, second, 1)).statusCode, 403);
    const retired = await admin.query("select active,membership_retired from public.ingestion_credential_scopes where token_hash=$1 and alliance_key='id:910101'", [secondHash]);
    assert.equal(retired.rows[0].active, false); assert.equal(retired.rows[0].membership_retired, false);

    // Historical shared tokens cannot become individual identities.
    const shared = "d".repeat(64), sharedHash = hashBearerToken(shared);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)", [sharedHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,$2,'id:910100'),($1,$3,'id:910100')", [sharedHash, player, player + 1]);
    assert.equal((await register(910100, shared)).statusCode, 403);
    await admin.query("update public.ingestion_credential_scopes set active=false where token_hash=$1 and source_player_id=$2", [sharedHash, player + 1]);
    const sharedHeaders = { authorization: "Bearer " + shared };
    const sharedDiscovery = await apps[0]!.inject({ method: "GET", url: "/v1/modules", headers: sharedHeaders });
    assert.equal(sharedDiscovery.statusCode, 200);
    assert.deepEqual(sharedDiscovery.json().modules, [], "an inactive historical scope still makes the credential shared");
    for (const url of [
      `/v1/modules/${ADMIN_MODULE_ID}/${ADMIN_MODULE_VERSION}/code`,
      `/v1/modules/${ADMIN_MODULE_ID}/proof`
    ]) {
      const response = await apps[0]!.inject({ method: "GET", url, headers: sharedHeaders });
      assert.equal(response.statusCode, 403);
      assert.equal(response.json().error.code, "module_forbidden");
    }
    assert.equal(f.posts(), 0, "membership verification sends no MP");

    // Maintained GM client -> real API -> real PG: an old alliance lot stays
    // local while a new lot is acknowledged under the verified new context.
    const clientPlayer = player + 10, clientToken = "3".repeat(64), clientHash = hashBearerToken(clientToken);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)", [clientHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,$2,'id:910100')", [clientHash, clientPlayer]);
    const dom = new JSDOM('<div id="menu_joueur"><a href="/profil/' + clientPlayer + '">TestPlayer</a></div>');
    const store = new Map<string, unknown>([["credential:" + clientPlayer, clientToken]]);
    store.set("queue:" + clientPlayer, [{ event_id: "mine:legacy-unknown", kind: "mine",
      observed_at: new Date().toISOString(), data: { niveau: 1, production_h: 10 } }]);
    const sandbox = vm.createContext({
      document: dom.window.document,
      accountFrom: () => ({ id: clientPlayer }),
      sourcePlayer: { id: clientPlayer }, sourceAlliance: { id: 910100 },
      sourceArmy: null, lastSimulation: null, waiLastSuccessAt: null, waiStatus: null,
      renderWaiPanel: () => {}, closeStatsView: () => {}, clearContextualModules: () => {}, decorateReportAcks: async () => {},
      CREDENTIAL_KEY: "credential", STATE_KEY_PREFIX: "state", QUEUE_KEY_PREFIX: "queue", MAX_QUEUE: 4000,
      CLIENT_VERSION: "3.0.0-rc.25", REGISTER_API_URL: "https://api.waar-tools.fr/v1/register",
      storageKey: (prefix: string, id: number) => prefix + ":" + id,
      collectorRuntime: { send: async (payload: object) => {
        const response = await apps[0]!.inject({ method: "POST", url: "/v1/modules/wai-collector/api/ingest",
          headers: { authorization: "Bearer " + clientToken }, payload });
        if (response.statusCode >= 400) throw new Error(`HTTP ${response.statusCode}`);
        return response.json() as object;
      } },
      now: () => new Date().toISOString(),
      GM: {
        getValue: async (key: string, fallback: unknown) => store.get(key) ?? fallback,
        setValue: async (key: string, value: unknown) => { store.set(key, value); },
        notification: () => {},
        xmlHttpRequest: async (options: { url: string; data: string; headers: { Authorization: string }; onload: (response: object) => void }) => {
          const response = await apps[0]!.inject({ method: "POST", url: new URL(options.url).pathname,
            headers: { authorization: options.headers.Authorization }, payload: JSON.parse(options.data) as object });
          options.onload({ status: response.statusCode, responseText: response.body });
        }
      }
    });
    const source = await readFile(new URL("../../src/runtime/storage-client.js", import.meta.url), "utf8");
    const application = await readFile(new URL("../../src/runtime/application.js", import.meta.url), "utf8");
    vm.runInContext(source + application.slice(0, application.indexOf("  sourcePlayer = accountFrom(document);")) +
      "\nglobalThis.client = { ensureRegistered, enqueue, flush, loadQueue };", sandbox);
    const client = sandbox.client as {
      ensureRegistered(player: object, alliance: object): Promise<string>;
      enqueue(events: object[], id: number): Promise<void>;
      flush(player: object, alliance: object): Promise<void>;
      loadQueue(id: number): Promise<{ event: { event_id: string }; collection_context: { alliance_key: string } }[]>;
    };
    const mineEvent = (eventId: string) => ({ event_id: eventId, kind: "mine", observed_at: new Date().toISOString(), data: { niveau: 1, production_h: 10 } });
    f.setAlliance(910100); await permitWorker();
    await client.ensureRegistered({ id: clientPlayer }, { id: 910100 });
    await client.enqueue([mineEvent("mine:client-old")], clientPlayer);
    f.setAlliance(910101); await permitWorker(); sandbox.sourceAlliance = { id: 910101 };
    await client.ensureRegistered({ id: clientPlayer }, { id: 910101 });
    await client.enqueue([mineEvent("mine:client-new")], clientPlayer);
    await client.flush({ id: clientPlayer }, { id: 910101 });
    const retainedQueue = await client.loadQueue(clientPlayer);
    assert.equal(retainedQueue.length, 2);
    const oldLot = retainedQueue.find(item => item.event.event_id === "mine:client-old")!;
    assert.equal(oldLot.collection_context.alliance_key, "id:910100");
    assert.equal(retainedQueue.find(item => item.event.event_id === "mine:legacy-unknown")!.collection_context, null);
    const clientRows = await admin.query("select event_id,alliance_key from public.raw_events_v2 where source_player_id=$1", [clientPlayer]);
    assert.deepEqual(clientRows.rows, [{ event_id: clientPlayer + ":mine:client-new", alliance_key: "id:910101" }]);
    dom.window.close();

    // Transaction failure rolls back proof and scopes together.
    const third = "e".repeat(64), thirdHash = hashBearerToken(third);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)", [thirdHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,$2,'id:910100')", [thirdHash, player + 2]);
    await admin.query("create function public.fail_membership() returns trigger language plpgsql as $$ begin if new.alliance_key='id:910101' then raise exception 'synthetic failure'; end if; return new; end $$; create trigger fail_membership before insert on public.ingestion_credential_scopes for each row execute function public.fail_membership()");
    await permitWorker();
    const service = new Membership(pools[0]!, config, f.adapter(), () => {});
    await assert.rejects(() => service.run("Bearer " + third, player + 2, "id:910101", async () => {}));
    assert.equal((await admin.query("select alliance_key from public.ingestion_credential_scopes where token_hash=$1 and active", [thirdHash])).rows[0].alliance_key, "id:910100");
    assert.equal((await admin.query("select revision::int from wai_internal.membership_proofs where player_id=$1", [player + 2])).rows[0].revision, 0);
  } finally {
    for (const app of apps) await app.close();
    await f.close(); await admin.end();
    await cluster.query("drop database " + name);
    await cluster.query("drop role if exists " + role); await cluster.end();
  }
});
