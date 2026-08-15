import { clean } from "./ingest-contract.ts";

type JsonObject = Record<string, unknown>;

export interface SimulationRequest {
  readonly attackerId: number;
  readonly targetId: number;
  readonly viewedReportId: number | null;
  readonly defenderMode: "intelligence" | "npc";
  readonly defenderPopulation: number | null;
  readonly requestKey: string;
}

export interface SimulationEnvelope {
  readonly mode: "summary" | "full";
  readonly weather: string;
  readonly requests: readonly SimulationRequest[];
}

function record(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

export function validateSimulationEnvelope(value: unknown): SimulationEnvelope {
  const body = record(value);
  const mode = clean(body?.mode, 16) || "summary";
  if (mode !== "summary" && mode !== "full") throw new Error("mode de simulation invalide");
  const weather = clean(body?.weather, 32) || "clear";
  const rawRequests = Array.isArray(body?.requests) ? body.requests : [];
  if (rawRequests.length === 0 || rawRequests.length > 100) {
    throw new Error("requests doit contenir de 1 à 100 couples attaquant/cible");
  }
  const entries = rawRequests.flatMap((value): [string, SimulationRequest][] => {
    const item = record(value);
    const attackerId = Number(item?.attacker_id);
    const targetId = Number(item?.target_id);
    const rawViewedReportId = item?.viewed_report_id;
    const viewedReportId = rawViewedReportId === null || rawViewedReportId === undefined
      ? null
      : Number(rawViewedReportId);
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
    if (!Number.isSafeInteger(attackerId) || attackerId <= 0
      || !Number.isSafeInteger(targetId) || targetId <= 0
      || defenderMode === null
      || (viewedReportId !== null && (!Number.isSafeInteger(viewedReportId) || viewedReportId <= 0))
      || (defenderPopulation !== null && (!Number.isSafeInteger(defenderPopulation) || defenderPopulation < 0))) {
      return [];
    }
    const reportKey = viewedReportId === null ? "" : `:${viewedReportId}`;
    const defenderKey = defenderMode === "npc" ? `:npc:${defenderPopulation ?? "stored"}` : "";
    const requestKey = `${attackerId}:${targetId}${reportKey}${defenderKey}`;
    return [[requestKey, { attackerId, targetId, viewedReportId, defenderMode, defenderPopulation, requestKey }]];
  });
  const requests = [...new Map(entries).values()];
  if (requests.length === 0) throw new Error("couple attaquant/cible invalide");
  return { mode, weather, requests };
}
