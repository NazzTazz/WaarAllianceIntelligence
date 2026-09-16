import type { FastifyInstance } from "fastify";
import type { QueryResultRow } from "pg";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { resolveCredentialToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { AppError } from "./errors.ts";

export const MODULE_DISCOVERY_SCHEMA_VERSION = 2;
export const MODULE_HOST_CONTRACT_VERSION = 1;
export const ADMIN_MODULE_ID = "wai-admin";
export const ADMIN_MODULE_VERSION = "0.1.0-poc.2";
// The source is packaged beside the API, never in the common userscript.
const ADMIN_MODULE_SOURCE = readFileSync(new URL("../../modules/admin.mjs", import.meta.url), "utf8");
export const ADMIN_MODULE_SHA256 = createHash("sha256").update(ADMIN_MODULE_SOURCE).digest("hex");

export type AdministrativeRole = "administrator" | "maintainer";

export interface ModuleDiscoveryConfig {
  readonly entitlements: ReadonlyMap<number, AdministrativeRole>;
}

interface IdentityRow extends QueryResultRow {
  source_player_id: string;
}

function parseEntitlement(entry: string): readonly [number, AdministrativeRole] {
  const match = entry.match(/^([1-9][0-9]*):(administrator|maintainer)$/);
  if (!match?.[1] || !match[2]) {
    throw new Error("WAI_ADMIN_MODULE_ENTITLEMENTS must contain player_id:administrator or player_id:maintainer entries");
  }
  const playerId = Number(match[1]);
  if (!Number.isSafeInteger(playerId)) {
    throw new Error("WAI_ADMIN_MODULE_ENTITLEMENTS contains an invalid player ID");
  }
  return [playerId, match[2] as AdministrativeRole];
}

export function moduleDiscoveryConfig(env: NodeJS.ProcessEnv): ModuleDiscoveryConfig {
  const raw = env.WAI_ADMIN_MODULE_ENTITLEMENTS?.trim();
  if (!raw) return Object.freeze({ entitlements: new Map<number, AdministrativeRole>() });
  const entitlements = new Map<number, AdministrativeRole>();
  for (const item of raw.split(",")) {
    const [playerId, role] = parseEntitlement(item.trim());
    if (entitlements.has(playerId)) {
      throw new Error("WAI_ADMIN_MODULE_ENTITLEMENTS contains a duplicate player ID");
    }
    entitlements.set(playerId, role);
  }
  return Object.freeze({ entitlements });
}

export function registerModuleDiscoveryRoute(
  app: FastifyInstance,
  database: Database,
  config: ModuleDiscoveryConfig
): void {
  const resolveEntitlement = async (authorization: string | undefined) => {
    const tokenHash = await resolveCredentialToken(database, authorization);
    const identities = await database.query<IdentityRow>(
      `select distinct source_player_id::text
         from public.ingestion_credential_scopes
        where token_hash = $1 and active
        order by source_player_id
        limit 2`,
      [tokenHash]
    );
    const identity = identities.rowCount === 1 ? identities.rows[0] : undefined;
    const playerId = identity ? Number(identity.source_player_id) : null;
    const role = playerId === null ? undefined : config.entitlements.get(playerId);
    return playerId !== null && role ? { playerId, role } : null;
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
