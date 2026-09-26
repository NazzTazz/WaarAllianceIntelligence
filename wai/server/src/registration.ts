import type { FastifyInstance, FastifyRequest } from "fastify";

import { resolveCredentialScope } from "./auth.ts";
import { markVerifiedPlayer,markUnambiguousPlayer } from "./request-identity.ts";
import type { Database } from "./database.ts";
import { BadRequestError } from "./errors.ts";
import type { Membership } from "./membership.ts";

type JsonObject = Record<string, unknown>;

interface RegistrationRequest {
  readonly playerId: number;
  readonly allianceId: number | null;
}

function record(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function positiveId(value: unknown, label: string): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error(label + " invalide");
  return id;
}

function optionalAllianceId(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  return positiveId(value, "source_alliance.id");
}

export function validateRegistrationRequest(value: unknown): RegistrationRequest {
  const body = record(value);
  if (!body || Number(body.schema_version) !== 1) throw new Error("schema_version 1 requis");
  const player = record(body.source_player);
  const alliance = record(body.source_alliance);
  return {
    playerId: positiveId(player?.id, "source_player.id"),
    allianceId: optionalAllianceId(alliance?.id)
  };
}

function authorization(request: FastifyRequest): string | undefined {
  const value = request.headers.authorization;
  return Array.isArray(value) ? value[0] : value;
}

export function registerRegistrationRoute(app: FastifyInstance, database: Database, membership?: Membership): void {
  app.post("/v1/register", async (request, reply) => {
    let registration: RegistrationRequest;
    try {
      registration = validateRegistrationRequest(request.body);
    } catch (error) {
      throw new BadRequestError(error instanceof Error ? error.message : "requête invalide");
    }

    const allianceKey = registration.allianceId === null
      ? `solo:${registration.playerId}`
      : `id:${registration.allianceId}`;
    if (membership) {
      reply.header("cache-control", "private, no-store");
      return await membership.run(authorization(request), registration.playerId, allianceKey, async (_database, proof) => {
        markVerifiedPlayer(request,registration.playerId);
        return ({
        ok: true, registered: false, source_player_id: registration.playerId,
        alliance_id: proof.alliance_key.startsWith("id:") ? Number(proof.alliance_key.slice(3)) : null,
        alliance_key: proof.alliance_key, membership_revision: proof.revision
      });},id=>markVerifiedPlayer(request,id));
    }
    // Manual fallback only confirms provisioned access. Never grant rights
    // from client-declared player or alliance identities.
    const scope=await resolveCredentialScope(
      database, authorization(request), registration.playerId, allianceKey
    );
    await markUnambiguousPlayer(database,request,scope.tokenHash,registration.playerId);
    return reply.send({
      ok: true,
      registered: false,
      source_player_id: registration.playerId,
      alliance_id: registration.allianceId,
      alliance_key: allianceKey
    });
  });
}
