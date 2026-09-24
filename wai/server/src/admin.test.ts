import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { Pool } from "pg";
import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";
import { ADMIN_MODULE_ID, ADMIN_MODULE_VERSION } from "./modules.ts";

test("PostgreSQL administration is authorized, idempotent, audited and concurrency safe", {
  skip: !process.env.DATABASE_URL
}, async () => {
  const cluster = new Pool({ connectionString: process.env.DATABASE_URL });
  const databaseName = `wai_admin_test_${process.pid}`;
  const roleName = `wai_admin_api_${process.pid}`;
  await cluster.query(`create database ${databaseName}`);
  const adminUrl = new URL(process.env.DATABASE_URL!); adminUrl.pathname = "/" + databaseName;
  const admin = new Pool({ connectionString: adminUrl.toString() });
  const apiUrl = new URL(adminUrl); apiUrl.username = roleName; apiUrl.password = "wai_admin_test_only";
  const pool = new Pool({ connectionString: apiUrl.toString(), max: 8 });
  const players = [920001, 920002, 920003, 920004];
  const tokens = players.map((_, index) => String(index + 1).repeat(64));
  const alliance = 920100;
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  try {
    const directory = new URL("../../postgres/migrations/", import.meta.url);
    for (const migration of (await readdir(directory)).filter(name => name.endsWith(".sql")).sort()) {
      await admin.query(await readFile(new URL(migration, directory), "utf8"));
    }
    await admin.query(`create role ${roleName} login password 'wai_admin_test_only'; grant wai_app to ${roleName}`);
    for (let index = 0; index < players.length; index++) {
      const tokenHash = hashBearerToken(tokens[index]!);
      await admin.query("insert into public.ingestion_credentials(token_hash) values($1)", [tokenHash]);
      await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,$2,$3)",
        [tokenHash, players[index], `id:${alliance}`]);
      await admin.query("insert into wai_internal.installation_players(token_hash,player_id) values($1,$2)", [tokenHash, players[index]]);
    }
    const bootstrapRequest = "00000000-0000-4000-8000-000000000001";
    assert.equal((await admin.query("select wai_internal.admin_bootstrap($1,$2,$3,$4) ok",
      [players[0], bootstrapRequest, [players[2]], [alliance]])).rows[0].ok, true);
    assert.equal((await admin.query("select wai_internal.admin_bootstrap($1,$2,$3,$4) ok",
      [players[0], bootstrapRequest, [players[2]], [alliance]])).rows[0].ok, false);
    await assert.rejects(admin.query("select wai_internal.admin_bootstrap($1,$2,$3,$4)",
      [players[0], bootstrapRequest, [], [alliance]]), /request id conflict/);

    app = await buildApp({ config: parseConfig({ DATABASE_URL: apiUrl.toString(), WAI_ALLOWED_ORIGIN: "https://waar.me" }), database: pool, logger: false });
    const headers = (index: number) => ({ authorization: `Bearer ${tokens[index]}`, origin: "https://waar.me" });
    const state = (index: number, section = "players") => app!.inject({ method: "GET", url: `/v1/modules/${ADMIN_MODULE_ID}/api/state?section=${section}`, headers: headers(index) });
    let sequence = 2;
    const mutation = (index: number, body: Record<string, unknown>, requestId = `00000000-0000-4000-8000-${String(sequence++).padStart(12,"0")}`) => {
      const payload = { request_id: requestId, ...body };
      return { payload, response: app!.inject({ method: "POST", url: `/v1/modules/${ADMIN_MODULE_ID}/api/mutate`, headers: headers(index), payload }) };
    };

    const discovery = await app.inject({ method: "GET", url: "/v1/modules", headers: headers(0) });
    assert.deepEqual(discovery.json().modules.map((item: { id:string;version:string;role:string }) => ({ id:item.id,version:item.version,role:item.role })),
      [{ id:ADMIN_MODULE_ID,version:ADMIN_MODULE_VERSION,role:"maintainer" }]);
    const bootstrapState = await state(0);
    assert.equal(bootstrapState.statusCode, 200, bootstrapState.body);
    assert.deepEqual(bootstrapState.json().counts, { blocked_players:1,denied_alliances:1,responsibles:1 });
    assert.equal((await state(2)).statusCode, 403, "ordinary players cannot call the module API");

    const analyticsUrl = `/v1/modules/${ADMIN_MODULE_ID}/api/analytics`;
    assert.equal((await app.inject({method:"GET",url:analyticsUrl,headers:headers(2)})).statusCode,403);
    assert.equal((await app.inject({method:"GET",url:`${analyticsUrl}?player_id=bad`,headers:headers(0)})).statusCode,400);
    assert.equal((await app.inject({method:"GET",url:`${analyticsUrl}?days=365`,headers:headers(0)})).statusCode,400);
    const status = await app.inject({method:"POST",url:"/v1/status",headers:headers(0),payload:{
      schema_version:1,source_player:{id:players[0],name:"Test Maintainer"},
      source_alliance:{id:alliance,name:"Fixture"},client:{version:"3.0.0-test"}
    }});
    assert.equal(status.statusCode,200,status.body);
    const ingest = await app.inject({method:"POST",url:"/v1/ingest",headers:headers(0),payload:{
      schema_version:2,source_player:{id:players[0],name:"Test Maintainer"},
      source_alliance:{id:alliance,name:"Fixture"},events:[
        {event_id:"combat:activity-fixture",kind:"combat",data:{report_id:920010,attaquant:"A",defenseur:"B"}},
        {event_id:"spy:activity-fixture",kind:"spy",data:{report_id:920011,cible:"B"}}
      ]
    }});
    assert.equal(ingest.statusCode,200,ingest.body);
    await admin.query(
      `insert into wai_internal.api_traffic_daily(day,metric,requests)
       values ((now() at time zone 'UTC')::date,'simulation',2),
              ((now() at time zone 'UTC')::date,'estimate',4),
              ((now() at time zone 'UTC')::date,'stats',3)`);
    await admin.query(
      `insert into wai_internal.api_traffic_minute(minute,metric,requests)
       values (date_trunc('minute',now()),'simulation',2),
              (date_trunc('minute',now()),'estimate',4),
              (date_trunc('minute',now()),'stats',3)`);
    const overview = await app.inject({method:"GET",url:analyticsUrl,headers:headers(0)});
    assert.equal(overview.statusCode,200,overview.body);
    assert.deepEqual(overview.json().totals,{combat:1,spy:1});
    assert.equal(overview.json().daily.at(-1).combat,1);
    assert.equal(overview.json().daily.at(-1).snapshots,0);
    assert.ok(overview.json().traffic.at(-1).errors>=2,"rejected requests are counted without an identity");
    assert.equal(overview.json().recentErrors10m,true);
    assert.equal(overview.json().served.at(-1).simulation,2);
    assert.equal(overview.json().served.at(-1).estimate,4);
    assert.equal(overview.json().served.at(-1).stats,3);
    assert.equal(overview.json().activity.traffic.length,60);
    assert.equal(overview.json().activity.ingestions.length,60);
    assert.ok(overview.json().activity.traffic.reduce((sum:number,row:{errors:number})=>sum+row.errors,0)>=2);
    assert.equal(overview.json().activity.ingestions.reduce((sum:number,row:{combat:number})=>sum+row.combat,0),1);
    assert.equal(overview.json().activity.served.reduce((sum:number,row:{simulation:number})=>sum+row.simulation,0),2);
    assert.equal(overview.json().activity.served.reduce((sum:number,row:{estimate:number})=>sum+row.estimate,0),4);
    await admin.query("update wai_internal.api_traffic_daily set last_error_at=now()-interval '11 minutes' where metric='error'");
    const quietOverview = await app.inject({method:"GET",url:analyticsUrl,headers:headers(0)});
    assert.equal(quietOverview.json().recentErrors10m,false);
    const weekly = await app.inject({method:"GET",url:`${analyticsUrl}?days=7`,headers:headers(0)});
    assert.equal(weekly.statusCode,200,weekly.body);
    assert.equal(weekly.json().days,7);
    assert.equal(weekly.json().daily.length,7);
    assert.equal(overview.json().users.active30,1);
    const activity = await app.inject({method:"GET",url:`${analyticsUrl}?player_id=${players[0]}`,headers:headers(0)});
    assert.equal(activity.statusCode,200,activity.body);
    assert.deepEqual(activity.json().totals,{combat:1,spy:1});
    assert.equal(activity.json().identity.clientVersion,"3.0.0-test");
    assert.equal(activity.json().versions[0].version,"3.0.0-test");
    assert.equal(activity.json().usage[0].accepted,2);
    assert.deepEqual(activity.json().ips,[],"untrusted proxy headers are never stored as client IPs");
    await admin.query(
      `insert into wai_internal.client_ip_daily(day,player_id,ip,requests,first_seen_at,last_seen_at)
       values ((now() at time zone 'UTC')::date,$1,'203.0.113.10',2,now(),now()),
              ((now() at time zone 'UTC')::date-30,$1,'203.0.113.20',1,now()-interval '30 days',now()-interval '30 days')`,
      [players[0]]);
    const ipHistory = await app.inject({method:"GET",url:`${analyticsUrl}?player_id=${players[0]}`,headers:headers(0)});
    assert.deepEqual(ipHistory.json().ips.map((item: {ip:string})=>item.ip),["203.0.113.10"]);

    const promote = mutation(0, { action:"role",target_id:players[1],expected_version:0,role:"administrator" });
    assert.equal((await promote.response).statusCode, 200);
    const forbiddenRole = mutation(1, { action:"role",target_id:players[2],expected_version:0,role:"administrator" });
    assert.equal((await forbiddenRole.response).json().error.code, "admin_role_required");

    const idempotentId = "00000000-0000-4000-8000-000000000900";
    const unblockBody = { action:"player_access",target_id:players[2],expected_version:1,blocked:false,message:null };
    const simultaneous = await Promise.all([
      mutation(1, unblockBody, idempotentId).response,
      mutation(1, unblockBody, idempotentId).response
    ]);
    assert.equal(simultaneous[0].statusCode, 200, simultaneous[0].body);
    assert.deepEqual(simultaneous[1].json(), simultaneous[0].json());
    assert.equal((await admin.query("select 1 from wai_internal.admin_audit where request_id=$1", [idempotentId])).rowCount, 1);
    const reused = mutation(1, { ...unblockBody, blocked:true }, idempotentId);
    assert.equal((await reused.response).json().error.code, "idempotency_conflict");
    const stale = mutation(1, unblockBody);
    assert.equal((await stale.response).json().error.code, "version_conflict");

    const allowAlliance = mutation(1, { action:"alliance_access",target_id:alliance,expected_version:1,blocked:false,message:null });
    assert.equal((await allowAlliance.response).statusCode, 200);
    const message = mutation(1, { action:"default_message",key:"account_blocked",expected_version:1,body:"Accès suspendu — contactez l’administration." });
    assert.equal((await message.response).statusCode, 200);

    const addMaintainer = mutation(0, { action:"role",target_id:players[3],expected_version:0,role:"maintainer" });
    assert.equal((await addMaintainer.response).statusCode, 200);
    const demotions = await Promise.all([
      mutation(0, { action:"role",target_id:players[0],expected_version:1,role:"administrator" }).response,
      mutation(3, { action:"role",target_id:players[3],expected_version:1,role:"administrator" }).response
    ]);
    assert.deepEqual(demotions.map(response => response.statusCode).sort(), [200,409]);
    assert.equal(demotions.find(response => response.statusCode === 409)!.json().error.code, "last_maintainer");
    const remaining = Number((await admin.query("select player_id from wai_internal.admin_roles r left join wai_internal.admin_player_access a using(player_id) where role='maintainer' and not coalesce(a.blocked,false)")).rows[0].player_id);
    const remainingIndex = players.indexOf(remaining);
    assert.ok(remainingIndex === 0 || remainingIndex === 3);

    const blockPrivileged = mutation(1, { action:"player_access",target_id:remaining,expected_version:0,blocked:true,message:null });
    assert.equal((await blockPrivileged.response).json().error.code, "admin_role_required");
    const blockAdministrator = mutation(remainingIndex, { action:"player_access",target_id:players[1],expected_version:0,blocked:true,message:"Compte administrateur suspendu" });
    assert.equal((await blockAdministrator.response).statusCode, 200);
    assert.deepEqual((await app.inject({ method:"GET",url:"/v1/modules",headers:headers(1) })).json().modules, []);
    assert.equal((await state(1)).statusCode, 403);

    const history = await state(remainingIndex,"history");
    assert.equal(history.statusCode, 200, history.body);
    assert.ok(history.json().items.length >= 7);
    assert.equal((await admin.query("select count(*)::int count from wai_internal.admin_mutation_requests")).rows[0].count,
      (await admin.query("select count(*)::int count from wai_internal.admin_audit")).rows[0].count);

    const shared = "f".repeat(64), sharedHash = hashBearerToken(shared);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",[sharedHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,$2,$4),($1,$3,$4)",
      [sharedHash,players[0],players[1],`id:${alliance}`]);
    const sharedHeaders = { authorization:`Bearer ${shared}` };
    assert.deepEqual((await app.inject({ method:"GET",url:"/v1/modules",headers:sharedHeaders })).json().modules, []);
    assert.equal((await app.inject({ method:"GET",url:`/v1/modules/${ADMIN_MODULE_ID}/api/state?section=players`,headers:sharedHeaders })).statusCode,403);
  } finally {
    if (app) await app.close(); else await pool.end();
    await admin.end().catch(()=>{});
    await cluster.query(`drop database if exists ${databaseName}`).catch(()=>{});
    await cluster.query(`drop role if exists ${roleName}`).catch(()=>{});
    await cluster.end();
  }
});
