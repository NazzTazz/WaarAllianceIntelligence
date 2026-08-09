import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const MAX_EVENTS = 500;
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
const integer = (value: unknown, fallback: number | null = 0) => {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "boolean") throw new Error("booléen reçu à la place d'un entier");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`entier invalide: ${String(value).slice(0, 40)}`);
  return parsed;
};
const positiveId = (value: unknown, label: string) => {
  const id = integer(value, null);
  if (id === null || id <= 0) throw new Error(`${label} invalide`);
  return id;
};
const nonNegative = (value: unknown) => Math.max(0, integer(value, 0) ?? 0);
const canonicalAllianceKey = (alliance: any, playerId: number) => {
  const id = integer(alliance?.id, null);
  const name = clean(alliance?.name);
  if (id !== null) {
    if (id <= 0) throw new Error("source_alliance.id invalide");
    return `id:${id}`;
  }
  if (name) throw new Error("source_alliance.id requis pour un joueur membre d'une alliance");
  return `solo:${playerId}`;
};
const stableValue = (value: any): any => Array.isArray(value)
  ? value.map(stableValue)
  : value && typeof value === "object"
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]))
    : value;
const canonicalPayload = (value: unknown) => JSON.stringify(stableValue(value));

async function sha256(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function bearer(req: Request) {
  return req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
}
function validateEnvelope(body: any) {
  if (!body || typeof body !== "object" || Number(body.schema_version) !== 2) throw new Error("schema_version 2 requis");
  const sourcePlayer = {
    id: positiveId(body.source_player?.id, "source_player.id"),
    name: clean(body.source_player?.name) || `Joueur ${body.source_player?.id}`,
  };
  const alliance = {
    id: integer(body.source_alliance?.id, null),
    name: clean(body.source_alliance?.name) || null,
  };
  const allianceKey = canonicalAllianceKey(alliance, sourcePlayer.id);
  if (!Array.isArray(body.events) || body.events.length > MAX_EVENTS) {
    throw new Error("events doit être une liste de 0 à 500 éléments");
  }
  return { sourcePlayer, alliance, allianceKey, events: body.events };
}
function normalizedEvent(event: any, sourcePlayerId: number) {
  if (!event || typeof event !== "object") throw new Error("chaque événement doit être un objet");
  const kind = clean(event.kind, 32);
  if (!["combat", "spy", "army", "mine"].includes(kind)) throw new Error(`type inconnu: ${kind}`);
  const clientEventId = clean(event.event_id, 180);
  if (!clientEventId) throw new Error("event_id manquant");
  if (!event.data || typeof event.data !== "object" || Array.isArray(event.data)) throw new Error("data doit être un objet");
  const date = new Date(event.observed_at || Date.now());
  if (Number.isNaN(date.getTime())) throw new Error("observed_at invalide");
  return {
    clientEventId,
    eventId: `${sourcePlayerId}:${clientEventId.replace(new RegExp(`^${sourcePlayerId}:`), "")}`,
    kind,
    observedAt: date.toISOString(),
    data: event.data,
  };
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

    const envelope = validateEnvelope(await req.json());
    const events = envelope.events.map((event: unknown) => normalizedEvent(event, envelope.sourcePlayer.id));
    if (!events.length) return json({ ok: true, accepted: 0, duplicates: 0, conflicts: 0, results: [] });

    const ids = events.map(({ eventId }) => eventId);
    const { data: existing, error: existingError } = await supabase.from("raw_events_v2")
      .select("event_id,payload,alliance_key").in("event_id", ids);
    if (existingError) throw existingError;
    const existingById = new Map((existing ?? []).map((row) => [row.event_id, row]));
    const accepted = [];
    const conflicts = [];
    const statuses = new Map<string, "ingested" | "already_known" | "conflict">();
    let duplicates = 0;
    for (const event of events) {
      const prior = existingById.get(event.eventId);
      const samePayload = prior && canonicalPayload(prior.payload) === canonicalPayload(event.data);
      const legacyNameKey = envelope.alliance.name
        ? `name:${envelope.alliance.name.toLocaleLowerCase("fr-FR")}`
        : null;
      if (!prior || prior.alliance_key === null || (samePayload && prior.alliance_key === legacyNameKey)) {
        accepted.push(event);
        statuses.set(event.clientEventId, "ingested");
      } else if (samePayload) {
        duplicates += 1;
        statuses.set(event.clientEventId, "already_known");
      } else {
        statuses.set(event.clientEventId, "conflict");
        conflicts.push({
          event_id: event.eventId,
          source_player_id: envelope.sourcePlayer.id,
          alliance_key: envelope.allianceKey,
          existing_payload: prior.payload,
          received_payload: event.data,
        });
      }
    }
    if (conflicts.length) {
      const { error } = await supabase.from("observation_conflicts_v2").insert(conflicts);
      if (error) throw error;
    }
    if (!accepted.length) {
      return json({
        ok: true,
        accepted: 0,
        duplicates,
        conflicts: conflicts.length,
        results: events.map(({ clientEventId }) => ({ event_id: clientEventId, status: statuses.get(clientEventId) })),
      });
    }

    const provenance = {
      source_player_id: envelope.sourcePlayer.id,
      alliance_key: envelope.allianceKey,
    };
    const rawRows = accepted.map(({ eventId, kind, observedAt, data }) => ({
      event_id: eventId,
      kind,
      report_id: ["combat", "spy"].includes(kind) ? integer(data.report_id, null) : null,
      source_player_id: envelope.sourcePlayer.id,
      source_player_name: envelope.sourcePlayer.name,
      source_alliance_id: envelope.alliance.id,
      source_alliance_name: envelope.alliance.name,
      alliance_key: envelope.allianceKey,
      occurred_at: clean(data.timestamp, 80) || null,
      observed_at: observedAt,
      payload: data,
    }));
    const { error: rawError } = await supabase.from("raw_events_v2").upsert(rawRows, { onConflict: "event_id" });
    if (rawError) throw rawError;

    const combats = accepted.filter(({ kind }) => kind === "combat").map(({ eventId, observedAt, data }) => ({
      ...provenance, report_id: integer(data.report_id, null), event_id: eventId,
      occurred_at: clean(data.timestamp, 80) || null, observed_at: observedAt,
      direction: clean(data.direction, 20), attaquant: clean(data.attaquant),
      attaquant_id: integer(data.attaquant_id, null), defenseur: clean(data.defenseur),
      defenseur_id: integer(data.defenseur_id, null), resultat_source: clean(data.resultat_source, 30),
      vainqueur: clean(data.vainqueur) || null, perdant: clean(data.perdant) || null,
      butin_or: nonNegative(data.butin_or), glwaare: integer(data.glwaare, 0), cranes_affiches: nonNegative(data.cranes_affiches),
      pertes_attaquant_soldats: nonNegative(data.pertes_attaquant?.soldats),
      pertes_attaquant_lanciers: nonNegative(data.pertes_attaquant?.lanciers),
      pertes_attaquant_archers: nonNegative(data.pertes_attaquant?.archers),
      pertes_attaquant_chevaliers: nonNegative(data.pertes_attaquant?.chevaliers),
      pertes_defenseur_soldats: nonNegative(data.pertes_defenseur?.soldats),
      pertes_defenseur_lanciers: nonNegative(data.pertes_defenseur?.lanciers),
      pertes_defenseur_archers: nonNegative(data.pertes_defenseur?.archers),
      pertes_defenseur_chevaliers: nonNegative(data.pertes_defenseur?.chevaliers),
    }));
    const spies = accepted.filter(({ kind }) => kind === "spy").map(({ eventId, observedAt, data }) => ({
      ...provenance, report_id: integer(data.report_id, null), event_id: eventId,
      occurred_at: clean(data.timestamp, 80) || null, observed_at: observedAt,
      cible: clean(data.cible), cible_id: integer(data.cible_id, null), or_cible: nonNegative(data.or),
      population: nonNegative(data.population), glwaare: integer(data.glwaare, 0), moral: clean(data.moral, 30) || null,
    }));
    const armies = accepted.filter(({ kind }) => kind === "army").map(({ eventId, observedAt, data }) => ({
      ...provenance, event_id: eventId, observed_at: observedAt,
      or_disponible: integer(data.or_disponible, null), glwaare: integer(data.glwaare, null),
      soldats: nonNegative(data.soldats), lanciers: nonNegative(data.lanciers), archers: nonNegative(data.archers),
      chevaliers: nonNegative(data.chevaliers), attaque: integer(data.attaque, null),
      defense: integer(data.defense, null), moral: integer(data.moral, null),
    }));
    const mines = accepted.filter(({ kind }) => kind === "mine").map(({ eventId, observedAt, data }) => ({
      ...provenance, event_id: eventId, observed_at: observedAt,
      or_disponible: integer(data.or_disponible, null), glwaare: integer(data.glwaare, null), niveau: nonNegative(data.niveau),
      production_h: integer(data.production_h, null), taxes: integer(data.taxes, null),
      niveau_suivant: integer(data.niveau_suivant, null), cout_suivant: integer(data.cout_suivant, null),
      glwaare_requise: integer(data.glwaare_requise, null), production_suivante_h: integer(data.production_suivante_h, null),
      prisonniers: integer(data.prisonniers, null), production_prisonniers_h: integer(data.production_prisonniers_h, null),
      pertes_prisonniers_h: integer(data.pertes_prisonniers_h, null), coffre_contenu: integer(data.coffre_contenu, null),
      coffre_protection_niveau: integer(data.coffre_protection_niveau, null), coffre_or_protege: integer(data.coffre_or_protege, null),
    }));
    for (const [table, rows, conflict] of [
      ["combat_reports_v2", combats, "source_player_id,report_id"],
      ["spy_reports_v2", spies, "source_player_id,report_id"],
      ["army_snapshots_v2", armies, "event_id"],
      ["mine_snapshots_v2", mines, "event_id"],
    ] as const) {
      if (!rows.length) continue;
      const { error } = await supabase.from(table).upsert(rows, { onConflict: conflict });
      if (error) throw error;
    }
    await supabase.from("ingestion_credentials").update({ last_used_at: new Date().toISOString() })
      .eq("token_hash", await sha256(token));
    return json({
      ok: true,
      accepted: accepted.length,
      duplicates,
      conflicts: conflicts.length,
      results: events.map(({ clientEventId }) => ({ event_id: clientEventId, status: statuses.get(clientEventId) })),
    });
  } catch (error) {
    console.error(error);
    return json({ ok: false, error: error instanceof Error ? error.message : "erreur interne" }, 400);
  }
});
