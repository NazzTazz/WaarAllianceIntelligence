// Canonical base unit characteristics shared by WAI simulation and ingestion.
// @ts-expect-error The executable canonical engine intentionally has no TypeScript declaration.
import { UNIT_STATS } from "../../shared/simulation.js";

export const MAX_EVENTS = 500;

type JsonObject = Record<string, unknown>;

const ARMY_UNIT_KEYS = ["soldats", "lanciers", "archers", "chevaliers"] as const;

type ArmyUnit = typeof ARMY_UNIT_KEYS[number];

interface UnitPower {
  readonly attack: number;
  readonly defense: number;
}

const CANONICAL_UNIT_STATS = UNIT_STATS as Readonly<Record<ArmyUnit, UnitPower>>;

export interface IngestEnvelope {
  readonly sourcePlayer: { readonly id: number; readonly name: string | null };
  readonly alliance: { readonly id: number | null; readonly name: string | null };
  readonly allianceKey: string;
  readonly events: readonly unknown[];
  readonly collectionContext: { readonly playerId: number; readonly allianceKey: string; readonly revision: string } | null;
}

export interface NormalizedEvent {
  readonly clientEventId: string;
  readonly eventId: string;
  readonly kind: "combat" | "spy" | "army" | "mine";
  readonly observedAt: string;
  readonly data: JsonObject;
}

export interface IngestBatch {
  readonly scope: { readonly source_player_id: number; readonly alliance_key: string };
  readonly raw: readonly JsonObject[];
  readonly combats: readonly JsonObject[];
  readonly spies: readonly JsonObject[];
  readonly armies: readonly JsonObject[];
  readonly mines: readonly JsonObject[];
}

function record(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

export function clean(value: unknown, max = 200): string {
  return String(value ?? "").trim().slice(0, max);
}

export function observedPlayerName(value: unknown): string | null {
  const name = clean(value);
  return name && !/^Joueur[\s\u00a0\u202f]+\d+$/i.test(name) ? name : null;
}

export function integer(value: unknown, fallback: number | null = 0): number | null {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "boolean") throw new Error("booléen reçu à la place d'un entier");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`entier invalide: ${String(value).slice(0, 40)}`);
  return parsed;
}

function positiveId(value: unknown, label: string): number {
  const id = integer(value, null);
  if (id === null || id <= 0) throw new Error(`${label} invalide`);
  return id;
}

function nonNegative(value: unknown): number {
  return Math.max(0, integer(value, 0) ?? 0);
}

export function rawArmyPower(data: JsonObject): { readonly attaque: number; readonly defense: number } {
  let attaque = 0;
  let defense = 0;
  for (const unit of ARMY_UNIT_KEYS) {
    const count = nonNegative(data[unit]);
    attaque += count * CANONICAL_UNIT_STATS[unit].attack;
    defense += count * CANONICAL_UNIT_STATS[unit].defense;
  }
  return { attaque, defense };
}

function canonicalAllianceKey(alliance: JsonObject | null, playerId: number): string {
  const id = integer(alliance?.id, null);
  const name = clean(alliance?.name);
  if (id !== null) {
    if (id <= 0) throw new Error("source_alliance.id invalide");
    return `id:${id}`;
  }
  if (name) throw new Error("source_alliance.id requis pour un joueur membre d'une alliance");
  return `solo:${playerId}`;
}

export function validateIngestEnvelope(value: unknown): IngestEnvelope {
  const body = record(value);
  if (!body || Number(body.schema_version) !== 2) throw new Error("schema_version 2 requis");
  const source = record(body.source_player);
  const allianceSource = record(body.source_alliance);
  const sourcePlayer = {
    id: positiveId(source?.id, "source_player.id"),
    name: observedPlayerName(source?.name)
  };
  const alliance = {
    id: integer(allianceSource?.id, null),
    name: clean(allianceSource?.name) || null
  };
  const allianceKey = canonicalAllianceKey(allianceSource, sourcePlayer.id);
  if (!Array.isArray(body.events) || body.events.length > MAX_EVENTS) {
    throw new Error("events doit être une liste de 0 à 500 éléments");
  }
  const context = record(body.collection_context);
  let collectionContext: IngestEnvelope["collectionContext"] = null;
  if (body.collection_context !== undefined) {
    if (!context || typeof context.membership_revision !== "string"
      || !/^[1-9][0-9]{0,18}$/.test(context.membership_revision)
      || typeof context.alliance_key !== "string") throw new Error("collection_context invalide");
    collectionContext = {
      playerId: positiveId(context.source_player_id, "collection_context.source_player_id"),
      allianceKey: context.alliance_key, revision: context.membership_revision
    };
    if (collectionContext.playerId !== sourcePlayer.id || collectionContext.allianceKey !== allianceKey) {
      throw new Error("collection_context incohérent");
    }
  }
  return { sourcePlayer, alliance, allianceKey, events: body.events, collectionContext };
}

export function normalizeEvent(value: unknown, sourcePlayerId: number, now = Date.now()): NormalizedEvent {
  const event = record(value);
  if (!event) throw new Error("chaque événement doit être un objet");
  const kind = clean(event.kind, 32);
  if (kind !== "combat" && kind !== "spy" && kind !== "army" && kind !== "mine") {
    throw new Error(`type inconnu: ${kind}`);
  }
  const clientEventId = clean(event.event_id, 180);
  if (!clientEventId) throw new Error("event_id manquant");
  const data = record(event.data);
  if (!data) throw new Error("data doit être un objet");
  const date = new Date((event.observed_at as string | number | undefined) ?? now);
  if (Number.isNaN(date.getTime())) throw new Error("observed_at invalide");
  if (date.getTime() > now + 5 * 60 * 1000) {
    throw new Error("date d'observation située dans le futur");
  }
  return {
    clientEventId,
    eventId: `${sourcePlayerId}:${clientEventId.replace(new RegExp(`^${sourcePlayerId}:`), "")}`,
    kind,
    observedAt: date.toISOString(),
    data
  };
}

function projectionBase(event: NormalizedEvent, envelope: IngestEnvelope): JsonObject {
  return {
    source_player_id: envelope.sourcePlayer.id,
    alliance_key: envelope.allianceKey,
    event_id: event.eventId,
    observed_at: event.observedAt
  };
}

export function createIngestBatch(envelope: IngestEnvelope, playerName: string | null): IngestBatch {
  const events = envelope.events.map((event) => normalizeEvent(event, envelope.sourcePlayer.id));
  const raw = events.map((event) => ({
    event_id: event.eventId,
    kind: event.kind,
    report_id: event.kind === "combat" || event.kind === "spy" ? integer(event.data.report_id, null) : null,
    source_player_id: envelope.sourcePlayer.id,
    source_player_name: playerName,
    source_alliance_id: envelope.alliance.id,
    source_alliance_name: envelope.alliance.name,
    alliance_key: envelope.allianceKey,
    occurred_at: clean(event.data.timestamp, 80) || null,
    observed_at: event.observedAt,
    payload: event.data
  }));
  const combats = events.filter((event) => event.kind === "combat").map((event) => ({
    ...projectionBase(event, envelope),
    report_id: integer(event.data.report_id, null),
    occurred_at: clean(event.data.timestamp, 80) || null,
    direction: clean(event.data.direction, 20),
    attaquant: clean(event.data.attaquant),
    attaquant_id: integer(event.data.attaquant_id, null),
    defenseur: clean(event.data.defenseur),
    defenseur_id: integer(event.data.defenseur_id, null),
    resultat_source: clean(event.data.resultat_source, 30),
    vainqueur: clean(event.data.vainqueur) || null,
    perdant: clean(event.data.perdant) || null,
    butin_or: nonNegative(event.data.butin_or),
    glwaare: integer(event.data.glwaare, 0),
    cranes_affiches: nonNegative(event.data.cranes_affiches),
    pertes_attaquant_soldats: nonNegative(record(event.data.pertes_attaquant)?.soldats),
    pertes_attaquant_lanciers: nonNegative(record(event.data.pertes_attaquant)?.lanciers),
    pertes_attaquant_archers: nonNegative(record(event.data.pertes_attaquant)?.archers),
    pertes_attaquant_chevaliers: nonNegative(record(event.data.pertes_attaquant)?.chevaliers),
    pertes_defenseur_soldats: nonNegative(record(event.data.pertes_defenseur)?.soldats),
    pertes_defenseur_lanciers: nonNegative(record(event.data.pertes_defenseur)?.lanciers),
    pertes_defenseur_archers: nonNegative(record(event.data.pertes_defenseur)?.archers),
    pertes_defenseur_chevaliers: nonNegative(record(event.data.pertes_defenseur)?.chevaliers)
  }));
  const spies = events.filter((event) => event.kind === "spy").map((event) => ({
    ...projectionBase(event, envelope),
    report_id: integer(event.data.report_id, null),
    occurred_at: clean(event.data.timestamp, 80) || null,
    cible: clean(event.data.cible),
    cible_id: integer(event.data.cible_id, null),
    or_cible: nonNegative(event.data.or),
    population: nonNegative(event.data.population),
    glwaare: integer(event.data.glwaare, 0),
    moral: clean(event.data.moral, 30) || null
  }));
  const armies = events.filter((event) => event.kind === "army").map((event) => {
    const barracksMultiplier = Number(event.data.barracks_multiplier);
    const power = rawArmyPower(event.data);
    return {
      ...projectionBase(event, envelope),
      or_disponible: integer(event.data.or_disponible, null),
      glwaare: integer(event.data.glwaare, null),
      soldats: nonNegative(event.data.soldats),
      lanciers: nonNegative(event.data.lanciers),
      archers: nonNegative(event.data.archers),
      chevaliers: nonNegative(event.data.chevaliers),
      attaque: power.attaque,
      defense: power.defense,
      moral: event.data.moral == null ? null : integer(Math.round(Number(event.data.moral)), null),
      boosted: event.data.boosted === true,
      barracks_level: integer(event.data.barracks_level, null),
      barracks_multiplier: Number.isFinite(barracksMultiplier) && barracksMultiplier >= 1 ? barracksMultiplier : 1
    };
  });
  const mines = events.filter((event) => event.kind === "mine").map((event) => ({
    ...projectionBase(event, envelope),
    or_disponible: integer(event.data.or_disponible, null),
    glwaare: integer(event.data.glwaare, null),
    niveau: nonNegative(event.data.niveau),
    production_h: integer(event.data.production_h, null),
    taxes: integer(event.data.taxes, null),
    niveau_suivant: integer(event.data.niveau_suivant, null),
    cout_suivant: integer(event.data.cout_suivant, null),
    glwaare_requise: integer(event.data.glwaare_requise, null),
    production_suivante_h: integer(event.data.production_suivante_h, null),
    prisonniers: integer(event.data.prisonniers, null),
    production_prisonniers_h: integer(event.data.production_prisonniers_h, null),
    pertes_prisonniers_h: integer(event.data.pertes_prisonniers_h, null),
    coffre_contenu: integer(event.data.coffre_contenu, null),
    coffre_protection_niveau: integer(event.data.coffre_protection_niveau, null),
    coffre_or_protege: integer(event.data.coffre_or_protege, null)
  }));
  return {
    scope: { source_player_id: envelope.sourcePlayer.id, alliance_key: envelope.allianceKey },
    raw,
    combats,
    spies,
    armies,
    mines
  };
}
