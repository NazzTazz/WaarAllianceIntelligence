import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import { simulateSpy } from "./simulator.js";
import { bearer, credentialScope, validateSimulationOptions, validateSimulationRequests } from "../_shared/contracts.js";

const corsHeaders = {
  "access-control-allow-origin": "https://waar.me",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
async function sha256(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "méthode non autorisée" }, 405);
  try {
    const token = bearer(req);
    if (!token || token.length > 256) return json({ ok: false, error: "non autorisé" }, 401);
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const tokenHash = await sha256(token);
    const { data: credential, error: credentialError } = await supabase.from("ingestion_credentials")
      .select("token_hash").eq("token_hash", tokenHash).eq("active", true).maybeSingle();
    if (credentialError) throw credentialError;
    if (!credential) return json({ ok: false, error: "non autorisé" }, 401);

    const body = await req.json();
    const { mode, weather } = validateSimulationOptions(body);
    const requests = validateSimulationRequests(body);
    const attackerIds = [...new Set(requests.map(({ attackerId }) => attackerId))];
    if (attackerIds.length !== 1) return json({ ok: false, error: "un seul attaquant autorisé par requête" }, 400);
    const { data: scopes, error: scopeError } = await supabase.from("ingestion_credential_scopes")
      .select("source_player_id,alliance_key,active").eq("token_hash", tokenHash).eq("active", true);
    if (scopeError) throw scopeError;
    const attackerScopes = (scopes ?? []).filter((candidate) => Number(candidate.source_player_id) === attackerIds[0]);
    if (attackerScopes.length !== 1) {
      return json({ ok: false, error: "attaquant hors périmètre" }, 403);
    }
    const scope = credentialScope(scopes, attackerIds[0], attackerScopes[0].alliance_key);
    if (!scope) return json({ ok: false, error: "attaquant hors périmètre" }, 403);

    const targetIds = [...new Set(requests.map(({ targetId }) => targetId))];
    const [{ data: armyRows, error: armyError }, { data: mineRows, error: mineError }, { data: playerRows, error: playerError }] = await Promise.all([
      supabase.from("army_snapshots_v2").select("source_player_id,alliance_key,observed_at,or_disponible,glwaare,soldats,lanciers,archers,chevaliers,attaque,defense,moral,boosted,barracks_level,barracks_multiplier")
        .in("source_player_id", attackerIds).eq("alliance_key", scope.alliance_key).order("observed_at", { ascending: false }),
      supabase.from("mine_snapshots_v2").select("source_player_id,alliance_key,observed_at,production_h,production_prisonniers_h")
        .in("source_player_id", attackerIds).eq("alliance_key", scope.alliance_key).order("observed_at", { ascending: false }),
      supabase.from("raw_events_v2").select("source_player_id,source_player_name,observed_at")
        .in("source_player_id", attackerIds).eq("alliance_key", scope.alliance_key).order("observed_at", { ascending: false }),
    ]);
    if (armyError || mineError || playerError) throw armyError || mineError || playerError;
    const latestBy = (rows: any[] | null, field: string) => {
      const map = new Map<number, any>();
      for (const row of rows ?? []) if (!map.has(Number(row[field]))) map.set(Number(row[field]), row);
      return map;
    };
    const armies = latestBy(armyRows, "source_player_id");
    const mines = latestBy(mineRows, "source_player_id");
    const players = latestBy(playerRows, "source_player_id");
    const allianceKeys = [scope.alliance_key];

    let spies: any[] = [];
    let combats: any[] = [];
    if (allianceKeys.length) {
      const targetList = targetIds.join(",");
      const [{ data: spyRows, error: spyError }, { data: combatRows, error: combatError }] = await Promise.all([
        supabase.from("spy_reports_v2").select("source_player_id,alliance_key,report_id,cible,cible_id,or_cible,population,glwaare,moral,occurred_at,observed_at")
          .in("alliance_key", allianceKeys).in("cible_id", targetIds).order("report_id", { ascending: false }),
        supabase.from("combat_reports_v2").select("source_player_id,alliance_key,report_id,occurred_at,observed_at,attaquant_id,defenseur_id,pertes_attaquant_soldats,pertes_attaquant_lanciers,pertes_attaquant_archers,pertes_attaquant_chevaliers,pertes_defenseur_soldats,pertes_defenseur_lanciers,pertes_defenseur_archers,pertes_defenseur_chevaliers")
          .in("alliance_key", allianceKeys).or(`attaquant_id.in.(${targetList}),defenseur_id.in.(${targetList})`).order("report_id", { ascending: false }).limit(2000),
      ]);
      if (spyError || combatError) throw spyError || combatError;
      spies = spyRows ?? [];
      combats = combatRows ?? [];
    }

    const results = Object.fromEntries(requests.map(({ attackerId, targetId, viewedReportId, defenderMode, defenderPopulation, requestKey }) => {
      const key = requestKey;
      const army = armies.get(attackerId);
      if (!army) return [key, { attacker_id: attackerId, target_id: targetId, status: "unknown", icon: "⚪", label: "Armée de l’attaquant inconnue" }];
      const allianceKey = army.alliance_key;
      const spy = spies.find((row) => row.alliance_key === allianceKey && Number(row.cible_id) === targetId);
      if (!spy) return [key, { attacker_id: attackerId, target_id: targetId, status: "unknown", icon: "⚪", label: "Aucun espionnage partagé dans cette alliance" }];
      const targetCombats = combats.filter((combat) => combat.alliance_key === allianceKey
        && (Number(combat.attaquant_id) === targetId || Number(combat.defenseur_id) === targetId));
      const player = players.get(attackerId);
      const simulation = simulateSpy({
        spy,
        army,
        mine: mines.get(attackerId) ?? null,
        combats: targetCombats,
        attacker: { id: attackerId, name: player?.source_player_name || `Joueur ${attackerId}` },
        weather,
        defenderMode,
        defenderPopulation,
      });
      const safeAttacker = simulation.attacker ? {
        id: simulation.attacker.id,
        name: simulation.attacker.name,
        soldats: simulation.attacker.soldats,
        lanciers: simulation.attacker.lanciers,
        archers: simulation.attacker.archers,
        chevaliers: simulation.attacker.chevaliers,
        attack: simulation.attacker.attack,
        observed_at: simulation.attacker.observed_at,
      } : null;
      const latestEvidence = targetCombats[0] ?? null;
      const newer = viewedReportId !== null && Number(spy.report_id) > viewedReportId
        ? {
          origin: Number(spy.source_player_id) === attackerId ? "personal" : "community",
          report_id: Number(spy.report_id),
          occurred_at: spy.occurred_at || null,
          observed_at: spy.observed_at || null,
          target: {
            id: spy.cible_id == null ? null : Number(spy.cible_id),
            name: spy.cible || null,
            population: spy.population == null ? null : Number(spy.population),
            gold: spy.or_cible == null ? null : Number(spy.or_cible),
            glwaare: spy.glwaare == null ? null : Number(spy.glwaare),
            moral: spy.moral || null,
          },
        }
        : null;
      const composition = simulation.inference
        ? {
          kind: simulation.inference.kind || "inferred",
          origin: simulation.inference.origin || "combat_reports",
          valid_at: latestEvidence?.occurred_at || latestEvidence?.observed_at || null,
          confidence: simulation.inference.confidence || null,
        }
        : null;
      return [key, {
        ...simulation,
        attacker: safeAttacker,
        attacker_id: attackerId,
        target_id: targetId,
        source_spy_report_id: Number(spy.report_id),
        intelligence: { newer, composition },
      }];
    }));
    return json({ ok: true, mode, weather, results, generated_at: new Date().toISOString() });
  } catch (error) {
    console.error(error);
    return json({ ok: false, error: error instanceof Error ? error.message : "erreur interne" }, 400);
  }
});
