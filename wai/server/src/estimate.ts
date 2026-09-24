import type { FastifyInstance, FastifyRequest } from "fastify";
import type { QueryResultRow } from "pg";
// The shared inference uses combat losses, without running the combat engine.
// @ts-expect-error The canonical JavaScript module intentionally has no TypeScript declaration.
import { inferComposition } from "../../shared/simulation.js";
import { resolveCredentialToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { BadRequestError, ForbiddenScopeError } from "./errors.ts";
import type { Membership } from "./membership.ts";

interface ScopeRow extends QueryResultRow { alliance_key: string }
interface SpyRow extends QueryResultRow {
  source_player_id: string | number; alliance_key: string; report_id: string | number;
  cible: string; cible_id: string | number | null; or_cible: string | number | null;
  population: string | number | null; glwaare: string | number | null; moral: string | null;
  occurred_at: string | null; observed_at: Date | string;
}
interface CombatRow extends QueryResultRow {
  source_player_id: string | number; report_id: string | number; occurred_at: string | null;
  observed_at: Date | string; attaquant: string; attaquant_id: string | number | null;
  defenseur: string; defenseur_id: string | number | null;
  pertes_attaquant_soldats: string | number | null; pertes_attaquant_lanciers: string | number | null;
  pertes_attaquant_archers: string | number | null; pertes_attaquant_chevaliers: string | number | null;
  pertes_defenseur_soldats: string | number | null; pertes_defenseur_lanciers: string | number | null;
  pertes_defenseur_archers: string | number | null; pertes_defenseur_chevaliers: string | number | null;
}

function authorization(request: FastifyRequest): string | undefined {
  const value = request.headers.authorization;
  return Array.isArray(value) ? value[0] : value;
}
function positiveId(value: unknown): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
function normalizedIdentity(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase("fr-FR");
}
function combatMatchesTarget(row: CombatRow, targetId: number, targetName: string): boolean {
  const name = normalizedIdentity(targetName);
  const sideMatches = (id: string | number | null, sideName: unknown) =>
    id !== null && id !== undefined ? Number(id) === targetId : name !== "" && normalizedIdentity(sideName) === name;
  return sideMatches(row.attaquant_id, row.attaquant) || sideMatches(row.defenseur_id, row.defenseur);
}

async function uniqueScope(database: Database, tokenHash: string, playerId: number): Promise<string> {
  const scopes = await database.query<ScopeRow>(
    `select alliance_key from public.ingestion_credential_scopes
      where token_hash = $1 and source_player_id = $2 and active
      order by alliance_key limit 2`, [tokenHash, playerId]
  );
  if (scopes.rowCount !== 1 || !scopes.rows[0]) throw new ForbiddenScopeError();
  return scopes.rows[0].alliance_key;
}

export function registerEstimateRoute(app: FastifyInstance, database: Database, membership?: Membership): void {
  app.post("/v1/modules/wai-estimate/api/calculate", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const body = request.body && typeof request.body === "object" && !Array.isArray(request.body)
      ? request.body as Record<string, unknown> : {};
    const playerId = positiveId(body.source_player_id);
    const targetId = positiveId(body.target_id);
    const viewedReportId = body.viewed_report_id == null ? null : positiveId(body.viewed_report_id);
    if (!playerId || !targetId || playerId === targetId || (body.viewed_report_id != null && !viewedReportId)) {
      throw new BadRequestError("identité ou cible invalide");
    }
    const bearer = authorization(request);
    const tokenHash = await resolveCredentialToken(database, bearer);
    const calculate = async (db: Database) => {
      const allianceKey = await uniqueScope(db, tokenHash, playerId);
      const spies = await db.query<SpyRow>(
        `select distinct on (report_id)
                source_player_id, alliance_key, report_id, cible, cible_id, or_cible,
                population, glwaare, moral, occurred_at, observed_at
           from public.spy_reports_v2
          where cible_id = $3
            and (source_player_id = $1 or alliance_key = $2 or cible_id = $1)
          order by report_id desc,
                   case when source_player_id = $1 then 0 when alliance_key = $2 then 1 else 2 end,
                   observed_at desc limit 2000`, [playerId, allianceKey, targetId]
      );
      const spy = spies.rows[0];
      if (!spy) return { ok: true, target_id: targetId, status: "unknown", reason: "Aucun espionnage accessible", estimate: null };
      const targetName = normalizedIdentity(spy.cible);
      const combats = await db.query<CombatRow>(
        `select distinct on (report_id)
                source_player_id, report_id, occurred_at, observed_at,
                attaquant, attaquant_id, defenseur, defenseur_id,
                pertes_attaquant_soldats, pertes_attaquant_lanciers,
                pertes_attaquant_archers, pertes_attaquant_chevaliers,
                pertes_defenseur_soldats, pertes_defenseur_lanciers,
                pertes_defenseur_archers, pertes_defenseur_chevaliers
           from public.combat_reports_v2
          where (attaquant_id = $3 or defenseur_id = $3
            or (attaquant_id is null and lower(regexp_replace(btrim(attaquant), '[[:space:]]+', ' ', 'g')) = $4)
            or (defenseur_id is null and lower(regexp_replace(btrim(defenseur), '[[:space:]]+', ' ', 'g')) = $4))
            and (source_player_id = $1 or alliance_key = $2
              or attaquant_id = $1 or defenseur_id = $1)
          order by report_id desc,
                   case when source_player_id = $1 then 0 when alliance_key = $2 then 1 else 2 end,
                   observed_at desc limit 2000`, [playerId, allianceKey, targetId, targetName]
      );
      const targetCombats = combats.rows.filter(row => combatMatchesTarget(row, targetId, spy.cible));
      const population = Number(spy.population);
      const usablePopulation = Number.isSafeInteger(population) && population > 0;
      const inference = usablePopulation
        ? inferComposition(population, targetCombats, targetId, 5, spy.cible)
        : null;
      const reportIds = new Set<number>((inference?.evidence.report_ids ?? []).map((id: number) => Number(id)));
      const latestEvidence = targetCombats.find(row => reportIds.has(Number(row.report_id))) ?? null;
      const newer = viewedReportId && Number(spy.report_id) > viewedReportId ? {
        origin: Number(spy.source_player_id) === playerId ? "personal" : "community",
        report_id: Number(spy.report_id), occurred_at: spy.occurred_at, observed_at: spy.observed_at,
        target: { id: targetId, name: spy.cible, population: spy.population, gold: spy.or_cible,
          glwaare: spy.glwaare, moral: spy.moral }
      } : null;
      return {
        ok: true, target_id: targetId, target: { id: targetId, name: spy.cible, population: Number(spy.population) || 0 },
        source_spy_report_id: Number(spy.report_id), status: inference?.composition ? "estimated" : "unknown",
        reason: !usablePopulation ? "Population espionnée indisponible" : inference?.composition ? null : "Aucune perte exploitable dans les combats accessibles",
        estimate: inference?.composition ? {
          composition: inference.composition, confidence: inference.confidence,
          valid_at: latestEvidence?.occurred_at || latestEvidence?.observed_at || null,
          origin: "combat_reports", evidence: inference.evidence
        } : null,
        intelligence: { newer, composition: inference?.composition ? {
          kind: "inferred", origin: "combat_reports",
          valid_at: latestEvidence?.occurred_at || latestEvidence?.observed_at || null,
          confidence: inference.confidence
        } : null }
      };
    };
    return membership ? await membership.run(bearer, playerId, null, calculate) : await calculate(database);
  });

  // Legacy clients must not retain a combat prediction after the UI is removed.
  app.post("/v1/simulate", async (_request, reply) =>
    reply.code(410).header("cache-control", "no-store").send({ ok: false, error: { code: "simulation_retired", message: "Simulation WAI retirée" } }));
}
