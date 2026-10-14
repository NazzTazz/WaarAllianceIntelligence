import type { FastifyInstance,FastifyRequest } from "fastify";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { resolveAdminActor } from "./admin.ts";
import { resolveCredentialToken } from "./auth.ts";
import { markVerifiedPlayer } from "./request-identity.ts";
import type { Database } from "./database.ts";
import { AppError } from "./errors.ts";

export const MODULE_DISCOVERY_SCHEMA_VERSION = 2;
export const MODULE_HOST_CONTRACT_VERSION = 2;
export const STATS_MODULE_ID = "wai-stats";
export const STATS_MODULE_VERSION = "0.1.3";
export const STATS_HOST_CONTRACT_VERSION = 3;
export const ESTIMATE_MODULE_ID = "wai-estimate";
export const ESTIMATE_MODULE_VERSION = "0.2.0";
export const ARMY_LEDGER_MODULE_ID = "wai-army-ledger";
export const ARMY_LEDGER_MODULE_VERSION = "0.1.5";
export const COLLECTOR_MODULE_ID = "wai-collector";
export const COLLECTOR_MODULE_VERSION = "0.1.0";
export const COLLECTOR_HOST_CONTRACT_VERSION = 4;
export const ADMIN_MODULE_ID = "wai-admin";
export const ADMIN_MODULE_VERSION = "0.6.1";
// The source is packaged beside the API, never in the common userscript.
const ADMIN_MODULE_SOURCE = readFileSync(new URL("../../modules/admin.mjs", import.meta.url), "utf8");
export const ADMIN_MODULE_SHA256 = createHash("sha256").update(ADMIN_MODULE_SOURCE).digest("hex");
const STATS_MODULE_SOURCE = readFileSync(new URL("../../modules/stats.mjs", import.meta.url), "utf8");
export const STATS_MODULE_SHA256 = createHash("sha256").update(STATS_MODULE_SOURCE).digest("hex");
const ESTIMATE_MODULE_SOURCE = readFileSync(new URL("../../modules/estimate.mjs", import.meta.url), "utf8");
export const ESTIMATE_MODULE_SHA256 = createHash("sha256").update(ESTIMATE_MODULE_SOURCE).digest("hex");
const ARMY_LEDGER_MODULE_SOURCE = readFileSync(new URL("../../modules/army-ledger.mjs", import.meta.url), "utf8");
export const ARMY_LEDGER_MODULE_SHA256 = createHash("sha256").update(ARMY_LEDGER_MODULE_SOURCE).digest("hex");
const COLLECTOR_MODULE_SOURCE = readFileSync(new URL("../../modules/collector.mjs", import.meta.url), "utf8");
export const COLLECTOR_MODULE_SHA256 = createHash("sha256").update(COLLECTOR_MODULE_SOURCE).digest("hex");

export function assertModuleConfiguration(env: NodeJS.ProcessEnv): void {
  if (env.WAI_ADMIN_MODULE_ENTITLEMENTS?.trim()) {
    throw new Error("WAI_ADMIN_MODULE_ENTITLEMENTS was replaced by PostgreSQL administration roles");
  }
}

export function registerModuleDiscoveryRoute(
  app: FastifyInstance,
  database: Database
): void {
  const resolveEntitlement = async (request:FastifyRequest) => {
    return resolveAdminActor(database, request.headers.authorization,request);
  };
  const markTokenIdentity=async(request:FastifyRequest,hash:string)=>{
    const proof=await database.query<{player_id:string|null}>("select wai_internal.membership_identity($1)::text as player_id",[hash]);
    const player=Number(proof.rows[0]?.player_id);
    if(Number.isSafeInteger(player)&&player>0)markVerifiedPlayer(request,player);
  };

  app.get<{ Querystring: { schema?: string } }>("/v1/modules", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    reply.header("vary", "Authorization, Origin");
    const entitlement = await resolveEntitlement(request);
    if(entitlement)markVerifiedPlayer(request,entitlement.playerId);
    // Existing clients require schema 2 and at most one descriptor. Keep that
    // response stable until they have been replaced in open browser tabs.
    const multi = request.query.schema === "3";
    if (multi) await markTokenIdentity(request,await resolveCredentialToken(database, request.headers.authorization));
    return {
      ok: true,
      schema_version: multi ? 3 : MODULE_DISCOVERY_SCHEMA_VERSION,
      host_contract_version: multi ? STATS_HOST_CONTRACT_VERSION : MODULE_HOST_CONTRACT_VERSION,
      modules: [...(entitlement ? [{
        id: ADMIN_MODULE_ID,
        version: ADMIN_MODULE_VERSION,
        host_contract_version: MODULE_HOST_CONTRACT_VERSION,
        sha256: ADMIN_MODULE_SHA256,
        role: entitlement.role
      }] : []), ...(multi ? [{
        id: STATS_MODULE_ID,
        version: STATS_MODULE_VERSION,
        host_contract_version: STATS_HOST_CONTRACT_VERSION,
        sha256: STATS_MODULE_SHA256,
        role: "player",
        surface: "menu",
        label: "Stats"
      }, {
        id: COLLECTOR_MODULE_ID,
        version: COLLECTOR_MODULE_VERSION,
        host_contract_version: COLLECTOR_HOST_CONTRACT_VERSION,
        sha256: COLLECTOR_MODULE_SHA256,
        role: "collector",
        surface: "background"
      }, {
        id: ESTIMATE_MODULE_ID,
        version: ESTIMATE_MODULE_VERSION,
        host_contract_version: STATS_HOST_CONTRACT_VERSION,
        sha256: ESTIMATE_MODULE_SHA256,
        role: "player",
        surface: "contextual",
        label: "Calcul d'armée adverse"
      }, {
        id: ARMY_LEDGER_MODULE_ID,
        version: ARMY_LEDGER_MODULE_VERSION,
        host_contract_version: STATS_HOST_CONTRACT_VERSION,
        sha256: ARMY_LEDGER_MODULE_SHA256,
        role: "player",
        surface: "contextual",
        label: "Bilan armée"
      }] : [])]
    };
  });

  app.get<{ Params: { id: string; version: string } }>("/v1/modules/:id/:version/code", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    reply.header("vary", "Authorization, Origin");
    reply.header("x-content-type-options", "nosniff");
    if (request.params.id === STATS_MODULE_ID && request.params.version === STATS_MODULE_VERSION) {
      await markTokenIdentity(request,await resolveCredentialToken(database, request.headers.authorization));
      return reply.type("text/javascript; charset=utf-8").send(STATS_MODULE_SOURCE);
    }
    if (request.params.id === ESTIMATE_MODULE_ID && request.params.version === ESTIMATE_MODULE_VERSION) {
      await markTokenIdentity(request,await resolveCredentialToken(database, request.headers.authorization));
      return reply.type("text/javascript; charset=utf-8").send(ESTIMATE_MODULE_SOURCE);
    }
    if (request.params.id === ARMY_LEDGER_MODULE_ID && request.params.version === ARMY_LEDGER_MODULE_VERSION) {
      await markTokenIdentity(request,await resolveCredentialToken(database, request.headers.authorization));
      return reply.type("text/javascript; charset=utf-8").send(ARMY_LEDGER_MODULE_SOURCE);
    }
    if (request.params.id === COLLECTOR_MODULE_ID && request.params.version === COLLECTOR_MODULE_VERSION) {
      await markTokenIdentity(request,await resolveCredentialToken(database, request.headers.authorization));
      return reply.type("text/javascript; charset=utf-8").send(COLLECTOR_MODULE_SOURCE);
    }
    const entitlement = await resolveEntitlement(request);
    if(entitlement)markVerifiedPlayer(request,entitlement.playerId);
    // No filesystem path or arbitrary import is derived from a request parameter.
    if (!entitlement || request.params.id !== ADMIN_MODULE_ID || request.params.version !== ADMIN_MODULE_VERSION) {
      throw new AppError(403, "module_forbidden", "module non autorisé");
    }
    return reply.type("text/javascript; charset=utf-8").send(ADMIN_MODULE_SOURCE);
  });

  app.get<{ Params: { id: string } }>("/v1/modules/:id/proof", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    reply.header("vary", "Authorization, Origin");
    const entitlement = await resolveEntitlement(request);
    if(entitlement)markVerifiedPlayer(request,entitlement.playerId);
    if (!entitlement || request.params.id !== ADMIN_MODULE_ID) throw new AppError(403, "module_forbidden", "module non autorisé");
    return {
      ok: true,
      module: ADMIN_MODULE_ID,
      module_version: ADMIN_MODULE_VERSION,
      host_contract_version: MODULE_HOST_CONTRACT_VERSION,
      player_id: entitlement.playerId,
      role: entitlement.role
    };
  });
}
