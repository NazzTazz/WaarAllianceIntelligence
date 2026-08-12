import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import { simulateSpy } from "./simulator.js";

const MAX_REQUESTS = 100;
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
function bearer(req: Request) {
  return req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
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
    const { data: credential, error: credentialError } = await supabase.from("ingestion_credentials")
      .select("token_hash").eq("token_hash", await sha256(token)).eq("active", true).maybeSingle();
    if (credentialError) throw credentialError;
    if (!credential) return json({ ok: false, error: "non autorisé" }, 401);

    const body = await req.json();
    const rawRequests = Array.isArray(body?.requests) ? body.requests : [];
    if (!rawRequests.length || rawRequests.length > MAX_REQUESTS) {
      return json({ ok: false, error: "requests doit contenir de 1 à 100 couples attaquant/cible" }, 400);
    }
    const requests = [...new Map(rawRequests.map((item: unknown) => {
      const attackerId = Number((item as { attacker_id?: unknown })?.attacker_id);
      const targetId = Number((item as { target_id?: unknown })?.target_id);
      const rawViewedReportId = (item as { viewed_report_id?: unknown })?.viewed_report_id;
      const weather = typeof (item as { weather?: unknown })?.weather === "string"
        ? (item as { weather?: string }).weather
        : "clear";
      const viewedReportId = rawViewedReportId === null || rawViewedReportId === undefined
        ? null
        : Number(rawViewedReportId);
      if (!Number.isSafeInteger(attackerId) || attackerId <= 0 || !Number.isSafeInteger(targetId) || targetId <= 0) return null;
      if (viewedReportId !== null && (!Number.isSafeInteger(viewedReportId) || viewedReportId <= 0)) return null;
      const requestKey = viewedReportId === null
        ? `${attackerId}:${targetId}`
        : `${attackerId}:${targetId}:${viewedReportId}`;
      return [requestKey, { attackerId, targetId, viewedReportId, weather, requestKey }];
    }).filter(Boolean) as Array<[string, { attackerId: number; targetId: number; viewedReportId: number | null; weather: string; requestKey: string }]>).values()];
    if (!requests.length) return json({ ok: false, error: "couple attaquant/cible invalide" }, 400);

    const attackerIds = [...new Set(requests.map(({ attackerId }) => attackerId))];
    const targetIds = [...new Set(requests.map(({ targetId }) => targetId))];
    const [{ data: armyRows, error: armyError }, { data: mineRows, error: mineError }, { data: playerRows, error: playerError }] = await Promise.all([
      supabase.from("army_snapshots_v2").select("source_player_id,alliance_key,observed_at,or_disponible,glwaare,soldats,lanciers,archers,chevaliers,attaque,defense,moral")
        .in("source_player_id", attackerIds).not("alliance_key", "is", null).order("observed_at", { ascending: false }),
      supabase.from("mine_snapshots_v2").select("source_player_id,alliance_key,observed_at,production_h,production_prisonniers_h")
        .in("source_player_id", attackerIds).not("alliance_key", "is", null).order("observed_at", { ascending: false }),
      supabase.from("raw_events_v2").select("source_player_id,source_player_name,observed_at")
        .in("source_player_id", attackerIds).order("observed_at", { ascending: false }),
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
    const allianceKeys = [...new Set([...armies.values()].map((row) => row.alliance_key).filter(Boolean))];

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

    const results = Object.fromEntries(requests.map(({ attackerId, targetId, viewedReportId, weather, requestKey }) => {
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
      });
      const safeAttacker = simulation.attacker ? {
        id: simulation.attacker.id,
        name: simulation.attacker.name,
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
        }
        : null;
      const composition = simulation.inference
        ? {
          kind: "inferred",
          origin: "combat_reports",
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
    return json({ ok: true, results, generated_at: new Date().toISOString() });
  } catch (error) {
    console.error(error);
    return json({ ok: false, error: error instanceof Error ? error.message : "erreur interne" }, 400);
  }
});
