import assert from "node:assert/strict";
import test from "node:test";
import type { FastifyRequest } from "fastify";
import type { Database } from "./database.ts";
import { markUnambiguousPlayer,verifiedPlayer } from "./request-identity.ts";

test("telemetry attributes only an unambiguous credential identity",async()=>{
  const request={} as FastifyRequest;
  const ambiguous={query:async()=>({rows:[{player_id:null}]})} as unknown as Database;
  await markUnambiguousPlayer(ambiguous,request,"hash",970020);
  assert.equal(verifiedPlayer(request),null);
  const different={query:async()=>({rows:[{player_id:"970021"}]})} as unknown as Database;
  await markUnambiguousPlayer(different,request,"hash",970020);
  assert.equal(verifiedPlayer(request),null);
  const unavailable={query:async()=>{throw new Error("telemetry unavailable");}} as unknown as Database;
  await markUnambiguousPlayer(unavailable,request,"hash",970020);
  assert.equal(verifiedPlayer(request),null);
  const proven={query:async()=>({rows:[{player_id:"970020"}]})} as unknown as Database;
  await markUnambiguousPlayer(proven,request,"hash",970020);
  assert.equal(verifiedPlayer(request),970020);
});
