import type { FastifyInstance } from "fastify";
import type { QueryResultRow } from "pg";
// @ts-expect-error The canonical JavaScript model has no TypeScript declaration.
import { UNIT_STATS, WEATHER } from "../../shared/simulation.js";
import { resolveCredentialToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { BadRequestError, ForbiddenScopeError } from "./errors.ts";
import { SNAPSHOT_IN_ERA } from "./era.ts";
import type { Membership } from "./membership.ts";
import { markVerifiedPlayer, markUnambiguousPlayer } from "./request-identity.ts";

interface ScopeRow extends QueryResultRow { alliance_key: string }
interface BarracksRow extends QueryResultRow {
  observed_at: Date | string; barracks_level: string | number | null;
  barracks_multiplier: string | number | null;
}

export function registerArmyLedgerRoute(app: FastifyInstance, database: Database, membership?: Membership): void {
  app.post("/v1/modules/wai-army-ledger/api/context", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const body = request.body && typeof request.body === "object" && !Array.isArray(request.body)
      ? request.body as Record<string, unknown> : {};
    const playerId = Number(body.source_player_id);
    if (!Number.isSafeInteger(playerId) || playerId <= 0) throw new BadRequestError("identité invalide");
    const bearer = request.headers.authorization;
    const tokenHash = await resolveCredentialToken(database, bearer);
    const context = async (db: Database) => {
      const scopes = await db.query<ScopeRow>(
        `select alliance_key from public.ingestion_credential_scopes
          where token_hash = $1 and source_player_id = $2 and active
          order by alliance_key limit 2`, [tokenHash, playerId]
      );
      if (scopes.rowCount !== 1 || !scopes.rows[0]) throw new ForbiddenScopeError();
      const allianceKey = scopes.rows[0].alliance_key;
      if (membership) markVerifiedPlayer(request, playerId);
      else await markUnambiguousPlayer(db, request, tokenHash, playerId);
      const snapshot = await db.query<BarracksRow>(
        `select observed_at, barracks_level, barracks_multiplier
          from public.army_snapshots_v2
          where source_player_id = $1 and alliance_key = $2 and ${SNAPSHOT_IN_ERA}
          order by observed_at desc, event_id desc limit 1`, [playerId, allianceKey]
      );
      const row = snapshot.rows[0];
      const multiplier = row?.barracks_multiplier == null ? null : Number(row.barracks_multiplier);
      const known = row && multiplier !== null && Number.isFinite(multiplier) && multiplier >= 1
        && (row.barracks_level !== null || multiplier > 1);
      const barracks = allianceKey === `solo:${playerId}`
        ? { level: null, multiplier: 1, observed_at: null }
        : known ? { level: row.barracks_level == null ? null : Number(row.barracks_level), multiplier, observed_at: row.observed_at } : null;
      return { ok: true, model: { stats: UNIT_STATS, weather: WEATHER }, barracks };
    };
    return membership ? membership.run(bearer, playerId, null, context, id => markVerifiedPlayer(request, id)) : context(database);
  });
}
