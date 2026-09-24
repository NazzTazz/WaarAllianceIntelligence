import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { resolveAdminActor } from "./admin.ts";
import type { Database } from "./database.ts";
import { AppError } from "./errors.ts";

export const MODULE_DISCOVERY_SCHEMA_VERSION = 2;
export const MODULE_HOST_CONTRACT_VERSION = 2;
export const ADMIN_MODULE_ID = "wai-admin";
export const ADMIN_MODULE_VERSION = "0.5.7";
// The source is packaged beside the API, never in the common userscript.
const ADMIN_MODULE_SOURCE = readFileSync(new URL("../../modules/admin.mjs", import.meta.url), "utf8");
export const ADMIN_MODULE_SHA256 = createHash("sha256").update(ADMIN_MODULE_SOURCE).digest("hex");

export function assertModuleConfiguration(env: NodeJS.ProcessEnv): void {
  if (env.WAI_ADMIN_MODULE_ENTITLEMENTS?.trim()) {
    throw new Error("WAI_ADMIN_MODULE_ENTITLEMENTS was replaced by PostgreSQL administration roles");
  }
}

export function registerModuleDiscoveryRoute(
  app: FastifyInstance,
  database: Database
): void {
  const resolveEntitlement = async (authorization: string | undefined) => {
    return resolveAdminActor(database, authorization);
  };

  app.get("/v1/modules", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    reply.header("vary", "Authorization, Origin");
    const entitlement = await resolveEntitlement(request.headers.authorization);
    return {
      ok: true,
      schema_version: MODULE_DISCOVERY_SCHEMA_VERSION,
      host_contract_version: MODULE_HOST_CONTRACT_VERSION,
      modules: entitlement ? [{
        id: ADMIN_MODULE_ID,
        version: ADMIN_MODULE_VERSION,
        host_contract_version: MODULE_HOST_CONTRACT_VERSION,
        sha256: ADMIN_MODULE_SHA256,
        role: entitlement.role
      }] : []
    };
  });

  app.get<{ Params: { id: string; version: string } }>("/v1/modules/:id/:version/code", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    reply.header("vary", "Authorization, Origin");
    reply.header("x-content-type-options", "nosniff");
    const entitlement = await resolveEntitlement(request.headers.authorization);
    // No filesystem path or arbitrary import is derived from a request parameter.
    if (!entitlement || request.params.id !== ADMIN_MODULE_ID || request.params.version !== ADMIN_MODULE_VERSION) {
      throw new AppError(403, "module_forbidden", "module non autorisé");
    }
    return reply.type("text/javascript; charset=utf-8").send(ADMIN_MODULE_SOURCE);
  });

  app.get<{ Params: { id: string } }>("/v1/modules/:id/proof", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    reply.header("vary", "Authorization, Origin");
    const entitlement = await resolveEntitlement(request.headers.authorization);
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
