import assert from "node:assert/strict";
import test from "node:test";
import type { FastifyRequest } from "fastify";
import fastify from "fastify";
import type { Database } from "./database.ts";
import { registerApiTraffic,trafficMetrics } from "./api-traffic.ts";

const request = (url: string, method = "POST", body: unknown = undefined) =>
  ({ url, method, body }) as Pick<FastifyRequest, "url" | "method" | "body">;

test("API traffic keeps response counts separate from served frames", () => {
  assert.deepEqual(trafficMetrics(request("/v1/ingest"), 200), ["in"]);
  assert.deepEqual(trafficMetrics(request("/v1/modules/wai-collector/api/ingest"), 200), ["in"]);
  assert.deepEqual(trafficMetrics(request("/v1/status", "POST", { action: "current" }), 200), ["out"]);
  assert.deepEqual(trafficMetrics(request("/v1/status", "POST", { action: "evolution_detail" }), 200), ["out", "stats"]);
  assert.deepEqual(trafficMetrics(request("/v1/modules/wai-estimate/api/calculate"), 200), ["out", "estimate"]);
  assert.deepEqual(trafficMetrics(request("/v1/modules/wai-admin/api/analytics", "GET"), 200), ["out"]);
});

test("unauthorized and failed API calls count as errors without retaining their paths", () => {
  assert.deepEqual(trafficMetrics(request("/v1/status?token=ignored"), 401), ["error"]);
  assert.deepEqual(trafficMetrics(request("/v1/unknown"), 404), ["error"]);
  assert.deepEqual(trafficMetrics(request("/v1/simulate"), 410), ["error"]);
  assert.deepEqual(trafficMetrics(request("/v1/modules/wai-estimate/api/calculate"), 500), ["error"]);
  assert.deepEqual(trafficMetrics(request("/ready", "GET"), 200), []);
  assert.deepEqual(trafficMetrics(request("/v1/status", "OPTIONS"), 204), []);
});

test("global traffic counters survive a detailed error write failure",async()=>{
  const writes:string[]=[];
  const database={query:async(sql:string)=>{
    writes.push(sql);
    if(sql.includes("insert into wai_internal.api_error_events"))throw new Error("detail unavailable");
    return {rows:[]};
  }} as unknown as Database;
  const app=fastify({logger:false});
  registerApiTraffic(app,database);
  app.get("/v1/fail",async(_request,reply)=>reply.code(400).send({ok:false}));
  try{
    assert.equal((await app.inject("/v1/fail")).statusCode,400);
    assert.ok(writes.some(sql=>sql.includes("insert into wai_internal.api_error_events")));
    assert.ok(writes.some(sql=>sql.includes("insert into wai_internal.api_traffic_daily")));
    assert.ok(writes.some(sql=>sql.includes("insert into wai_internal.api_traffic_minute")));
  }finally{await app.close();}
});

test("detail coverage closes only after a later detailed error write succeeds",async()=>{
  const writes:string[]=[];
  let failDetail=true;
  const database={query:async(sql:string)=>{
    writes.push(sql);
    if(failDetail&&sql.includes("insert into wai_internal.api_error_events"))throw new Error("detail unavailable");
    return {rows:[]};
  }} as unknown as Database;
  const app=fastify({logger:false});
  registerApiTraffic(app,database);
  app.get("/v1/fail",async(_request,reply)=>reply.code(400).send({ok:false}));
  app.get("/v1/ok",async()=>({ok:true}));
  const closed=()=>writes.filter(sql=>sql.includes("update wai_internal.operations_coverage")).length;
  try{
    assert.equal((await app.inject("/v1/fail")).statusCode,400);
    assert.equal(closed(),0);
    assert.equal((await app.inject("/v1/ok")).statusCode,200);
    assert.equal(closed(),0,"a successful response cannot prove error detail recovery");
    failDetail=false;
    assert.equal((await app.inject("/v1/fail")).statusCode,400);
    assert.equal(closed(),1);
  }finally{await app.close();}
});

test("counter coverage closes only after a later counter write succeeds",async()=>{
  const writes:string[]=[];
  let failCounter=true;
  const database={query:async(sql:string)=>{
    writes.push(sql);
    if(failCounter&&sql.includes("insert into wai_internal.api_traffic_daily"))throw new Error("counter unavailable");
    return {rows:[]};
  }} as unknown as Database;
  const app=fastify({logger:false});
  registerApiTraffic(app,database);
  app.get("/v1/fail",async(_request,reply)=>reply.code(400).send({ok:false}));
  app.get("/v1/ok",async()=>({ok:true}));
  const closed=()=>writes.filter(sql=>sql.includes("update wai_internal.operations_coverage")).length;
  try{
    assert.equal((await app.inject("/v1/ok")).statusCode,200);
    assert.equal(closed(),0);
    assert.equal((await app.inject("/v1/fail")).statusCode,400);
    assert.equal(closed(),0,"a successful detail write cannot prove counter recovery");
    failCounter=false;
    assert.equal((await app.inject("/v1/ok")).statusCode,200);
    assert.equal(closed(),1);
  }finally{await app.close();}
});
