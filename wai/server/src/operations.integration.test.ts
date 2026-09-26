import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import test from "node:test";
import { Pool } from "pg";
import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";
import type { WaarWeb } from "./waar.ts";

async function awaitErrorEvent(admin: Pool, requestId: string) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const event = (await admin.query("select player_id,status_code,route from wai_internal.api_error_events where request_id=$1",[requestId])).rows[0];
    if (event) return event;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert.fail(`HTTP error event missing for request ${requestId}`);
}

test("Operations ties observations, reminders, onboarding and errors to server evidence",{skip:!process.env.DATABASE_URL},async()=>{
  const root=new Pool({connectionString:process.env.DATABASE_URL});
  const name=`wai_operations_test_${process.pid}`;
  const role=`wai_operations_api_${process.pid}`;
  await root.query(`create database ${name}`);
  const adminUrl=new URL(process.env.DATABASE_URL!);adminUrl.pathname=`/${name}`;
  const admin=new Pool({connectionString:adminUrl.toString()});
  const apiUrl=new URL(adminUrl);apiUrl.username=role;apiUrl.password="operations_test_only";
  const db=new Pool({connectionString:apiUrl.toString()});
  let app:Awaited<ReturnType<typeof buildApp>>|undefined;
  try{
    const directory=new URL("../../postgres/migrations/",import.meta.url);
    for(const file of (await readdir(directory)).filter(file=>file.endsWith(".sql")).sort()){
      if(file==="0012_operations.sql"){
        await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",["c".repeat(64)]);
        await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,970007,'solo:970007')",["c".repeat(64)]);
        await admin.query("insert into wai_internal.installation_players(token_hash,player_id) values($1,970007)",["c".repeat(64)]);
        await admin.query("insert into public.raw_events_v2(event_id,kind,source_player_id,alliance_key,observed_at,payload) values('historical-army','army',970007,'solo:970007',clock_timestamp(),'{}'::jsonb)");
      }
      await admin.query(await readFile(new URL(file,directory),"utf8"));
    }
    assert.equal((await admin.query("select evidence,first_sent_at,first_snapshot_at from wai_internal.onboarding_journeys where player_id=970007")).rows[0].evidence,"historical");
    assert.equal((await admin.query("select first_sent_at from wai_internal.onboarding_journeys where player_id=970007")).rows[0].first_sent_at,null);
    assert.equal((await admin.query("select wai_internal.version_compare('3.1.0-rc.9','3.1.0-rc.10') as comparison")).rows[0].comparison,-1);
    assert.equal((await admin.query("select wai_internal.version_compare('9007199254740992.0.0','1.0.0') as comparison")).rows[0].comparison,null);
    assert.equal((await admin.query("select wai_internal.version_compare($1,'3.1.0-rc.2') as comparison",[`3.1.0-rc.${"9".repeat(41)}`])).rows[0].comparison,null);
    await admin.query(`create role ${role} login password 'operations_test_only'; grant wai_app to ${role}`);
    const token="9".repeat(64),hash=hashBearerToken(token),player=970001,bot=970002;
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",[hash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,$2,'solo:970001')",[hash,player]);
    await admin.query("insert into wai_internal.installation_players(token_hash,player_id) values($1,$2)",[hash,player]);
    await admin.query("select wai_internal.admin_bootstrap($1,$2,$3,$4)",[player,"00000000-0000-4000-8000-000000000001",[],[]]);
    await admin.query("insert into wai_internal.client_observations(player_id,client_version,version_at,last_activity_at) values($1,'3.1.0-rc.1',clock_timestamp(),clock_timestamp())",[player]);
    let sent=0;
    const waar={identity:async(id:number)=>({playerId:id,name:"Synthetic",allianceId:null}),send:async()=>{sent++;}} as unknown as WaarWeb;
    const config=parseConfig({DATABASE_URL:apiUrl.toString(),WAI_ALLOWED_ORIGIN:"https://waar.me",
      WAI_OPERATIONS_TARGET_VERSION:"3.1.0-rc.2",WAI_OPERATIONS_TARGET_URL:"https://static.waar-tools.fr/wai/waar-wai-collector.user.js"});
    app=await buildApp({config,database:db,logger:false,waar});
    const headers={authorization:`Bearer ${token}`,origin:"https://waar.me"};
    const list=(category="updates")=>app!.inject({method:"GET",url:`/v1/modules/wai-admin/api/operations?category=${category}`,headers});
    const first=await list();assert.equal(first.statusCode,200,first.body);
    assert.equal(first.json().confirmed_outdated,1);
    assert.ok(first.json().coverage.started_at);
    assert.equal((await app.inject({method:"GET",url:"/v1/modules/wai-admin/api/operations?cursor=1",headers})).statusCode,400);
    const id="00000000-0000-4000-8000-000000000002";
    const payload={request_id:id,player_id:player,target_version:"3.1.0-rc.2"};
    const reminder=()=>app!.inject({method:"POST",url:"/v1/modules/wai-admin/api/operations-reminder",headers,payload});
    const result=await reminder();assert.equal(result.statusCode,200,result.body);assert.equal(result.json().state,"sent");
    const replay=await reminder();assert.equal(replay.statusCode,200,replay.body);assert.equal(sent,1);
    for(const changed of [
      {WAI_OPERATIONS_TARGET_VERSION:"3.1.0",WAI_OPERATIONS_TARGET_URL:"https://static.waar-tools.fr/wai/waar-wai-collector.user.js"},
      {}
    ]){
      const replayPool=new Pool({connectionString:apiUrl.toString()});
      const replayApp=await buildApp({config:parseConfig({DATABASE_URL:apiUrl.toString(),WAI_ALLOWED_ORIGIN:"https://waar.me",...changed}),
        database:replayPool,logger:false});
      try{
        const old=await replayApp.inject({method:"POST",url:"/v1/modules/wai-admin/api/operations-reminder",headers,payload});
        assert.equal(old.statusCode,200,old.body);
        assert.equal(old.json().state,"sent");
        if(changed.WAI_OPERATIONS_TARGET_VERSION){
          const disabled=await replayApp.inject({method:"GET",url:"/v1/modules/wai-admin/api/operations",headers});
          assert.equal(disabled.json().availability.updates.available,true);
          assert.equal(disabled.json().items[0].reason,"service_disabled");
        }
      }finally{await replayApp.close();}
    }
    assert.equal(sent,1);
    const next=await list();assert.equal(next.json().items[0].reminder_available,false);
    const cooldown=await app.inject({method:"POST",url:"/v1/modules/wai-admin/api/operations-reminder",headers,
      payload:{...payload,request_id:"00000000-0000-4000-8000-000000000003"}});
    assert.equal(cooldown.statusCode,429);
    const unknown=await app.inject({method:"GET",url:"/v1/modules/wai-admin/api/operations",headers:{origin:"https://waar.me"}});
    assert.equal(unknown.statusCode,401);
    const invalid=await app.inject({method:"GET",url:"/v1/modules/wai-admin/api/operations?limit=999",headers});
    assert.equal(invalid.statusCode,400);
    assert.equal(Number((await awaitErrorEvent(admin,cooldown.json().error.request_id)).player_id),player);
    assert.equal((await awaitErrorEvent(admin,unknown.json().error.request_id)).player_id,null);
    assert.equal(Number((await awaitErrorEvent(admin,invalid.json().error.request_id)).player_id),player);
    const otherToken="8".repeat(64),otherHash=hashBearerToken(otherToken);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",[otherHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,970011,'solo:970011')",[otherHash]);
    await admin.query("insert into wai_internal.installation_players(token_hash,player_id) values($1,970011)",[otherHash]);
    await admin.query("insert into wai_internal.admin_roles(player_id,role) values(970011,'administrator')");
    const targetHash=hashBearerToken("7".repeat(64));
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",[targetHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,970010,'solo:970010')",[targetHash]);
    await admin.query("insert into wai_internal.installation_players(token_hash,player_id) values($1,970010)",[targetHash]);
    await admin.query("insert into wai_internal.client_observations(player_id,client_version,version_at,last_activity_at) values(970010,'3.1.0-rc.1',clock_timestamp(),clock_timestamp())");
    const paged=await app.inject({method:"GET",url:"/v1/modules/wai-admin/api/operations?category=updates&limit=1",headers});
    assert.equal(paged.statusCode,200,paged.body);
    assert.ok(paged.json().next_cursor);
    assert.equal(paged.json().items.length,1);
    await admin.query("insert into wai_internal.client_observations(player_id,client_version,version_at,last_activity_at) values(970005,'3.1.0-rc.1',clock_timestamp(),clock_timestamp())");
    await admin.query("update wai_internal.client_observations set version_conflict=true where player_id=970001");
    const nextPage=await app.inject({method:"GET",url:`/v1/modules/wai-admin/api/operations?category=updates&limit=1&cursor=${paged.json().next_cursor}`,headers});
    assert.equal(nextPage.statusCode,200,nextPage.body);
    assert.equal(nextPage.json().items.length,1);
    assert.equal(nextPage.json().items[0].player_id,970010);
    const filtered=await app.inject({method:"GET",url:"/v1/modules/wai-admin/api/operations?category=updates&q=970010",headers});
    assert.equal(filtered.json().total,1);
    assert.equal(filtered.json().confirmed_outdated,1);
    const ordinary=await app.inject({method:"GET",url:"/v1/modules/wai-admin/api/operations",headers:{authorization:`Bearer ${"7".repeat(64)}`,origin:"https://waar.me"}});
    assert.equal(ordinary.statusCode,403);
    assert.equal(Number((await awaitErrorEvent(admin,ordinary.json().error.request_id)).player_id),970010);
    await admin.query("update wai_internal.membership_worker set next_at=clock_timestamp()-interval '1 second' where singleton");
    const concurrent=await Promise.all([
      app.inject({method:"POST",url:"/v1/modules/wai-admin/api/operations-reminder",headers,
        payload:{request_id:"00000000-0000-4000-8000-000000000010",player_id:970010,target_version:"3.1.0-rc.2"}}),
      app.inject({method:"POST",url:"/v1/modules/wai-admin/api/operations-reminder",headers:{authorization:`Bearer ${otherToken}`,origin:"https://waar.me"},
        payload:{request_id:"00000000-0000-4000-8000-000000000011",player_id:970010,target_version:"3.1.0-rc.2"}})
    ]);
    assert.deepEqual(concurrent.map(response=>response.statusCode).sort(),[200,429]);
    assert.equal(sent,2);
    const busyHash=hashBearerToken("6".repeat(64));
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",[busyHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,970013,'solo:970013')",[busyHash]);
    await admin.query("insert into wai_internal.installation_players(token_hash,player_id) values($1,970013)",[busyHash]);
    await admin.query("insert into wai_internal.client_observations(player_id,client_version,version_at,last_activity_at) values(970013,'3.1.0-rc.1',clock_timestamp(),clock_timestamp())");
    await admin.query("update wai_internal.membership_worker set lease='synthetic-busy',lease_until=clock_timestamp()+interval '30 seconds' where singleton");
    const busy=await app.inject({method:"POST",url:"/v1/modules/wai-admin/api/operations-reminder",headers,
      payload:{request_id:"00000000-0000-4000-8000-000000000013",player_id:970013,target_version:"3.1.0-rc.2"}});
    assert.equal(busy.statusCode,429,busy.body);
    assert.equal(busy.headers["retry-after"],"120");
    const busyAudit=await admin.query("select state,error_code,retry_after from wai_internal.update_reminders where player_id=970013");
    assert.equal(busyAudit.rows[0].state,"failed");
    assert.ok(busyAudit.rows[0].retry_after);
    const missing=await app.inject({method:"GET",url:"/v1/synthetic-missing",headers});
    assert.equal(missing.statusCode,404);
    const missingEvent=await awaitErrorEvent(admin,missing.json().error.request_id);
    assert.equal(missingEvent.player_id,null);
    assert.equal(missingEvent.route,"/v1/*");
    await admin.query("update wai_internal.client_observations set version_conflict=true where player_id=970010");
    const conflicted=await list();
    assert.equal(conflicted.json().items.find((row:{player_id:number})=>row.player_id===970010).state,"verify");
    await admin.query("insert into wai_internal.api_error_events(player_id,status_code,route,method,request_id,occurred_at) values(970010,500,'/v1/status','POST','synthetic-old',clock_timestamp()-interval '8 days')");
    const recent=await list("errors");
    assert.equal(recent.json().items.some((row:{samples:{request_id:string}[]})=>row.samples?.some(sample=>sample.request_id==="synthetic-old")),false);
    assert.equal(recent.json().items[0].player_id,null);
    assert.equal(recent.json().items.length,recent.json().total_groups);
    assert.equal(recent.json().total_groups,recent.json().total+1);
    assert.equal(recent.json().unattributed_group,true);
    assert.equal(typeof recent.json().items[0].errors_4xx,"number");
    assert.equal(typeof recent.json().items[0].errors_5xx,"number");
    const ambiguousToken="5".repeat(64),ambiguousHash=hashBearerToken(ambiguousToken);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",[ambiguousHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,970020,'solo:970020'),($1,970021,'solo:970021')",[ambiguousHash]);
    const ambiguous=await app.inject({method:"POST",url:"/v1/modules/wai-estimate/api/calculate",headers:{authorization:`Bearer ${ambiguousToken}`,origin:"https://waar.me"},payload:{source_player_id:970020,target_id:970030}});
    assert.equal(ambiguous.statusCode,200);
    assert.equal((await admin.query("select wai_internal.membership_identity($1) as player_id",[ambiguousHash])).rows[0].player_id,null);
    // A completed manual acquisition remains completed when an activation challenge is sent later.
    const completedHash="d".repeat(64);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",[completedHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,970030,'solo:970030')",[completedHash]);
    await admin.query("insert into wai_internal.installation_players(token_hash,player_id) values($1,970030)",[completedHash]);
    await admin.query("insert into public.raw_events_v2(event_id,kind,source_player_id,alliance_key,observed_at,payload) values('completed-manual','army',970030,'solo:970030',clock_timestamp(),'{}'::jsonb)");
    let complete=(await admin.query("select credential_at,first_snapshot_at,first_sent_at from wai_internal.onboarding_journeys where player_id=970030")).rows[0];
    assert.ok(complete.credential_at);assert.ok(complete.first_snapshot_at);assert.equal(complete.first_sent_at,null);
    await admin.query("insert into wai_internal.activation_challenges(id,token_hash,player_id,code_hash,state) values($1,$2,970030,$3,'sent')",
      ["b".repeat(32),completedHash,"b".repeat(64)]);
    complete=(await admin.query("select credential_at,first_snapshot_at,first_sent_at from wai_internal.onboarding_journeys where player_id=970030")).rows[0];
    assert.ok(complete.first_sent_at);assert.ok(complete.first_snapshot_at);
    assert.equal((await list("ghosts")).json().items.some((row:{player_id:number})=>row.player_id===970030),false);
    // A credential predating the MP remains evidence; a later snapshot completes that journey.
    const beforeHash="1".repeat(64);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",[beforeHash]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,970031,'solo:970031')",[beforeHash]);
    await admin.query("insert into wai_internal.installation_players(token_hash,player_id) values($1,970031)",[beforeHash]);
    await admin.query("insert into wai_internal.activation_challenges(id,token_hash,player_id,code_hash,state) values($1,$2,970031,$3,'sent')",
      ["c".repeat(32),beforeHash,"c".repeat(64)]);
    assert.equal((await list("ghosts")).json().items.some((row:{player_id:number})=>row.player_id===970031),true);
    await admin.query("insert into public.raw_events_v2(event_id,kind,source_player_id,alliance_key,observed_at,payload) values('after-message','mine',970031,'solo:970031',clock_timestamp(),'{}'::jsonb)");
    const later=(await admin.query("select credential_at<first_sent_at credential_before_sent,first_snapshot_at>=first_sent_at snapshot_after_sent from wai_internal.onboarding_journeys where player_id=970031")).rows[0];
    assert.equal(later.credential_before_sent,true);
    assert.equal(later.snapshot_after_sent,true);
    assert.equal((await list("ghosts")).json().items.some((row:{player_id:number})=>row.player_id===970031),false);
    await admin.query("insert into wai_internal.activation_challenges(id,token_hash,player_id,code_hash,state) values($1,$2,$3,$4,'pending')",
      ["a".repeat(32),"a".repeat(64),bot,"b".repeat(64)]);
    await admin.query("update wai_internal.activation_challenges set state='sent' where id=$1",["a".repeat(32)]);
    assert.equal((await list("ghosts")).json().ghost_count,1);
    await admin.query("insert into public.ingestion_credentials(token_hash) values($1)",["a".repeat(64)]);
    await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,$2,'solo:970002')",["a".repeat(64),bot]);
    await admin.query("insert into wai_internal.installation_players(token_hash,player_id) values($1,$2)",["a".repeat(64),bot]);
    assert.equal((await list("ghosts")).json().items[0].stage,"first_snapshot_missing");
    await admin.query("insert into public.raw_events_v2(event_id,kind,source_player_id,alliance_key,observed_at,payload) values('new-army','army',970002,'solo:970002',clock_timestamp(),'{}'::jsonb)");
    assert.equal((await list("ghosts")).json().ghost_count,0);
    await admin.query("insert into wai_internal.activation_challenges(id,token_hash,player_id,code_hash,state) values($1,$2,970014,$3,'pending')",
      ["e".repeat(32),"e".repeat(64),"f".repeat(64)]);
    await admin.query("update wai_internal.activation_challenges set state='sending' where id=$1",["e".repeat(32)]);
    await admin.query("delete from wai_internal.activation_challenges where id=$1",["e".repeat(32)]);
    await admin.query("update wai_internal.onboarding_journeys set updated_at=clock_timestamp()-interval '3 minutes' where player_id=970014");
    const recoveredGhosts=await list("ghosts");
    assert.equal(recoveredGhosts.json().ghost_count,0);
    assert.equal(recoveredGhosts.json().items.find((row:{player_id:number})=>row.player_id===970014).evidence,"unconfirmed");
    assert.equal((await admin.query("select first_sent_at from wai_internal.onboarding_journeys where player_id=970014")).rows[0].first_sent_at,null);
    await admin.query("insert into wai_internal.update_reminders(request_id,actor_player_id,player_id,target_version,state,created_at) values($1,$2,970009,'3.1.0-rc.2','sending',clock_timestamp()-interval '3 minutes')",
      ["00000000-0000-4000-8000-000000000004",player]);
    await list();
    assert.equal((await admin.query("select state,error_code from wai_internal.update_reminders where player_id=970009")).rows[0].state,"uncertain");
  }finally{
    if(app)await app.close();else await db.end();
    await admin.end();
    await root.query(`drop database ${name} with (force)`);
    await root.query(`drop role if exists ${role}`);
    await root.end();
  }
});
