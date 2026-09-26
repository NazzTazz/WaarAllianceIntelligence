import type { FastifyRequest } from "fastify";
import type { Database } from "./database.ts";

const verified = new WeakMap<FastifyRequest,number>();
const codes = new WeakMap<FastifyRequest,string>();
export function markVerifiedPlayer(request: FastifyRequest, playerId: number): void {
  if (Number.isSafeInteger(playerId) && playerId > 0) verified.set(request,playerId);
}
export function verifiedPlayer(request: FastifyRequest): number | null { return verified.get(request) ?? null; }
export async function markUnambiguousPlayer(database:Database,request:FastifyRequest,tokenHash:string,expected:number):Promise<void>{
  try{
    const proof=await database.query<{player_id:string|null}>(
      "select wai_internal.membership_identity($1)::text as player_id",[tokenHash]);
    if(Number(proof.rows[0]?.player_id)===expected)markVerifiedPlayer(request,expected);
  }catch{
    // Optional telemetry must never change the request outcome.
  }
}
export function markApplicationCode(request:FastifyRequest,code:string):void {
  if(/^[a-z][a-z0-9_]{0,59}$/.test(code))codes.set(request,code);
}
export function applicationCode(request:FastifyRequest):string|null {return codes.get(request)??null;}
