import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { QueryResultRow } from "pg";

import { requireCredentialScope, resolveCredentialToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { AppError, BadRequestError, ForbiddenScopeError } from "./errors.ts";
import type { Membership, MembershipProof } from "./membership.ts";
import { requireCurrentContext } from "./membership.ts";
import { createIngestBatch, validateIngestEnvelope } from "./ingest-contract.ts";
import { resolvePlayerName } from "./player-identity.ts";
import { recordClientActivity } from "./client-activity.ts";
import { markVerifiedPlayer,markUnambiguousPlayer } from "./request-identity.ts";

interface IngestResultRow extends QueryResultRow {
  result: unknown;
}

interface IngestResult {
  readonly ok: boolean;
  readonly accepted: number;
  readonly duplicates: number;
  readonly conflicts: number;
  readonly results: readonly { readonly event_id: string; readonly status: string }[];
  readonly error?: string;
}

function authorization(request: FastifyRequest): string | undefined {
  const value = request.headers.authorization;
  return Array.isArray(value) ? value[0] : value;
}

function parseEnvelope(body: unknown) {
  try {
    return validateIngestEnvelope(body);
  } catch (error) {
    throw new BadRequestError(error instanceof Error ? error.message : "requête invalide");
  }
}

function ingestResult(value: unknown): IngestResult {
  if (!value || typeof value !== "object" || !("ok" in value)) {
    throw new Error("invalid wai_ingest_v2 result");
  }
  return value as IngestResult;
}

function isInvalidEventDatabaseError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  const code = String(error.code);
  return code.startsWith("22") || code.startsWith("23") || code === "P0001";
}

export function registerIngestRoute(app: FastifyInstance, database: Database, membership?: Membership): void {
  const handler = async (request: FastifyRequest, reply: FastifyReply) => {
    const tokenHash = await resolveCredentialToken(database, authorization(request));
    const envelope = parseEnvelope(request.body);
    if (membership && !envelope.collectionContext) {
      throw new AppError(426, "client_update_required", "Mettez WAI à jour : contexte de collecte requis.");
    }
    const ingest = async (database: Database, proof?: MembershipProof) => {
      if (proof) {
        requireCurrentContext(proof, envelope.allianceKey);
        if (proof.revision !== envelope.collectionContext?.revision) {
          throw new AppError(409, "collection_context_stale", "Lot conservé : son contexte de collecte a changé.");
        }
      }
      const scope = await requireCredentialScope(
        database,
        tokenHash,
        envelope.sourcePlayer.id,
        envelope.allianceKey
      );
      if(proof)markVerifiedPlayer(request,scope.sourcePlayerId);
      else await markUnambiguousPlayer(database,request,tokenHash,scope.sourcePlayerId);
      if (envelope.events.length === 0) {
        return { ok: true, accepted: 0, duplicates: 0, conflicts: 0, results: [] };
      }

      let batch;
      try {
        const playerName = await resolvePlayerName(database, envelope.sourcePlayer.id, envelope.sourcePlayer.name);
        batch = createIngestBatch(envelope, playerName);
      } catch (error) {
        throw new BadRequestError(error instanceof Error ? error.message : "événement invalide");
      }

      try {
        const stored = await database.query<IngestResultRow>(
          "select public.wai_ingest_v2($1, $2::jsonb) as result",
          [scope.tokenHash, JSON.stringify(batch)]
        );
        const result = ingestResult(stored.rows[0]?.result);
        if (!result.ok && result.error === "unauthorized_scope") throw new ForbiddenScopeError();
        return result;
      } catch (error) {
        if (error instanceof ForbiddenScopeError) throw error;
        if (isInvalidEventDatabaseError(error)) throw new BadRequestError("événement invalide");
        throw error;
      }
    };
    reply.header("cache-control", "private, no-store");
    const result = membership
      ? await membership.run(authorization(request), envelope.sourcePlayer.id, envelope.allianceKey, ingest,
          id=>markVerifiedPlayer(request,id))
      : await ingest(database);
    await recordClientActivity(database, request, envelope.sourcePlayer.id, "ingest", "inconnue", result.accepted);
    return result;
  };
  app.post("/v1/ingest", handler);
  app.post("/v1/modules/wai-collector/api/ingest", handler);
}
