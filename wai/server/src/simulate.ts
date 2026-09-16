import type { FastifyInstance, FastifyRequest } from "fastify";
import type { QueryResultRow } from "pg";

// Canonical plain-JavaScript engine shared with Supabase and simulator scenarios.
// @ts-expect-error The executable canonical engine intentionally has no TypeScript declaration.
import { simulateSpy } from "../../shared/simulation.js";
import { resolveCredentialToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { BadRequestError, ForbiddenScopeError } from "./errors.ts";
import type { Membership } from "./membership.ts";
import { observedPlayerName } from "./ingest-contract.ts";
import { validateSimulationEnvelope } from "./simulate-contract.ts";

type JsonObject = Record<string, unknown>;

interface ScopeRow extends QueryResultRow {
  alliance_key: string;
}

interface DataRow extends QueryResultRow {
  source_player_id: string | number;
  alliance_key: string;
  observed_at: Date | string;
}

interface PlayerRow extends DataRow {
  source_player_name: string | null;
}

interface SpyRow extends DataRow {
  report_id: string | number;
  cible: string;
  cible_id: string | number | null;
  or_cible: string | number | null;
  population: string | number | null;
  glwaare: string | number | null;
  moral: string | null;
  occurred_at: string | null;
}

interface CombatRow extends DataRow {
  report_id: string | number;
  occurred_at: string | null;
  attaquant: string;
  attaquant_id: string | number | null;
  defenseur: string;
  defenseur_id: string | number | null;
  pertes_attaquant_soldats: string | number | null;
  pertes_attaquant_lanciers: string | number | null;
  pertes_attaquant_archers: string | number | null;
  pertes_attaquant_chevaliers: string | number | null;
  pertes_defenseur_soldats: string | number | null;
  pertes_defenseur_lanciers: string | number | null;
  pertes_defenseur_archers: string | number | null;
  pertes_defenseur_chevaliers: string | number | null;
}

function authorization(request: FastifyRequest): string | undefined {
  const value = request.headers.authorization;
  return Array.isArray(value) ? value[0] : value;
}

function parseRequest(body: unknown) {
  try {
    return validateSimulationEnvelope(body);
  } catch (error) {
    throw new BadRequestError(error instanceof Error ? error.message : "requête invalide");
  }
}

function asObject(value: unknown): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid shared simulation result");
  return value as JsonObject;
}

function asOptionalObject(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function normalizedIdentity(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase("fr-FR");
}

function combatMatchesTarget(row: CombatRow, targetId: number, targetName: string): boolean {
  const name = normalizedIdentity(targetName);
  const sideMatches = (id: string | number | null, sideName: unknown) =>
    id !== null && id !== undefined
      ? Number(id) === targetId
      : name !== "" && normalizedIdentity(sideName) === name;
  return sideMatches(row.attaquant_id, row.attaquant)
    || sideMatches(row.defenseur_id, row.defenseur);
}

async function uniqueScope(database: Database, tokenHash: string, attackerId: number): Promise<string> {
  const scopes = await database.query<ScopeRow>(
    `select alliance_key
       from public.ingestion_credential_scopes
      where token_hash = $1 and source_player_id = $2 and active
      order by alliance_key
      limit 2`,
    [tokenHash, attackerId]
  );
  if (scopes.rowCount !== 1 || !scopes.rows[0]) throw new ForbiddenScopeError();
  return scopes.rows[0].alliance_key;
}

export function registerSimulateRoute(app: FastifyInstance, database: Database, membership?: Membership): void {
  app.post("/v1/simulate", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const tokenHash = await resolveCredentialToken(database, authorization(request));
    const parsed = parseRequest(request.body);
    const attackerIds = [...new Set(parsed.requests.map((item) => item.attackerId))];
    if (attackerIds.length !== 1 || attackerIds[0] === undefined) {
      throw new BadRequestError("un seul attaquant autorisé par requête");
    }
    const attackerId = attackerIds[0];
    const simulate = async (database: Database) => {
      const allianceKey = await uniqueScope(database, tokenHash, attackerId);
      const targetIds = [...new Set(parsed.requests.map((item) => item.targetId))];

      const [army, mine, player, spies] = await Promise.all([
        database.query<DataRow>(
          `select source_player_id, alliance_key, observed_at, or_disponible, glwaare,
                  soldats, lanciers, archers, chevaliers, attaque, defense, moral,
                  boosted, barracks_level, barracks_multiplier
             from public.army_snapshots_v2
            where source_player_id = $1
            order by observed_at desc limit 1`,
          [attackerId]
        ),
        database.query<DataRow>(
          `select source_player_id, alliance_key, observed_at, production_h, production_prisonniers_h
             from public.mine_snapshots_v2
            where source_player_id = $1
            order by observed_at desc limit 1`,
          [attackerId]
        ),
        database.query<PlayerRow>(
          `select source_player_id, alliance_key, source_player_name, observed_at
             from public.raw_events_v2
            where source_player_id = $1 and source_player_name is not null
            order by observed_at desc limit 1`,
          [attackerId]
        ),
        database.query<SpyRow>(
          `select distinct on (report_id)
                  source_player_id, alliance_key, report_id, cible, cible_id, or_cible,
                  population, glwaare, moral, occurred_at, observed_at
             from public.spy_reports_v2
            where cible_id = any($3::bigint[])
              and (source_player_id = $1 or alliance_key = $2 or cible_id = $1)
            order by report_id desc,
                     case when source_player_id = $1 then 0 when alliance_key = $2 then 1 else 2 end,
                     observed_at desc
            limit 2000`,
          [attackerId, allianceKey, targetIds]
        )
      ]);

      const targetNames = [...new Set(spies.rows
        .filter((row) => row.cible_id !== null && targetIds.includes(Number(row.cible_id)))
        .map((row) => normalizedIdentity(row.cible))
        .filter(Boolean))];
      const combats = await database.query<CombatRow>(
        `select distinct on (report_id)
                source_player_id, alliance_key, report_id, occurred_at, observed_at,
                attaquant, attaquant_id, defenseur, defenseur_id,
                pertes_attaquant_soldats, pertes_attaquant_lanciers,
                pertes_attaquant_archers, pertes_attaquant_chevaliers,
                pertes_defenseur_soldats, pertes_defenseur_lanciers,
                pertes_defenseur_archers, pertes_defenseur_chevaliers
           from public.combat_reports_v2
          where (attaquant_id = any($3::bigint[]) or defenseur_id = any($3::bigint[])
            or (attaquant_id is null and lower(regexp_replace(btrim(attaquant), '[[:space:]]+', ' ', 'g')) = any($4::text[]))
            or (defenseur_id is null and lower(regexp_replace(btrim(defenseur), '[[:space:]]+', ' ', 'g')) = any($4::text[])))
            and (source_player_id = $1 or alliance_key = $2
              or attaquant_id = $1 or defenseur_id = $1)
          order by report_id desc,
                   case when source_player_id = $1 then 0 when alliance_key = $2 then 1 else 2 end,
                   observed_at desc
          limit 2000`,
        [attackerId, allianceKey, targetIds, targetNames]
      );

      const armyRow = army.rows[0] ?? null;
      const mineRow = mine.rows[0] ?? null;
      const realPlayerName = observedPlayerName(player.rows[0]?.source_player_name);
      const results = Object.fromEntries(parsed.requests.map((item) => {
        if (!armyRow) {
          return [item.requestKey, {
            attacker_id: item.attackerId,
            target_id: item.targetId,
            status: "unknown",
            icon: "⚪",
            label: "Armée de l’attaquant inconnue"
          }];
        }
        const spy = spies.rows.find((row) => Number(row.cible_id) === item.targetId);
        if (!spy) {
          return [item.requestKey, {
            attacker_id: item.attackerId,
            target_id: item.targetId,
            status: "unknown",
            icon: "⚪",
            label: "Aucun espionnage accessible"
          }];
        }
        const targetCombats = combats.rows.filter((row) => combatMatchesTarget(row, item.targetId, spy.cible));
        const simulation = asObject(simulateSpy({
          spy,
          army: armyRow,
          mine: mineRow,
          combats: targetCombats,
          attacker: { id: item.attackerId, name: realPlayerName },
          weather: parsed.weather,
          defenderMode: item.defenderMode,
          defenderPopulation: item.defenderPopulation
        }));
        const simulatedAttacker = asOptionalObject(simulation.attacker);
        const safeAttacker = simulatedAttacker ? {
          id: simulatedAttacker.id,
          name: realPlayerName,
          soldats: simulatedAttacker.soldats,
          lanciers: simulatedAttacker.lanciers,
          archers: simulatedAttacker.archers,
          chevaliers: simulatedAttacker.chevaliers,
          attack: simulatedAttacker.attack,
          observed_at: simulatedAttacker.observed_at,
          moral: simulatedAttacker.moral,
          boosted: simulatedAttacker.boosted,
          barracks_level: simulatedAttacker.barracks_level,
          barracks_multiplier: simulatedAttacker.barracks_multiplier
        } : null;
        const newer = item.viewedReportId !== null && Number(spy.report_id) > item.viewedReportId ? {
          origin: Number(spy.source_player_id) === item.attackerId ? "personal" : "community",
          report_id: Number(spy.report_id),
          occurred_at: spy.occurred_at,
          observed_at: spy.observed_at,
          target: {
            id: spy.cible_id === null ? null : Number(spy.cible_id),
            name: spy.cible || null,
            population: spy.population === null ? null : Number(spy.population),
            gold: spy.or_cible === null ? null : Number(spy.or_cible),
            glwaare: spy.glwaare === null ? null : Number(spy.glwaare),
            moral: spy.moral || null
          }
        } : null;
        const inference = asOptionalObject(simulation.inference);
        const inferenceEvidence = asOptionalObject(inference?.evidence);
        const evidenceReportIds = new Set(
          Array.isArray(inferenceEvidence?.report_ids)
            ? inferenceEvidence.report_ids.map((reportId) => Number(reportId))
            : []
        );
        const latestEvidence = targetCombats.find((row) => evidenceReportIds.has(Number(row.report_id))) ?? null;
        const composition = inference ? {
          kind: inference.kind || "inferred",
          origin: inference.origin || "combat_reports",
          valid_at: latestEvidence?.occurred_at || latestEvidence?.observed_at || null,
          confidence: inference.confidence || null
        } : null;
        return [item.requestKey, {
          ...simulation,
          attacker: safeAttacker,
          attacker_id: item.attackerId,
          target_id: item.targetId,
          source_spy_report_id: Number(spy.report_id),
          intelligence: { newer, composition }
        }];
      }));
      return { ok: true, mode: parsed.mode, weather: parsed.weather, results, generated_at: new Date().toISOString() };
    };
    return membership ? await membership.run(authorization(request), attackerId, null, simulate) : await simulate(database);
  });
}
