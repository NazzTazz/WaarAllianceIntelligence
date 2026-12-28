import type { FastifyInstance, FastifyRequest } from "fastify";
import type { QueryResultRow } from "pg";

import { requireCredentialScope, resolveCredentialToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { recordClientActivity } from "./client-activity.ts";
import { markVerifiedPlayer,markUnambiguousPlayer } from "./request-identity.ts";
import { BadRequestError } from "./errors.ts";
import type { Membership } from "./membership.ts";
import { requireCurrentContext } from "./membership.ts";
import { currentEraStart, REPORT_IN_ERA, SNAPSHOT_IN_ERA } from "./era.ts";
import { resolvePlayerName } from "./player-identity.ts";
import {
  bucketCombats,
  bucketSnapshots,
  changedPoints,
  dailyCombats,
  eraPeriod,
  knowledgeState,
  MINIMUM_CLIENT_VERSION,
  SERVER_VERSION,
  validateStatusRequest
} from "./status-contract.ts";
import type { CombatHistoryRow, StatusRequest } from "./status-contract.ts";

interface ArmyRow extends QueryResultRow {
  observed_at: Date | string;
  attaque: string | number | null;
  defense: string | number | null;
}

interface MineRow extends QueryResultRow {
  observed_at: Date | string;
  production_h: string | number | null;
  taxes: string | number | null;
  production_prisonniers_h: string | number | null;
  pertes_prisonniers_h: string | number | null;
}

interface CombatRow extends QueryResultRow, CombatHistoryRow {
  report_id: string | number;
  attaquant: string;
  attaquant_id: string | number | null;
  defenseur: string;
  defenseur_id: string | number | null;
  butin_or: string | number | null;
  glwaare: string | number | null;
  pertes_attaquant_soldats: string | number | null;
  pertes_attaquant_lanciers: string | number | null;
  pertes_attaquant_archers: string | number | null;
  pertes_attaquant_chevaliers: string | number | null;
  pertes_defenseur_soldats: string | number | null;
  pertes_defenseur_lanciers: string | number | null;
  pertes_defenseur_archers: string | number | null;
  pertes_defenseur_chevaliers: string | number | null;
}

interface CountRow extends QueryResultRow {
  player_spy: string;
  player_combat: string;
  alliance_spy: string;
  alliance_combat: string;
  global_spy: string;
  global_combat: string;
}

interface KnowledgeRow extends QueryResultRow {
  player_name: string | null;
  identity_confirmed_at: Date | string | null;
  alliance_confirmed_at: Date | string | null;
  army_confirmed_at: Date | string | null;
  army_fingerprint: string | null;
}

function authorization(request: FastifyRequest): string | undefined {
  const value = request.headers.authorization;
  return Array.isArray(value) ? value[0] : value;
}

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function number(value: string | number | null): number {
  return Number(value ?? 0);
}

function parseRequest(body: unknown): StatusRequest {
  try {
    return validateStatusRequest(body);
  } catch (error) {
    throw new BadRequestError(error instanceof Error ? error.message : "requête invalide");
  }
}

function armyPoints(rows: readonly ArmyRow[]) {
  return rows.map((row) => ({
    at: iso(row.observed_at),
    offense: number(row.attaque),
    defense: number(row.defense)
  }));
}

function miningPoints(rows: readonly MineRow[]) {
  return rows.map((row) => ({
    at: iso(row.observed_at),
    net: number(row.production_h) - number(row.taxes)
      + number(row.production_prisonniers_h) - number(row.pertes_prisonniers_h)
  }));
}

async function evolutionDetail(database: Database, request: StatusRequest) {
  const now = Date.now();
  const eraStart = await currentEraStart(database);
  const since = new Date(Math.max(now - request.period.rangeHours * 3_600_000, eraStart)).toISOString();
  const period = eraPeriod(request.period, eraStart, request.timeZone, now);
  const [army, mining, combats] = await Promise.all([
    database.query<ArmyRow>(
      `select observed_at, attaque, defense
         from public.army_snapshots_v2
        where source_player_id = $1 and observed_at >= $2
        order by observed_at asc
        limit 2000`,
      [request.playerId, since]
    ),
    database.query<MineRow>(
      `select observed_at, production_h, taxes, production_prisonniers_h, pertes_prisonniers_h
         from public.mine_snapshots_v2
        where source_player_id = $1 and observed_at >= $2
        order by observed_at asc
        limit 2000`,
      [request.playerId, since]
    ),
    database.query<CombatRow>(
      `select report_id, occurred_at, observed_at, resultat_source,
              attaquant, attaquant_id, defenseur, defenseur_id, butin_or, glwaare,
              pertes_attaquant_soldats, pertes_attaquant_lanciers,
              pertes_attaquant_archers, pertes_attaquant_chevaliers,
              pertes_defenseur_soldats, pertes_defenseur_lanciers,
              pertes_defenseur_archers, pertes_defenseur_chevaliers
         from public.combat_reports_v2
        where source_player_id = $1 and observed_at >= $2 and ${REPORT_IN_ERA}
        order by observed_at asc
        limit 2000`,
      [request.playerId, since]
    )
  ]);
  const armyHistory = armyPoints(army.rows);
  const mineHistory = miningPoints(mining.rows);
  return {
    ok: true,
    connection: { status: "ok", serverVersion: SERVER_VERSION },
    detail: {
      period: { ...period, timeZone: request.timeZone },
      army: bucketSnapshots(armyHistory, ["offense", "defense"], period, request.timeZone),
      mining: bucketSnapshots(mineHistory, ["net"], period, request.timeZone),
      combats: bucketCombats(combats.rows, period, request.timeZone),
      combatEvents: combats.rows.map((row) => {
        const attacking = Number(row.attaquant_id) === request.playerId;
        const losses = attacking
          ? number(row.pertes_attaquant_soldats) + number(row.pertes_attaquant_lanciers)
            + number(row.pertes_attaquant_archers) + number(row.pertes_attaquant_chevaliers)
          : number(row.pertes_defenseur_soldats) + number(row.pertes_defenseur_lanciers)
            + number(row.pertes_defenseur_archers) + number(row.pertes_defenseur_chevaliers);
        return {
          reportId: Number(row.report_id),
          at: row.occurred_at || iso(row.observed_at),
          result: row.resultat_source,
          role: attacking ? "attaquant" : "défenseur",
          opponent: attacking ? row.defenseur : row.attaquant,
          loot: number(row.butin_or),
          glory: number(row.glwaare),
          losses
        };
      })
    }
  };
}

async function persistKnowledge(
  database: Database,
  request: StatusRequest,
  playerName: string | null
): Promise<KnowledgeRow> {
  const stored = await database.query<KnowledgeRow>(
    `insert into public.player_knowledge_v2 (
       player_id, alliance_key, player_name, alliance_id, alliance_name,
       identity_confirmed_at, alliance_confirmed_at, army_confirmed_at,
       army_fingerprint, client_version, last_seen_at
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
     on conflict (player_id, alliance_key) do update set
       player_name = case
         when excluded.player_name is not null
          and excluded.player_name is distinct from player_knowledge_v2.player_name
         then excluded.player_name else player_knowledge_v2.player_name end,
       alliance_id = coalesce(excluded.alliance_id, player_knowledge_v2.alliance_id),
       alliance_name = coalesce(excluded.alliance_name, player_knowledge_v2.alliance_name),
       identity_confirmed_at = coalesce(excluded.identity_confirmed_at, player_knowledge_v2.identity_confirmed_at),
       alliance_confirmed_at = coalesce(excluded.alliance_confirmed_at, player_knowledge_v2.alliance_confirmed_at),
       army_confirmed_at = coalesce(excluded.army_confirmed_at, player_knowledge_v2.army_confirmed_at),
       army_fingerprint = coalesce(excluded.army_fingerprint, player_knowledge_v2.army_fingerprint),
       client_version = excluded.client_version,
       last_seen_at = now()
     returning player_name, identity_confirmed_at, alliance_confirmed_at, army_confirmed_at, army_fingerprint`,
    [
      request.playerId,
      request.allianceKey,
      playerName,
      request.allianceId,
      request.allianceName,
      request.identityObservedAt,
      request.allianceObservedAt,
      request.armyObservedAt,
      request.armyFingerprint,
      request.clientVersion
    ]
  );
  const row = stored.rows[0];
  if (!row) throw new Error("player knowledge upsert returned no row");
  return row;
}

async function counts(database: Database, request: StatusRequest) {
  const result = await database.query<CountRow>(
    `select
       (select count(*) from public.spy_reports_v2 where source_player_id = $1 and ${REPORT_IN_ERA}) as player_spy,
       (select count(*) from public.combat_reports_v2 where source_player_id = $1 and ${REPORT_IN_ERA}) as player_combat,
       (select count(*) from public.spy_reports_v2 where alliance_key = $2 and ${REPORT_IN_ERA}) as alliance_spy,
       (select count(*) from public.combat_reports_v2 where alliance_key = $2 and ${REPORT_IN_ERA}) as alliance_combat,
       (select count(*) from public.spy_reports_v2 where ${REPORT_IN_ERA}) as global_spy,
       (select count(*) from public.combat_reports_v2 where ${REPORT_IN_ERA}) as global_combat`,
    [request.playerId, request.allianceKey]
  );
  const row = result.rows[0];
  if (!row) throw new Error("report counters returned no row");
  return {
    player: { spyReports: Number(row.player_spy), combatReports: Number(row.player_combat) },
    alliance: { spyReports: Number(row.alliance_spy), combatReports: Number(row.alliance_combat) },
    global: { spyReports: Number(row.global_spy), combatReports: Number(row.global_combat) }
  };
}

async function currentStatus(database: Database, request: StatusRequest, tokenHash: string) {
  const canonicalPlayerName = await resolvePlayerName(database, request.playerId, request.playerName);
  const confirmation = await persistKnowledge(database, request, canonicalPlayerName);
  const [reportCounts, army, mining, combats] = await Promise.all([
    counts(database, request),
    database.query<ArmyRow>(
      `select observed_at, attaque, defense from public.army_snapshots_v2
        where source_player_id = $1 and ${SNAPSHOT_IN_ERA} order by observed_at desc limit 500`,
      [request.playerId]
    ),
    database.query<MineRow>(
      `select observed_at, production_h, taxes, production_prisonniers_h, pertes_prisonniers_h
         from public.mine_snapshots_v2
        where source_player_id = $1 and ${SNAPSHOT_IN_ERA} order by observed_at desc limit 500`,
      [request.playerId]
    ),
    database.query<CombatRow>(
      `select report_id, occurred_at, observed_at, resultat_source,
              attaquant, attaquant_id, defenseur, defenseur_id, butin_or, glwaare,
              pertes_attaquant_soldats, pertes_attaquant_lanciers,
              pertes_attaquant_archers, pertes_attaquant_chevaliers,
              pertes_defenseur_soldats, pertes_defenseur_lanciers,
              pertes_defenseur_archers, pertes_defenseur_chevaliers
         from public.combat_reports_v2
        where source_player_id = $1 and ${REPORT_IN_ERA} order by observed_at desc limit 1000`,
      [request.playerId]
    )
  ]);

  const identityConfirmedAt = iso(confirmation.identity_confirmed_at);
  const allianceConfirmedAt = iso(confirmation.alliance_confirmed_at);
  const armyConfirmedAt = iso(confirmation.army_confirmed_at);
  const identity = knowledgeState(identityConfirmedAt, 24, 168, { unknown: "Non détectée", stale: "À confirmer" });
  const alliance = knowledgeState(allianceConfirmedAt, 24, 168, { unknown: "Non détectée", stale: "À confirmer" });
  let armyKnowledge = knowledgeState(armyConfirmedAt, 6, 24, { unknown: "Inconnue", stale: "À actualiser" });
  if (armyConfirmedAt && !request.armyObservedAt) {
    const recentCombat = await database.query(
      `select 1 from public.combat_reports_v2
        where observed_at > $1
          and (attaquant_id = $2 or defenseur_id = $2)
          and ${REPORT_IN_ERA}
        limit 1`,
      [armyConfirmedAt, request.playerId]
    );
    if (recentCombat.rowCount === 1) {
      armyKnowledge = {
        ...armyKnowledge,
        status: "stale",
        detail: "À actualiser",
        reason: "combat_since_snapshot",
        reasonLabel: "Un combat concernant votre compte est postérieur à la dernière confirmation de l'armée."
      };
    }
  }
  if (armyKnowledge.status === "stale" || armyKnowledge.status === "unknown") {
    armyKnowledge.action = {
      type: "visit_page",
      path: "/armee",
      label: "Actualiser l'armée",
      icon: "far fa-users-crown"
    };
  }
  if (alliance.status === "stale" || alliance.status === "unknown") {
    alliance.action = {
      type: "visit_page",
      path: "/alliance",
      label: "Confirmer l'alliance",
      icon: "far fa-shield-alt"
    };
  }

  await database.query("update public.ingestion_credentials set last_used_at = now() where token_hash = $1", [tokenHash]);
  const armyEvolution = changedPoints(armyPoints([...army.rows].reverse()), ["offense", "defense"]);
  const miningEvolution = changedPoints(miningPoints([...mining.rows].reverse()), ["net"]);
  const combatEvolution = dailyCombats([...combats.rows].reverse()).slice(-30);
  return {
    ok: true,
    connection: { status: "ok", serverVersion: SERVER_VERSION },
    client: {
      currentVersion: request.clientVersion,
      minimumVersion: MINIMUM_CLIENT_VERSION,
      updateRequired: false
    },
    stats: {
      ...reportCounts,
      totalReports: reportCounts.global.spyReports + reportCounts.global.combatReports,
      spyReports: reportCounts.player.spyReports,
      combatReports: reportCounts.player.combatReports
    },
    evolution: {
      generatedAt: new Date().toISOString(),
      army: armyEvolution,
      mining: miningEvolution,
      combats: combatEvolution
    },
    currentPlayer: {
      id: request.playerId,
      name: confirmation.player_name,
      alliance: { id: request.allianceId, name: request.allianceName },
      knowledge: { identity, alliance, army: armyKnowledge }
    }
  };
}

export function registerStatusRoute(app: FastifyInstance, database: Database, membership?: Membership): void {
  app.post("/v1/status", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const tokenHash = await resolveCredentialToken(database, authorization(request));
    const parsed = parseRequest(request.body);
    if (membership) {
      const result = await membership.run(authorization(request), parsed.playerId, parsed.allianceKey, async (database, proof) => {
        requireCurrentContext(proof, parsed.allianceKey);
        await requireCredentialScope(database, tokenHash, parsed.playerId, parsed.allianceKey);
        markVerifiedPlayer(request,parsed.playerId);
        const result = parsed.action === "evolution_detail"
          ? await evolutionDetail(database, parsed) : await currentStatus(database, parsed, tokenHash);
        return { ...result, connection: { status: "ok", serverVersion: "6" }, membership_revision: proof.revision,
          ...("client" in result ? { client: { ...result.client, minimumVersion: "3.0.0-rc.25" } } : {}) };
      },id=>markVerifiedPlayer(request,id));
      await recordClientActivity(database, request, parsed.playerId, "status", parsed.clientVersion);
      return result;
    }
    await requireCredentialScope(database, tokenHash, parsed.playerId, parsed.allianceKey);
    await markUnambiguousPlayer(database,request,tokenHash,parsed.playerId);
    const result = parsed.action === "evolution_detail"
      ? await evolutionDetail(database, parsed) : await currentStatus(database, parsed, tokenHash);
    await recordClientActivity(database, request, parsed.playerId, "status", parsed.clientVersion);
    return result;
  });
}
