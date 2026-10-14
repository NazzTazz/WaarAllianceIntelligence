import assert from "node:assert/strict";
import test from "node:test";
import type { QueryResult, QueryResultRow } from "pg";
import { buildApp } from "./app.ts";
import { hashBearerToken } from "./auth.ts";
import { parseConfig } from "./config.ts";
import type { Database } from "./database.ts";
const TOKEN="a".repeat(64);
const config=parseConfig({DATABASE_URL:"postgresql://wai:test@postgres:5432/wai",WAI_ALLOWED_ORIGIN:"https://waar.me"});
function result<Row extends QueryResultRow>(rows:Row[]):QueryResult<Row>{return{rows,rowCount:rows.length,command:"SELECT",oid:0,fields:[]};}
function database({ active=true, scopes=["id:42"], snapshot={observed_at:"2026-10-14T12:00:00Z",barracks_level:21,barracks_multiplier:"1.1350"} }:
  {active?:boolean;scopes?:string[];snapshot?:Record<string,unknown>|null}={}):Database{return{
  async query<Row extends QueryResultRow>(sql:string,values?:unknown[]):Promise<QueryResult<Row>>{
    if(sql.includes("from public.ingestion_credentials")){assert.deepEqual(values,[hashBearerToken(TOKEN)]);return result(active?[{found:1}]:[]) as unknown as QueryResult<Row>;}
    if(sql.includes("from public.ingestion_credential_scopes")){
      assert.deepEqual(values,[hashBearerToken(TOKEN),900001]);return result(scopes.map(alliance_key=>({alliance_key}))) as unknown as QueryResult<Row>;
    }
    if(sql.includes("wai_internal.membership_identity"))return result([{player_id:"900001"}]) as unknown as QueryResult<Row>;
    if(sql.includes("from public.army_snapshots_v2")){
      assert.match(sql,/source_player_id = \$1 and alliance_key = \$2/);
      assert.deepEqual(values,[900001,scopes[0]]);return result(snapshot?[snapshot]:[]) as unknown as QueryResult<Row>;
    }
    throw new Error("unexpected query: "+sql);
  },async end(){}
};}
test("ledger context uses canonical constants and only the player's current alliance snapshot",async()=>{
  const app=await buildApp({config,database:database(),logger:false});
  try{
    const response=await app.inject({method:"POST",url:"/v1/modules/wai-army-ledger/api/context",headers:{authorization:`Bearer ${TOKEN}`},payload:{source_player_id:900001}});
    assert.equal(response.statusCode,200,response.body);
    assert.deepEqual(response.json().barracks,{level:21,multiplier:1.135,observed_at:"2026-10-14T12:00:00Z"});
    assert.equal(response.json().model.stats.archers.attack,60);
    assert.deepEqual(response.json().model.weather.storm,{unit:"archers",factor:0.75});
    assert.match(response.headers["cache-control"]!,/private, no-store/);
  }finally{await app.close();}
});
test("ledger context refuses absent, revoked, mismatched and ambiguous scopes",async()=>{
  for(const fixture of [{active:false,scopes:["id:42"],status:401},{active:true,scopes:[],status:403},{active:true,scopes:["id:42","id:43"],status:403}]){
    const app=await buildApp({config,database:database(fixture),logger:false});
    try{
      const response=await app.inject({method:"POST",url:"/v1/modules/wai-army-ledger/api/context",headers:{authorization:`Bearer ${TOKEN}`},payload:{source_player_id:900001}});
      assert.equal(response.statusCode,fixture.status);
      assert.equal(response.json().model,undefined);
      const absent=await app.inject({method:"POST",url:"/v1/modules/wai-army-ledger/api/context",payload:{source_player_id:900001}});
      assert.equal(absent.statusCode,401);
    }finally{await app.close();}
  }
});
test("missing alliance barracks stays unknown, solo has no bonus, and invalid identities are rejected",async()=>{
  for(const fixture of [{scopes:["id:42"],snapshot:null,expected:null},{scopes:["id:42"],snapshot:{barracks_level:null,barracks_multiplier:1},expected:null},{scopes:["solo:900001"],snapshot:null,expected:{level:null,multiplier:1,observed_at:null}}]){
    const app=await buildApp({config,database:database(fixture),logger:false});
    try{
      const response=await app.inject({method:"POST",url:"/v1/modules/wai-army-ledger/api/context",headers:{authorization:`Bearer ${TOKEN}`},payload:{source_player_id:900001}});
      assert.equal(response.statusCode,200,response.body);assert.deepEqual(response.json().barracks,fixture.expected);
      const invalid=await app.inject({method:"POST",url:"/v1/modules/wai-army-ledger/api/context",headers:{authorization:`Bearer ${TOKEN}`},payload:{source_player_id:-1}});
      assert.equal(invalid.statusCode,400);
    }finally{await app.close();}
  }
});
