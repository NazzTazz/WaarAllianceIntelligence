import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import {
  bearer, clean, integer, nonNegative, normalizeEvent, requireCredentialScope, validateIngestEnvelope,
} from "../_shared/contracts.js";
import { resolvePlayerName } from "../_shared/player-identity.js";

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

    const envelope = validateIngestEnvelope(await req.json());
    const { data: scopes, error: scopeError } = await supabase.from("ingestion_credential_scopes")
      .select("source_player_id,alliance_key,active").eq("token_hash", tokenHash).eq("active", true);
    if (scopeError) throw scopeError;
    try {
      requireCredentialScope(scopes, envelope.sourcePlayer.id, envelope.allianceKey);
    } catch {
      return json({ ok: false, error: "identité hors périmètre" }, 403);
    }
    const events = envelope.events.map((event: unknown) => normalizeEvent(event, envelope.sourcePlayer.id));
    if (!events.length) return json({ ok: true, accepted: 0, duplicates: 0, conflicts: 0, results: [] });
    const playerName = await resolvePlayerName(supabase, envelope.sourcePlayer.id, envelope.sourcePlayer.name);

    const provenance = {
      source_player_id: envelope.sourcePlayer.id,
      alliance_key: envelope.allianceKey,
    };
    const rawRows = events.map(({ eventId, kind, observedAt, data }) => ({
      event_id: eventId,
      kind,
      report_id: ["combat", "spy"].includes(kind) ? integer(data.report_id, null) : null,
      source_player_id: envelope.sourcePlayer.id,
      source_player_name: playerName,
      source_alliance_id: envelope.alliance.id,
      source_alliance_name: envelope.alliance.name,
      alliance_key: envelope.allianceKey,
      occurred_at: clean(data.timestamp, 80) || null,
      observed_at: observedAt,
      payload: data,
    }));
    const combats = events.filter(({ kind }) => kind === "combat").map(({ eventId, observedAt, data }) => ({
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
    const spies = events.filter(({ kind }) => kind === "spy").map(({ eventId, observedAt, data }) => ({
      ...provenance, report_id: integer(data.report_id, null), event_id: eventId,
      occurred_at: clean(data.timestamp, 80) || null, observed_at: observedAt,
      cible: clean(data.cible), cible_id: integer(data.cible_id, null), or_cible: nonNegative(data.or),
      population: nonNegative(data.population), glwaare: integer(data.glwaare, 0), moral: clean(data.moral, 30) || null,
    }));
    const armies = events.filter(({ kind }) => kind === "army").map(({ eventId, observedAt, data }) => {
      const barracksMultiplier = Number(data.barracks_multiplier);
      return {
        ...provenance, event_id: eventId, observed_at: observedAt,
        or_disponible: integer(data.or_disponible, null), glwaare: integer(data.glwaare, null),
        soldats: nonNegative(data.soldats), lanciers: nonNegative(data.lanciers), archers: nonNegative(data.archers),
        chevaliers: nonNegative(data.chevaliers), attaque: integer(data.attaque, null),
        defense: integer(data.defense, null),
        moral: data.moral == null ? null : integer(Math.round(Number(data.moral)), null),
        boosted: data.boosted === true,
        barracks_level: integer(data.barracks_level, null),
        barracks_multiplier: Number.isFinite(barracksMultiplier) && barracksMultiplier >= 1
          ? barracksMultiplier
          : 1,
      };
    });
    const mines = events.filter(({ kind }) => kind === "mine").map(({ eventId, observedAt, data }) => ({
      ...provenance, event_id: eventId, observed_at: observedAt,
      or_disponible: integer(data.or_disponible, null), glwaare: integer(data.glwaare, null), niveau: nonNegative(data.niveau),
      production_h: integer(data.production_h, null), taxes: integer(data.taxes, null),
      niveau_suivant: integer(data.niveau_suivant, null), cout_suivant: integer(data.cout_suivant, null),
      glwaare_requise: integer(data.glwaare_requise, null), production_suivante_h: integer(data.production_suivante_h, null),
      prisonniers: integer(data.prisonniers, null), production_prisonniers_h: integer(data.production_prisonniers_h, null),
      pertes_prisonniers_h: integer(data.pertes_prisonniers_h, null), coffre_contenu: integer(data.coffre_contenu, null),
      coffre_protection_niveau: integer(data.coffre_protection_niveau, null), coffre_or_protege: integer(data.coffre_or_protege, null),
    }));
    const { data: result, error: ingestError } = await supabase.rpc("wai_ingest_v2", {
      p_token_hash: tokenHash,
      p_batch: {
        scope: { source_player_id: envelope.sourcePlayer.id, alliance_key: envelope.allianceKey },
        raw: rawRows,
        combats,
        spies,
        armies,
        mines,
      },
    });
    if (ingestError) throw ingestError;
    if (!result?.ok && result?.error === "unauthorized_scope") return json({ ok: false, error: "identité hors périmètre" }, 403);
    return json(result);
  } catch (error) {
    console.error(error);
    return json({ ok: false, error: error instanceof Error ? error.message : "erreur interne" }, 400);
  }
});
