import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { QueryResult, QueryResultRow } from "pg";
import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";
import type { Database } from "./database.ts";
import { ARMY_LEDGER_MODULE_ID,ARMY_LEDGER_MODULE_VERSION,ARMY_LEDGER_MODULE_SHA256,ADMIN_MODULE_ID,ADMIN_MODULE_SHA256,ADMIN_MODULE_VERSION,COLLECTOR_HOST_CONTRACT_VERSION,COLLECTOR_MODULE_ID,COLLECTOR_MODULE_SHA256,COLLECTOR_MODULE_VERSION,ESTIMATE_MODULE_ID,ESTIMATE_MODULE_SHA256,ESTIMATE_MODULE_VERSION,MODULE_HOST_CONTRACT_VERSION,STATS_HOST_CONTRACT_VERSION,STATS_MODULE_ID,STATS_MODULE_SHA256,STATS_MODULE_VERSION,assertModuleConfiguration } from "./modules.ts";

const TOKEN="a".repeat(64),config=parseConfig({DATABASE_URL:"postgresql://wai:test@postgres:5432/wai",WAI_ALLOWED_ORIGIN:"https://waar.me"});
function result<Row extends QueryResultRow>(rows:Row[]):QueryResult<Row>{return{rows,rowCount:rows.length,command:"SELECT",oid:0,fields:[]};}
function database(players:number[],active=true,role:"administrator"|"maintainer"|null=null,blocked=false):Database{return{
  async query<Row extends QueryResultRow>(sql:string,values?:unknown[]):Promise<QueryResult<Row>>{
    if(sql.includes("from public.ingestion_credentials")){assert.deepEqual(values,[hashBearerToken(TOKEN)]);return result(active?[{found:1}]:[]) as unknown as QueryResult<Row>;}
    if(sql.includes("admin_roles r")){assert.deepEqual(values,[hashBearerToken(TOKEN)]);return result([{player_id:players.length===1?String(players[0]):null,role,blocked}]) as unknown as QueryResult<Row>;}
    if(sql.includes("wai_internal.membership_identity")){assert.deepEqual(values,[hashBearerToken(TOKEN)]);return result([{player_id:players.length===1?String(players[0]):null}]) as unknown as QueryResult<Row>;}
    throw new Error(`unexpected query: ${sql}`);
  },async end(){}
};}

test("legacy module entitlements are rejected",()=>{assert.doesNotThrow(()=>assertModuleConfiguration({}));assert.throws(()=>assertModuleConfiguration({WAI_ADMIN_MODULE_ENTITLEMENTS:"900001:maintainer"}),/replaced/);});
for(const role of ["administrator","maintainer"] as const)test(`${role} discovers and downloads the PostgreSQL-authorized module`,async()=>{
  const app=await buildApp({config,database:database([900001],true,role),logger:false});try{
    const headers={authorization:`Bearer ${TOKEN}`,origin:"https://waar.me"};const discovery=await app.inject({method:"GET",url:"/v1/modules",headers});
    assert.equal(discovery.statusCode,200);assert.deepEqual(discovery.json().modules,[{id:ADMIN_MODULE_ID,version:ADMIN_MODULE_VERSION,host_contract_version:MODULE_HOST_CONTRACT_VERSION,sha256:ADMIN_MODULE_SHA256,role}]);
    const code=await app.inject({method:"GET",url:`/v1/modules/${ADMIN_MODULE_ID}/${ADMIN_MODULE_VERSION}/code`,headers});assert.equal(code.statusCode,200);assert.equal(createHash("sha256").update(code.body).digest("hex"),ADMIN_MODULE_SHA256);
    const exported=(await import(`data:text/javascript;base64,${Buffer.from(code.body).toString("base64")}`)).default;assert.equal(exported.hostContractVersion,MODULE_HOST_CONTRACT_VERSION);assert.equal(typeof exported.mount,"function");
    const proof=await app.inject({method:"GET",url:`/v1/modules/${ADMIN_MODULE_ID}/proof`,headers});assert.deepEqual(proof.json(),{ok:true,module:ADMIN_MODULE_ID,module_version:ADMIN_MODULE_VERSION,host_contract_version:MODULE_HOST_CONTRACT_VERSION,player_id:900001,role});
  }finally{await app.close();}
});
test("ordinary, blocked, ambiguous and revoked credentials receive no executable module",async()=>{
  for(const fixture of [{players:[900099],active:true,role:null,blocked:false,status:403},{players:[900001],active:true,role:"maintainer" as const,blocked:true,status:403},{players:[900001,900002],active:true,role:"maintainer" as const,blocked:false,status:403},{players:[900001],active:false,role:"maintainer" as const,blocked:false,status:401}]){
    const app=await buildApp({config,database:database(fixture.players,fixture.active,fixture.role,fixture.blocked),logger:false});try{const headers={authorization:`Bearer ${TOKEN}`};const discovery=await app.inject({method:"GET",url:"/v1/modules",headers});if(fixture.active){assert.equal(discovery.statusCode,200);assert.deepEqual(discovery.json().modules,[]);}else assert.equal(discovery.statusCode,401);const code=await app.inject({method:"GET",url:`/v1/modules/${ADMIN_MODULE_ID}/${ADMIN_MODULE_VERSION}/code`,headers});assert.equal(code.statusCode,fixture.status);assert.doesNotMatch(code.body,/export default|Administration WAI/);}finally{await app.close();}
  }
});

test("new clients discover statistics on demand while schema 2 remains stable",async()=>{
  for(const role of [null,"maintainer"] as const){
    const app=await buildApp({config,database:database([900001],true,role),logger:false});
    try{
      const headers={authorization:`Bearer ${TOKEN}`,origin:"https://waar.me"};
      const old=await app.inject({method:"GET",url:"/v1/modules",headers});
      assert.equal(old.json().schema_version,2);
      assert.equal(old.json().modules.length,role?1:0);
      const discovery=await app.inject({method:"GET",url:"/v1/modules?schema=3",headers});
      assert.equal(discovery.statusCode,200);
      assert.equal(discovery.json().schema_version,3);
      assert.equal(discovery.json().host_contract_version,STATS_HOST_CONTRACT_VERSION);
      assert.deepEqual(discovery.json().modules.find((item:{id:string})=>item.id===STATS_MODULE_ID),{
        id:STATS_MODULE_ID,version:STATS_MODULE_VERSION,host_contract_version:STATS_HOST_CONTRACT_VERSION,
        sha256:STATS_MODULE_SHA256,role:"player",surface:"menu",label:"Stats"
      });
      assert.deepEqual(discovery.json().modules.find((item:{id:string})=>item.id===ESTIMATE_MODULE_ID),{
        id:ESTIMATE_MODULE_ID,version:ESTIMATE_MODULE_VERSION,host_contract_version:STATS_HOST_CONTRACT_VERSION,
        sha256:ESTIMATE_MODULE_SHA256,role:"player",surface:"contextual",label:"Calcul d'armée adverse"
      });
      assert.deepEqual(discovery.json().modules.find((item:{id:string})=>item.id===ARMY_LEDGER_MODULE_ID),{
        id:ARMY_LEDGER_MODULE_ID,version:ARMY_LEDGER_MODULE_VERSION,host_contract_version:STATS_HOST_CONTRACT_VERSION,
        sha256:ARMY_LEDGER_MODULE_SHA256,role:"player",surface:"contextual",label:"Bilan armée"
      });
      const ledger=await app.inject({method:"GET",url:`/v1/modules/${ARMY_LEDGER_MODULE_ID}/${ARMY_LEDGER_MODULE_VERSION}/code`,headers});
      assert.equal(ledger.statusCode,200);
      assert.equal(createHash("sha256").update(ledger.body).digest("hex"),ARMY_LEDGER_MODULE_SHA256);
      const ledgerExport=(await import(`data:text/javascript;base64,${Buffer.from(ledger.body).toString("base64")}`)).default;
      assert.equal(ledgerExport.hostContractVersion,STATS_HOST_CONTRACT_VERSION);
      assert.equal(typeof ledgerExport.mount,"function");
      const estimate=await app.inject({method:"GET",url:`/v1/modules/${ESTIMATE_MODULE_ID}/${ESTIMATE_MODULE_VERSION}/code`,headers});
      assert.equal(estimate.statusCode,200);
      assert.equal(createHash("sha256").update(estimate.body).digest("hex"),ESTIMATE_MODULE_SHA256);
      const code=await app.inject({method:"GET",url:`/v1/modules/${STATS_MODULE_ID}/${STATS_MODULE_VERSION}/code`,headers});
      assert.equal(code.statusCode,200);
      assert.equal(createHash("sha256").update(code.body).digest("hex"),STATS_MODULE_SHA256);
      const exported=(await import(`data:text/javascript;base64,${Buffer.from(code.body).toString("base64")}`)).default;
      assert.equal(exported.hostContractVersion,STATS_HOST_CONTRACT_VERSION);
      assert.equal(typeof exported.mount,"function");
      assert.deepEqual(discovery.json().modules.find((item:{id:string})=>item.id===COLLECTOR_MODULE_ID),{
        id:COLLECTOR_MODULE_ID,version:COLLECTOR_MODULE_VERSION,host_contract_version:COLLECTOR_HOST_CONTRACT_VERSION,
        sha256:COLLECTOR_MODULE_SHA256,role:"collector",surface:"background"
      });
      const collector=await app.inject({method:"GET",url:`/v1/modules/${COLLECTOR_MODULE_ID}/${COLLECTOR_MODULE_VERSION}/code`,headers});
      assert.equal(collector.statusCode,200);
      assert.equal(createHash("sha256").update(collector.body).digest("hex"),COLLECTOR_MODULE_SHA256);
    }finally{await app.close();}
  }
  const app=await buildApp({config,database:database([900001],false),logger:false});
  try{
    const discovery=await app.inject({method:"GET",url:"/v1/modules?schema=3",headers:{authorization:`Bearer ${TOKEN}`}});
    assert.equal(discovery.statusCode,401);
    const code=await app.inject({method:"GET",url:`/v1/modules/${STATS_MODULE_ID}/${STATS_MODULE_VERSION}/code`,headers:{authorization:`Bearer ${TOKEN}`}});
    assert.equal(code.statusCode,401);
    assert.doesNotMatch(code.body,/export default/);
    const estimate=await app.inject({method:"POST",url:"/v1/modules/wai-estimate/api/calculate",
      payload:{source_player_id:900001,target_id:900002}});
    assert.equal(estimate.statusCode,401);
    const ledger=await app.inject({method:"GET",url:`/v1/modules/${ARMY_LEDGER_MODULE_ID}/${ARMY_LEDGER_MODULE_VERSION}/code`,headers:{authorization:`Bearer ${TOKEN}`}});
    assert.equal(ledger.statusCode,401);
    const retired=await app.inject({method:"POST",url:"/v1/simulate",payload:{}});
    assert.equal(retired.statusCode,410);
    assert.equal(retired.json().error.code,"simulation_retired");
  }finally{await app.close();}
});

test("collector ingestion alias keeps the existing scope check and old route",async()=>{
  const scoped:Database={
    async query<Row extends QueryResultRow>(sql:string,values?:unknown[]):Promise<QueryResult<Row>>{
      if(sql.includes("from public.ingestion_credentials"))return result([{found:1}]) as unknown as QueryResult<Row>;
      if(sql.includes("from public.ingestion_credential_scopes")){
        assert.deepEqual(values,[hashBearerToken(TOKEN),900001,"solo:900001"]);
        return result([{source_player_id:"900001",alliance_key:"solo:900001"}]) as unknown as QueryResult<Row>;
      }
      throw new Error(`unexpected query: ${sql}`);
    },async end(){}
  };
  const app=await buildApp({config,database:scoped,logger:false});
  try{
    const body={schema_version:2,source_player:{id:900001,name:null},source_alliance:{id:null,name:null},events:[]};
    for(const url of ["/v1/ingest","/v1/modules/wai-collector/api/ingest"]){
      const response=await app.inject({method:"POST",url,headers:{authorization:`Bearer ${TOKEN}`},payload:body});
      assert.equal(response.statusCode,200);
      assert.deepEqual(response.json(),{ok:true,accepted:0,duplicates:0,conflicts:0,results:[]});
    }
    const refused=await app.inject({method:"POST",url:"/v1/modules/wai-collector/api/ingest",payload:body});
    assert.equal(refused.statusCode,401);
  }finally{await app.close();}
});

test("army estimation returns evidence and quantities without combat prediction or attacker data",async()=>{
  let spyPopulation = 100;
  const scoped:Database={
    async query<Row extends QueryResultRow>(sql:string,values?:unknown[]):Promise<QueryResult<Row>>{
      if(sql.includes("from public.ingestion_credentials"))return result([{found:1}]) as unknown as QueryResult<Row>;
      if(sql.includes("from public.ingestion_credential_scopes")){
        assert.equal(values?.[0],hashBearerToken(TOKEN));
        return result(values?.[1]===958?[{alliance_key:"id:42"}]:[]) as unknown as QueryResult<Row>;
      }
      if(sql.includes("from public.spy_reports_v2"))return result([{
        source_player_id:958,alliance_key:"id:42",report_id:100,cible:"Cible",cible_id:42,
        or_cible:0,population:spyPopulation,glwaare:0,moral:null,occurred_at:"2026-09-25T00:00:00Z",
        observed_at:"2026-09-25T00:00:00Z"
      }]) as unknown as QueryResult<Row>;
      if(sql.includes("from public.combat_reports_v2"))return result([{
        source_player_id:958,report_id:101,occurred_at:"2026-09-25T00:01:00Z",
        observed_at:"2026-09-25T00:01:00Z",attaquant:"Autre",attaquant_id:958,
        defenseur:"Cible",defenseur_id:42,pertes_defenseur_soldats:10,
        pertes_defenseur_lanciers:0,pertes_defenseur_archers:0,pertes_defenseur_chevaliers:0
      }]) as unknown as QueryResult<Row>;
      throw new Error(`unexpected query: ${sql}`);
    },async end(){}
  };
  const app=await buildApp({config,database:scoped,logger:false});
  try{
    const headers={authorization:`Bearer ${TOKEN}`};
    const estimate=await app.inject({method:"POST",url:"/v1/modules/wai-estimate/api/calculate",headers,
      payload:{source_player_id:958,target_id:42}});
    assert.equal(estimate.statusCode,200,estimate.body);
    assert.deepEqual(estimate.json().estimate.composition,{soldats:100,lanciers:0,archers:0,chevaliers:0});
    assert.deepEqual(estimate.json().estimate.evidence.report_ids,[101]);
    assert.equal(estimate.json().estimate.valid_at,"2026-09-25T00:00:00Z");
    assert.deepEqual(estimate.json().estimate.evidence.combats_detail,[{
      report_id:101,occurred_at:"2026-09-25T00:01:00Z",observed_at:"2026-09-25T00:01:00Z"
    }]);
    assert.equal(estimate.json().estimate.evidence.spy_observed_at,"2026-09-25T00:00:00Z");
    assert.equal(estimate.json().estimate.confidence_interval.level,0.95);
    assert.ok(estimate.json().estimate.confidence_interval.bounds.soldats.minimum < 100);
    assert.equal(estimate.json().estimate.confidence_interval.bounds.soldats.maximum,100);
    assert.equal(estimate.json().simulation,undefined);
    assert.equal(estimate.json().attacker,undefined);
    spyPopulation = 0;
    const unknown = await app.inject({method:"POST",url:"/v1/modules/wai-estimate/api/calculate",headers,
      payload:{source_player_id:958,target_id:42}});
    assert.equal(unknown.statusCode,200);
    assert.equal(unknown.json().status,"unknown");
    assert.equal(unknown.json().estimate,null);
    assert.equal((await app.inject({method:"POST",url:"/v1/modules/wai-estimate/api/calculate",headers,
      payload:{source_player_id:959,target_id:42}})).statusCode,403);
  }finally{await app.close();}
});
