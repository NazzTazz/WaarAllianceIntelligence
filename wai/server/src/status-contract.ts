import { clean, integer, observedPlayerName } from "./ingest-contract.ts";

type JsonObject = Record<string, unknown>;

export const SERVER_VERSION = "5";
export const MINIMUM_CLIENT_VERSION = "3.0.0-rc.10";

export interface StatusRequest {
  readonly playerId: number;
  readonly playerName: string | null;
  readonly allianceId: number | null;
  readonly allianceName: string | null;
  readonly allianceKey: string;
  readonly clientVersion: string;
  readonly action: "status" | "evolution_detail";
  readonly identityObservedAt: string | null;
  readonly allianceObservedAt: string | null;
  readonly armyObservedAt: string | null;
  readonly armyFingerprint: string | null;
  readonly period: DetailPeriod;
  readonly timeZone: string;
}

export interface DetailPeriod {
  readonly key: "24h" | "48h" | "7d" | "14d" | "28d" | "56d";
  readonly label: string;
  readonly rangeHours: number;
  readonly bucketCount: number;
  readonly granularity: "hour" | "day";
}

export interface KnowledgeState {
  status: "fresh" | "aging" | "stale" | "unknown";
  detail: string;
  updatedAt?: string;
  reason?: string;
  reasonLabel?: string;
  action?: { type: "visit_page"; path: string; label: string; icon: string };
}

export interface CombatHistoryRow extends JsonObject {
  occurred_at: string | null;
  observed_at: string;
  resultat_source: string;
}

const DETAIL_PERIODS: Record<DetailPeriod["key"], DetailPeriod> = {
  "24h": { key: "24h", label: "24 h", rangeHours: 24, bucketCount: 24, granularity: "hour" },
  "48h": { key: "48h", label: "48 h", rangeHours: 48, bucketCount: 48, granularity: "hour" },
  "7d": { key: "7d", label: "7 jours", rangeHours: 7 * 24, bucketCount: 7 * 24, granularity: "hour" },
  "14d": { key: "14d", label: "14 jours", rangeHours: 14 * 24, bucketCount: 14, granularity: "day" },
  "28d": { key: "28d", label: "28 jours", rangeHours: 28 * 24, bucketCount: 28, granularity: "day" },
  "56d": { key: "56d", label: "56 jours", rangeHours: 56 * 24, bucketCount: 56, granularity: "day" }
};

function record(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function positiveId(value: unknown, label: string): number {
  const id = integer(value, null);
  if (id === null || id <= 0) throw new Error(`${label} invalide`);
  return id;
}

function optionalId(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  return positiveId(value, "identifiant");
}

function allianceKey(alliance: JsonObject | null, playerId: number): string {
  const id = optionalId(alliance?.id);
  const name = clean(alliance?.name);
  if (id !== null) return `id:${id}`;
  if (name) throw new Error("source_alliance.id requis pour un joueur membre d'une alliance");
  return `solo:${playerId}`;
}

export function observedAt(value: unknown, now = Date.now()): string | null {
  if (!value) return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error("date d'observation invalide");
  if (date.getTime() > now + 5 * 60 * 1000) throw new Error("date d'observation située dans le futur");
  return date.toISOString();
}

export function detailPeriod(value: unknown): DetailPeriod {
  const key = clean(value, 8) as DetailPeriod["key"];
  return DETAIL_PERIODS[key] ?? DETAIL_PERIODS["7d"];
}

export function safeTimeZone(value: unknown): string {
  const timeZone = clean(value, 80) || "UTC";
  try {
    new Intl.DateTimeFormat("fr-FR", { timeZone }).format(new Date());
    return timeZone;
  } catch {
    return "UTC";
  }
}

export function validateStatusRequest(value: unknown, now = Date.now()): StatusRequest {
  const body = record(value);
  if (!body || Number(body.schema_version) !== 1) throw new Error("schema_version 1 requis");
  const player = record(body.source_player);
  const alliance = record(body.source_alliance);
  const playerId = positiveId(player?.id, "source_player.id");
  const rawAction = clean(body.action, 40) || "status";
  if (rawAction !== "status" && rawAction !== "evolution_detail") throw new Error("action de statut invalide");
  const observations = record(body.observations);
  const armyObservation = record(observations?.army);
  const armyObservedAt = observedAt(armyObservation?.observed_at, now);
  return {
    playerId,
    playerName: observedPlayerName(player?.name),
    allianceId: optionalId(alliance?.id),
    allianceName: clean(alliance?.name) || null,
    allianceKey: allianceKey(alliance, playerId),
    clientVersion: clean(record(body.client)?.version, 40) || "inconnue",
    action: rawAction,
    identityObservedAt: observedAt(record(observations?.identity)?.observed_at, now),
    allianceObservedAt: observedAt(record(observations?.alliance)?.observed_at, now),
    armyObservedAt,
    armyFingerprint: armyObservedAt ? clean(armyObservation?.fingerprint, 80) || null : null,
    period: detailPeriod(body.period),
    timeZone: safeTimeZone(body.time_zone)
  };
}

function ageLabel(value: string | null, now: number): string {
  if (!value) return "Jamais confirmée";
  const minutes = Math.max(0, Math.floor((now - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "À l'instant";
  if (minutes < 60) return `Il y a ${minutes} min`;
  if (minutes < 1_440) return `Il y a ${Math.floor(minutes / 60)} h`;
  return `Il y a ${Math.floor(minutes / 1_440)} j`;
}

export function knowledgeState(
  value: string | null,
  freshHours: number,
  agingHours: number,
  labels: { readonly unknown: string; readonly stale: string },
  now = Date.now()
): KnowledgeState {
  if (!value) {
    return {
      status: "unknown",
      detail: labels.unknown,
      reason: "never_confirmed",
      reasonLabel: "WAI n'a encore reçu aucune confirmation."
    };
  }
  const ageHours = Math.max(0, (now - new Date(value).getTime()) / 3_600_000);
  if (ageHours <= freshHours) return { status: "fresh", detail: ageLabel(value, now), updatedAt: value };
  if (ageHours <= agingHours) {
    return {
      status: "aging",
      detail: ageLabel(value, now),
      updatedAt: value,
      reason: "age_threshold",
      reasonLabel: "Cette donnée approche de son seuil de fraîcheur."
    };
  }
  return {
    status: "stale",
    detail: labels.stale,
    updatedAt: value,
    reason: "age_threshold",
    reasonLabel: `Dernière confirmation ${ageLabel(value, now).toLocaleLowerCase("fr-FR")}.`
  };
}

export function changedPoints<T extends Record<string, unknown>>(
  rows: readonly T[],
  keys: readonly (keyof T)[],
  maxPoints = 80
): T[] {
  const changed = rows.filter((row, index) => index === 0 || keys.some((key) => row[key] !== rows[index - 1]?.[key]));
  if (changed.length <= maxPoints) return [...changed];
  const selected = new Set([0, changed.length - 1]);
  for (let index = 1; index < maxPoints - 1; index += 1) {
    selected.add(Math.round(index * (changed.length - 1) / (maxPoints - 1)));
  }
  return [...selected].sort((left, right) => left - right).flatMap((index) => {
    const row = changed[index];
    return row ? [row] : [];
  });
}

export function zonedWallTimeToDate(value: string, timeZone = "Europe/Paris"): Date | null {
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
      hourCycle: "h23"
    }).formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second)) - instant;
  };
  let instant = wallClock - offsetAt(wallClock);
  instant = wallClock - offsetAt(instant);
  return new Date(instant);
}

function combatDate(value: unknown): Date | null {
  const raw = String(value ?? "").trim();
  const waarDate = zonedWallTimeToDate(raw);
  if (waarDate) return waarDate;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function bucketKey(value: unknown, granularity: DetailPeriod["granularity"], timeZone: string): string | null {
  const date = combatDate(value);
  if (!date) return null;
  const options: Intl.DateTimeFormatOptions = {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hourCycle: "h23"
  };
  if (granularity === "hour") options.hour = "2-digit";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", options).formatToParts(date).map((part) => [part.type, part.value])
  );
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  return granularity === "hour" ? `${day}T${parts.hour}:00` : day;
}

/** Shortens the chart axis so that it never starts before the current era. */
export function eraPeriod(period: DetailPeriod, eraStart: number, timeZone: string, now = Date.now()): DetailPeriod {
  if (!Number.isFinite(eraStart)) return period;
  const dayIndex = (instant: number) =>
    Date.parse(bucketKey(new Date(instant).toISOString(), "day", timeZone) ?? "") / 86_400_000;
  const hourIndex = (instant: number) => Math.floor(instant / 3_600_000);
  const index = period.granularity === "hour" ? hourIndex : dayIndex;
  const elapsed = index(now) - index(eraStart) + 1;
  return { ...period, bucketCount: Math.max(1, Math.min(period.bucketCount, elapsed)) };
}

export function bucketSnapshots(
  rows: readonly JsonObject[],
  keys: readonly string[],
  period: DetailPeriod,
  timeZone: string
): JsonObject[] {
  const buckets = new Map<string, JsonObject>();
  for (const row of rows) {
    const bucket = bucketKey(row.at, period.granularity, timeZone);
    if (bucket) buckets.set(bucket, { bucket, ...row });
  }
  return [...buckets.values()].sort((left, right) => String(left.bucket).localeCompare(String(right.bucket)))
    .slice(-period.bucketCount)
    .map((row) => Object.fromEntries(["bucket", "at", ...keys].map((key) => [key, row[key]])));
}

export function bucketCombats(
  rows: readonly CombatHistoryRow[],
  period: DetailPeriod,
  timeZone: string
): { bucket: string; wins: number; losses: number }[] {
  const buckets = new Map<string, { bucket: string; wins: number; losses: number }>();
  for (const row of rows) {
    const bucket = bucketKey(row.occurred_at || row.observed_at, period.granularity, timeZone);
    if (!bucket) continue;
    const point = buckets.get(bucket) ?? { bucket, wins: 0, losses: 0 };
    if (row.resultat_source === "victoire") point.wins += 1;
    if (row.resultat_source === "défaite") point.losses += 1;
    buckets.set(bucket, point);
  }
  return [...buckets.values()].sort((left, right) => left.bucket.localeCompare(right.bucket)).slice(-period.bucketCount);
}

export function dailyCombats(rows: readonly CombatHistoryRow[]): { day: string; wins: number; losses: number }[] {
  const period = DETAIL_PERIODS["28d"];
  return bucketCombats(rows, { ...period, bucketCount: 30, granularity: "day" }, "Europe/Paris")
    .map(({ bucket, wins, losses }) => ({ day: bucket, wins, losses }));
}
