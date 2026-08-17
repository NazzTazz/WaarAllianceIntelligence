import type { FastifyInstance, FastifyRequest } from "fastify";
import type { QueryResultRow } from "pg";

import { extractBearerToken, hashBearerToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { BadRequestError, ForbiddenScopeError, UnauthorizedError } from "./errors.ts";

type JsonObject = Record<string, unknown>;

interface RegistrationRequest {
  readonly playerId: number;
  readonly allianceId: number | null;
}

interface RegistrationRow extends QueryResultRow {
  result: unknown;
}

interface RegistrationResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly registered?: boolean;
  readonly source_player_id?: number;
  readonly alliance_id?: number | null;
  readonly alliance_key?: string;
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

function registrationResult(value: unknown): RegistrationResult {
  const result = record(value);
  if (!result || typeof result.ok !== "boolean") throw new Error("invalid wai_register_credential result");
  return result as unknown as RegistrationResult;
}

export function registerRegistrationRoute(app: FastifyInstance, database: Database): void {
  app.post("/v1/register", async (request, reply) => {
    const token = extractBearerToken(authorization(request));
    if (!token) throw new UnauthorizedError();

    let registration: RegistrationRequest;
    try {
      registration = validateRegistrationRequest(request.body);
    } catch (error) {
      throw new BadRequestError(error instanceof Error ? error.message : "requête invalide");
    }

    const stored = await database.query<RegistrationRow>(
      "select public.wai_register_credential($1, $2, $3) as result",
      [hashBearerToken(token), registration.playerId, registration.allianceId]
    );
    const result = registrationResult(stored.rows[0]?.result);
    if (!result.ok) {
      if (result.error === "credential_revoked") throw new UnauthorizedError();
      if (result.error === "scope_revoked") throw new ForbiddenScopeError();
      throw new Error("credential registration failed");
    }
    return reply.send(result);
  });
}
