export const MAX_EVENTS = 500;
export const MAX_REQUESTS = 100;

export const clean = (value, max = 200) => String(value ?? "").trim().slice(0, max);

export const observedPlayerName = (value) => {
  const name = clean(value);
  return name && !/^Joueur[\s\u00a0\u202f]+\d+$/i.test(name) ? name : null;
};

export const integer = (value, fallback = 0) => {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "boolean") throw new Error("booléen reçu à la place d'un entier");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`entier invalide: ${String(value).slice(0, 40)}`);
  return parsed;
};

export const positiveId = (value, label) => {
  const id = integer(value, null);
  if (id === null || id <= 0) throw new Error(`${label} invalide`);
  return id;
};

export const optionalId = (value) => {
  if (value === null || value === undefined || value === "") return null;
  return positiveId(value, "identifiant");
};

export const nonNegative = (value) => Math.max(0, integer(value, 0) ?? 0);

export const bearer = (request) => request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";

export const validBearer = (request) => {
  const token = bearer(request);
  return token && token.length <= 256 ? token : null;
};

export const credentialScope = (scopes, playerId, allianceKey) => (scopes ?? []).find((scope) =>
  Number(scope.source_player_id) === Number(playerId) && scope.alliance_key === allianceKey && scope.active !== false
) ?? null;

export const requireCredentialScope = (scopes, playerId, allianceKey) => {
  const scope = credentialScope(scopes, playerId, allianceKey);
  if (!scope) throw new Error("identité hors du périmètre autorisé par ce credential");
  return scope;
};

export const canonicalAllianceKey = (alliance, playerId) => {
  const id = integer(alliance?.id, null);
  const name = clean(alliance?.name);
  if (id !== null) {
    if (id <= 0) throw new Error("source_alliance.id invalide");
    return `id:${id}`;
  }
  if (name) throw new Error("source_alliance.id requis pour un joueur membre d'une alliance");
  return `solo:${playerId}`;
};

const stableValue = (value) => Array.isArray(value)
  ? value.map(stableValue)
  : value && typeof value === "object"
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]))
    : value;

export const canonicalPayload = (value) => JSON.stringify(stableValue(value));

export function validateIngestEnvelope(body) {
  if (!body || typeof body !== "object" || Number(body.schema_version) !== 2) throw new Error("schema_version 2 requis");
  const sourcePlayer = {
    id: positiveId(body.source_player?.id, "source_player.id"),
    name: observedPlayerName(body.source_player?.name),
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

export function normalizeEvent(event, sourcePlayerId, now = Date.now()) {
  if (!event || typeof event !== "object") throw new Error("chaque événement doit être un objet");
  const kind = clean(event.kind, 32);
  if (!["combat", "spy", "army", "mine"].includes(kind)) throw new Error(`type inconnu: ${kind}`);
  const clientEventId = clean(event.event_id, 180);
  if (!clientEventId) throw new Error("event_id manquant");
  if (!event.data || typeof event.data !== "object" || Array.isArray(event.data)) throw new Error("data doit être un objet");
  const date = new Date(event.observed_at || now);
  if (Number.isNaN(date.getTime())) throw new Error("observed_at invalide");
  return {
    clientEventId,
    eventId: `${sourcePlayerId}:${clientEventId.replace(new RegExp(`^${sourcePlayerId}:`), "")}`,
    kind,
    observedAt: date.toISOString(),
    data: event.data,
  };
}

export function classifyEvents(events, existingRows, envelope) {
  const existingById = new Map((existingRows ?? []).map((row) => [row.event_id, row]));
  const accepted = [];
  const conflicts = [];
  const statuses = new Map();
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
  return { accepted, conflicts, statuses, duplicates };
}

export function validateStatusRequest(body) {
  if (!body || Number(body.schema_version) !== 1) throw new Error("schema_version 1 requis");
  const playerId = positiveId(body.source_player?.id, "source_player.id");
  const allianceId = optionalId(body.source_alliance?.id);
  const allianceName = clean(body.source_alliance?.name) || null;
  const action = clean(body.action, 40) || "status";
  if (!["status", "evolution_detail"].includes(action)) throw new Error("action de statut invalide");
  return {
    playerId,
    playerName: observedPlayerName(body.source_player?.name),
    allianceId,
    allianceName,
    allianceKey: canonicalAllianceKey(body.source_alliance, playerId),
    clientVersion: clean(body.client?.version, 40) || "inconnue",
    action,
  };
}

export function validateSimulationOptions(body) {
  const mode = clean(body?.mode, 16) || "summary";
  if (!["summary", "full"].includes(mode)) throw new Error("mode de simulation invalide");
  const weather = clean(body?.weather, 32) || "clear";
  return { mode, weather };
}

export function validateSimulationRequests(body) {
  const rawRequests = Array.isArray(body?.requests) ? body.requests : [];
  if (!rawRequests.length || rawRequests.length > MAX_REQUESTS) {
    throw new Error("requests doit contenir de 1 à 100 couples attaquant/cible");
  }
  const requests = [...new Map(rawRequests.map((item) => {
    const attackerId = Number(item?.attacker_id);
    const targetId = Number(item?.target_id);
    const rawViewedReportId = item?.viewed_report_id;
    const viewedReportId = rawViewedReportId === null || rawViewedReportId === undefined ? null : Number(rawViewedReportId);
    const rawDefenderMode = item?.defender_mode;
    const defenderMode = rawDefenderMode === null || rawDefenderMode === undefined || rawDefenderMode === ""
      ? "intelligence"
      : rawDefenderMode === "npc" || rawDefenderMode === "intelligence"
        ? rawDefenderMode
        : null;
    const rawDefenderPopulation = item?.defender_population;
    const defenderPopulation = rawDefenderPopulation === null || rawDefenderPopulation === undefined
      ? null
      : Number(rawDefenderPopulation);
    if (!Number.isSafeInteger(attackerId) || attackerId <= 0 || !Number.isSafeInteger(targetId) || targetId <= 0) return null;
    if (defenderMode === null) return null;
    if (viewedReportId !== null && (!Number.isSafeInteger(viewedReportId) || viewedReportId <= 0)) return null;
    if (defenderPopulation !== null && (!Number.isSafeInteger(defenderPopulation) || defenderPopulation < 0)) return null;
    const reportKey = viewedReportId === null ? "" : `:${viewedReportId}`;
    const defenderKey = defenderMode === "npc" ? `:npc:${defenderPopulation ?? "stored"}` : "";
    const requestKey = `${attackerId}:${targetId}${reportKey}${defenderKey}`;
    return [requestKey, { attackerId, targetId, viewedReportId, defenderMode, defenderPopulation, requestKey }];
  }).filter(Boolean)).values()];
  if (!requests.length) throw new Error("couple attaquant/cible invalide");
  return requests;
}
