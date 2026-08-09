import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const SERVER_VERSION = "3";
const MINIMUM_CLIENT_VERSION = "3.0.0-rc.10";
const corsHeaders = {
  "access-control-allow-origin": "https://waar.me",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const clean = (value: unknown, max = 200) => String(value ?? "").trim().slice(0, max);
const positiveId = (value: unknown, label: string) => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${label} invalide`);
  return parsed;
};
const optionalId = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  return positiveId(value, "identifiant");
};
const observedAt = (value: unknown) => {
  if (!value) return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error("date d'observation invalide");
  const futureTolerance = Date.now() + 5 * 60 * 1000;
  if (date.getTime() > futureTolerance) throw new Error("date d'observation située dans le futur");
  return date.toISOString();
};
const canonicalAllianceKey = (alliance: any, playerId: number) => {
  const id = optionalId(alliance?.id);
  const name = clean(alliance?.name);
  if (id) return `id:${id}`;
  if (name) throw new Error("source_alliance.id requis pour un joueur membre d'une alliance");
  return `solo:${playerId}`;
};
const bearer = (req: Request) => req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
async function sha256(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function ageLabel(value: string | null) {
  if (!value) return "Jamais confirmée";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return "À l'instant";
  if (minutes < 60) return `Il y a ${minutes} min`;
  if (minutes < 1440) return `Il y a ${Math.floor(minutes / 60)} h`;
  return `Il y a ${Math.floor(minutes / 1440)} j`;
}

type KnowledgeState = {
  status: "fresh" | "aging" | "stale" | "unknown";
  detail: string;
  updatedAt?: string;
  reason?: string;
  reasonLabel?: string;
  action?: { type: "visit_page"; path: string; label: string; icon: string };
};

function knowledgeState(value: string | null, freshHours: number, agingHours: number, labels: Record<string, string>): KnowledgeState {
  if (!value) return { status: "unknown", detail: labels.unknown, reason: "never_confirmed", reasonLabel: "WAI n'a encore reçu aucune confirmation." };
  const ageHours = Math.max(0, (Date.now() - new Date(value).getTime()) / 3600000);
  if (ageHours <= freshHours) return { status: "fresh", detail: ageLabel(value), updatedAt: value };
  if (ageHours <= agingHours) return { status: "aging", detail: ageLabel(value), updatedAt: value, reason: "age_threshold", reasonLabel: "Cette donnée approche de son seuil de fraîcheur." };
  return { status: "stale", detail: labels.stale, updatedAt: value, reason: "age_threshold", reasonLabel: `Dernière confirmation ${ageLabel(value).toLocaleLowerCase("fr-FR")}.` };
}

function changedPoints<T extends Record<string, unknown>>(rows: T[], keys: (keyof T)[], maxPoints = 80) {
  const changed = rows.filter((row, index) => index === 0 || keys.some((key) => row[key] !== rows[index - 1]?.[key]));
  if (changed.length <= maxPoints) return changed;
  const selected = new Set([0, changed.length - 1]);
  for (let index = 1; index < maxPoints - 1; index += 1) {
    selected.add(Math.round(index * (changed.length - 1) / (maxPoints - 1)));
  }
  return [...selected].sort((a, b) => a - b).map((index) => changed[index]);
}

function countOf(result: { count: number | null; error: unknown }, label: string) {
  if (result.error) throw result.error;
  if (typeof result.count !== "number") throw new Error(`compteur ${label} indisponible`);
  return result.count;
}

function zonedWallTimeToDate(value: string, timeZone = "Europe/Paris") {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const [, day, month, year, hour, minute, second = "00"] = match;
  const wallClock = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  const offsetAt = (instant: number) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second)) - instant;
  };
  let instant = wallClock - offsetAt(wallClock);
  instant = wallClock - offsetAt(instant);
  return new Date(instant);
}

function combatDate(value: unknown) {
  const raw = String(value ?? "").trim();
  const waarDate = zonedWallTimeToDate(raw);
  if (waarDate) return waarDate;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function combatDay(value: unknown) {
  const date = combatDate(value);
  if (!date) return null;
  return bucketKey(date.toISOString(), "day", "Europe/Paris");
}

function dailyCombats(rows: any[]) {
  const days = new Map<string, { day: string; wins: number; losses: number }>();
  for (const row of rows) {
    const day = combatDay(row.occurred_at || row.observed_at);
    if (!day) continue;
    const point = days.get(day) ?? { day, wins: 0, losses: 0 };
    if (row.resultat_source === "victoire") point.wins += 1;
    if (row.resultat_source === "défaite") point.losses += 1;
    days.set(day, point);
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

const DETAIL_PERIODS = {
  "24h": { key: "24h", label: "24 h", rangeHours: 24, bucketCount: 24, granularity: "hour" },
  "48h": { key: "48h", label: "48 h", rangeHours: 48, bucketCount: 48, granularity: "hour" },
  "7d": { key: "7d", label: "7 jours", rangeHours: 7 * 24, bucketCount: 7 * 24, granularity: "hour" },
  "14d": { key: "14d", label: "14 jours", rangeHours: 14 * 24, bucketCount: 14, granularity: "day" },
  "28d": { key: "28d", label: "28 jours", rangeHours: 28 * 24, bucketCount: 28, granularity: "day" },
  "56d": { key: "56d", label: "56 jours", rangeHours: 56 * 24, bucketCount: 56, granularity: "day" },
} as const;

type DetailPeriod = (typeof DETAIL_PERIODS)[keyof typeof DETAIL_PERIODS];

function detailPeriod(value: unknown): DetailPeriod {
  const key = clean(value, 8) as keyof typeof DETAIL_PERIODS;
  return DETAIL_PERIODS[key] ?? DETAIL_PERIODS["7d"];
}

function safeTimeZone(value: unknown) {
  const timeZone = clean(value, 80) || "UTC";
  try {
    new Intl.DateTimeFormat("fr-FR", { timeZone }).format(new Date());
    return timeZone;
  } catch {
    return "UTC";
  }
}

function bucketKey(value: unknown, granularity: DetailPeriod["granularity"], timeZone: string) {
  const date = combatDate(value);
  if (!date) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: granularity === "hour" ? "2-digit" : undefined,
    hourCycle: "h23",
  }).formatToParts(date).map((part) => [part.type, part.value]));
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  return granularity === "hour" ? `${day}T${parts.hour}:00` : day;
}

function bucketSnapshots(rows: any[], keys: string[], period: DetailPeriod, timeZone: string) {
  const buckets = new Map<string, any>();
  for (const row of rows) {
    const bucket = bucketKey(row.at, period.granularity, timeZone);
    if (!bucket) continue;
    buckets.set(bucket, { bucket, ...row });
  }
  return [...buckets.values()].sort((a, b) => a.bucket.localeCompare(b.bucket)).slice(-period.bucketCount)
    .map((row) => Object.fromEntries([...["bucket", "at"], ...keys].map((key) => [key, row[key]])));
}

function bucketCombats(rows: any[], period: DetailPeriod, timeZone: string) {
  const buckets = new Map<string, { bucket: string; wins: number; losses: number }>();
  for (const row of rows) {
    const bucket = bucketKey(row.occurred_at || row.observed_at, period.granularity, timeZone);
    if (!bucket) continue;
    const point = buckets.get(bucket) ?? { bucket, wins: 0, losses: 0 };
    if (row.resultat_source === "victoire") point.wins += 1;
    if (row.resultat_source === "défaite") point.losses += 1;
    buckets.set(bucket, point);
  }
  return [...buckets.values()].sort((a, b) => a.bucket.localeCompare(b.bucket)).slice(-period.bucketCount);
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
    if (!body || Number(body.schema_version) !== 1) throw new Error("schema_version 1 requis");
    const playerId = positiveId(body.source_player?.id, "source_player.id");
    const playerName = clean(body.source_player?.name) || `Joueur ${playerId}`;
    const allianceId = optionalId(body.source_alliance?.id);
    const allianceName = clean(body.source_alliance?.name) || null;
    const allianceKey = canonicalAllianceKey(body.source_alliance, playerId);
    const clientVersion = clean(body.client?.version, 40) || "inconnue";
    const action = clean(body.action, 40) || "status";
    if (!['status', 'evolution_detail'].includes(action)) throw new Error("action de statut invalide");

    if (action === "evolution_detail") {
      const period = detailPeriod(body.period);
      const timeZone = safeTimeZone(body.time_zone);
      const since = new Date(Date.now() - period.rangeHours * 3600000).toISOString();
      const [armyHistory, mineHistory, combatHistory] = await Promise.all([
        supabase.from("army_snapshots_v2").select("observed_at,attaque,defense")
          .eq("source_player_id", playerId).gte("observed_at", since).order("observed_at", { ascending: true }).limit(2000),
        supabase.from("mine_snapshots_v2").select("observed_at,production_h,taxes,production_prisonniers_h,pertes_prisonniers_h")
          .eq("source_player_id", playerId).gte("observed_at", since).order("observed_at", { ascending: true }).limit(2000),
        supabase.from("combat_reports_v2").select("report_id,occurred_at,observed_at,resultat_source,attaquant,attaquant_id,defenseur,defenseur_id,butin_or,glwaare,pertes_attaquant_soldats,pertes_attaquant_lanciers,pertes_attaquant_archers,pertes_attaquant_chevaliers,pertes_defenseur_soldats,pertes_defenseur_lanciers,pertes_defenseur_archers,pertes_defenseur_chevaliers")
          .eq("source_player_id", playerId).gte("observed_at", since).order("observed_at", { ascending: true }).limit(2000),
      ]);
      for (const result of [armyHistory, mineHistory, combatHistory]) if (result.error) throw result.error;
      const army = (armyHistory.data ?? []).map((row) => ({ at: row.observed_at, offense: Number(row.attaque ?? 0), defense: Number(row.defense ?? 0) }));
      const mining = (mineHistory.data ?? []).map((row) => ({
        at: row.observed_at,
        net: Number(row.production_h ?? 0) - Number(row.taxes ?? 0)
          + Number(row.production_prisonniers_h ?? 0) - Number(row.pertes_prisonniers_h ?? 0),
      }));
      return json({
        ok: true,
        connection: { status: "ok", serverVersion: SERVER_VERSION },
        detail: {
          period: { ...period, timeZone },
          army: bucketSnapshots(army, ["offense", "defense"], period, timeZone),
          mining: bucketSnapshots(mining, ["net"], period, timeZone),
          combats: bucketCombats(combatHistory.data ?? [], period, timeZone),
          combatEvents: (combatHistory.data ?? []).map((row: any) => {
            const attacking = Number(row.attaquant_id) === playerId;
            const prefix = attacking ? "pertes_attaquant_" : "pertes_defenseur_";
            return {
              reportId: row.report_id,
              at: row.occurred_at || row.observed_at,
              result: row.resultat_source,
              role: attacking ? "attaquant" : "défenseur",
              opponent: attacking ? row.defenseur : row.attaquant,
              loot: Number(row.butin_or ?? 0),
              glory: Number(row.glwaare ?? 0),
              losses: ["soldats", "lanciers", "archers", "chevaliers"]
                .reduce((sum, unit) => sum + Number(row[`${prefix}${unit}`] ?? 0), 0),
            };
          }),
        },
      });
    }
    const identityObservedAt = observedAt(body.observations?.identity?.observed_at);
    const allianceObservedAt = observedAt(body.observations?.alliance?.observed_at);
    const armyObservedAt = observedAt(body.observations?.army?.observed_at);
    const armyFingerprint = armyObservedAt ? clean(body.observations?.army?.fingerprint, 80) || null : null;

    const { data: previous, error: previousError } = await supabase.from("player_knowledge_v2")
      .select("identity_confirmed_at,alliance_confirmed_at,army_confirmed_at,army_fingerprint")
      .eq("player_id", playerId).eq("alliance_key", allianceKey).maybeSingle();
    if (previousError) throw previousError;
    const confirmation = {
      identity: identityObservedAt || previous?.identity_confirmed_at || null,
      alliance: allianceObservedAt || previous?.alliance_confirmed_at || null,
      army: armyObservedAt || previous?.army_confirmed_at || null,
      armyFingerprint: armyFingerprint || previous?.army_fingerprint || null,
    };
    const { error: upsertError } = await supabase.from("player_knowledge_v2").upsert({
      player_id: playerId,
      alliance_key: allianceKey,
      player_name: playerName,
      alliance_id: allianceId,
      alliance_name: allianceName,
      identity_confirmed_at: confirmation.identity,
      alliance_confirmed_at: confirmation.alliance,
      army_confirmed_at: confirmation.army,
      army_fingerprint: confirmation.armyFingerprint,
      client_version: clientVersion,
      last_seen_at: new Date().toISOString(),
    }, { onConflict: "player_id,alliance_key" });
    if (upsertError) throw upsertError;

    const [
      playerSpyCount, playerCombatCount, allianceSpyCount, allianceCombatCount,
      globalSpyCount, globalCombatCount,
      armyHistory, mineHistory, combatHistory,
    ] = await Promise.all([
      supabase.from("spy_reports_v2").select("report_id", { count: "exact", head: true }).eq("source_player_id", playerId),
      supabase.from("combat_reports_v2").select("report_id", { count: "exact", head: true }).eq("source_player_id", playerId),
      supabase.from("spy_reports_v2").select("report_id", { count: "exact", head: true }).eq("alliance_key", allianceKey),
      supabase.from("combat_reports_v2").select("report_id", { count: "exact", head: true }).eq("alliance_key", allianceKey),
      supabase.from("spy_reports_v2").select("report_id", { count: "exact", head: true }),
      supabase.from("combat_reports_v2").select("report_id", { count: "exact", head: true }),
      supabase.from("army_snapshots_v2").select("observed_at,attaque,defense")
        .eq("source_player_id", playerId).order("observed_at", { ascending: false }).limit(500),
      supabase.from("mine_snapshots_v2").select("observed_at,production_h,taxes,production_prisonniers_h,pertes_prisonniers_h")
        .eq("source_player_id", playerId).order("observed_at", { ascending: false }).limit(500),
      supabase.from("combat_reports_v2").select("occurred_at,observed_at,resultat_source")
        .eq("source_player_id", playerId).order("observed_at", { ascending: false }).limit(1000),
    ]);
    for (const result of [armyHistory, mineHistory, combatHistory]) if (result.error) throw result.error;
    const counts = {
      player: {
        spyReports: countOf(playerSpyCount, "espionnages joueur"),
        combatReports: countOf(playerCombatCount, "combats joueur"),
      },
      alliance: {
        spyReports: countOf(allianceSpyCount, "espionnages alliance"),
        combatReports: countOf(allianceCombatCount, "combats alliance"),
      },
      global: {
        spyReports: countOf(globalSpyCount, "espionnages globaux"),
        combatReports: countOf(globalCombatCount, "combats globaux"),
      },
    };

    const armyPoints = changedPoints(
      [...(armyHistory.data ?? [])].reverse().map((row) => ({
        at: row.observed_at,
        offense: Number(row.attaque ?? 0),
        defense: Number(row.defense ?? 0),
      })),
      ["offense", "defense"],
    );
    const miningPoints = changedPoints(
      [...(mineHistory.data ?? [])].reverse().map((row) => ({
        at: row.observed_at,
        net: Number(row.production_h ?? 0) - Number(row.taxes ?? 0)
          + Number(row.production_prisonniers_h ?? 0) - Number(row.pertes_prisonniers_h ?? 0),
      })),
      ["net"],
    );
    const combatPoints = dailyCombats([...(combatHistory.data ?? [])].reverse()).slice(-30);

    const identity = knowledgeState(confirmation.identity, 24, 168, { unknown: "Non détectée", stale: "À confirmer" });
    const alliance = knowledgeState(confirmation.alliance, 24, 168, { unknown: "Non détectée", stale: "À confirmer" });
    let army = knowledgeState(confirmation.army, 6, 24, { unknown: "Inconnue", stale: "À actualiser" });
    if (confirmation.army && !armyObservedAt) {
      const combatSinceArmy = await supabase.from("combat_reports_v2")
        .select("report_id", { count: "exact", head: true })
        .eq("alliance_key", allianceKey)
        .gt("observed_at", confirmation.army)
        .or(`attaquant_id.eq.${playerId},defenseur_id.eq.${playerId}`);
      if (combatSinceArmy.error) throw combatSinceArmy.error;
      if ((combatSinceArmy.count ?? 0) > 0) {
        army = {
          ...army,
          status: "stale",
          detail: "À actualiser",
          reason: "combat_since_snapshot",
          reasonLabel: "Un combat concernant votre compte est postérieur à la dernière confirmation de l'armée.",
        };
      }
    }
    if (army.status === "stale" || army.status === "unknown") {
      army.action = { type: "visit_page", path: "/armee", label: "Actualiser l'armée", icon: "far fa-users-crown" };
    }
    if (alliance.status === "stale" || alliance.status === "unknown") {
      alliance.action = { type: "visit_page", path: "/alliance", label: "Confirmer l'alliance", icon: "far fa-shield-alt" };
    }

    await supabase.from("ingestion_credentials").update({ last_used_at: new Date().toISOString() }).eq("token_hash", tokenHash);
    return json({
      ok: true,
      connection: { status: "ok", serverVersion: SERVER_VERSION },
      client: { currentVersion: clientVersion, minimumVersion: MINIMUM_CLIENT_VERSION, updateRequired: false },
      stats: {
        ...counts,
        totalReports: counts.global.spyReports + counts.global.combatReports,
        // Compatibilité avec RC0.10 pendant le remplacement progressif du userscript.
        spyReports: counts.player.spyReports,
        combatReports: counts.player.combatReports,
      },
      evolution: {
        generatedAt: new Date().toISOString(),
        army: armyPoints,
        mining: miningPoints,
        combats: combatPoints,
      },
      currentPlayer: {
        id: playerId,
        name: playerName,
        alliance: { id: allianceId, name: allianceName },
        knowledge: { identity, alliance, army },
      },
    });
  } catch (error) {
    console.error(error);
    return json({ ok: false, error: error instanceof Error ? error.message : "erreur interne" }, 400);
  }
});
