import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalAllianceKey,
  classifyEvents,
  credentialScope,
  normalizeEvent,
  observedPlayerName,
  validBearer,
  validateIngestEnvelope,
  validateSimulationRequests,
  validateStatusRequest,
} from "../functions/_shared/contracts.js";
import { inferComposition, simulateSpy } from "../../shared/simulation.js";

const request = (authorization) => new Request("https://example.invalid", {
  headers: authorization ? { authorization } : {},
});

test("all Edge Functions reject missing, malformed, and oversized Bearer credentials", () => {
  assert.equal(validBearer(request()), null);
  assert.equal(validBearer(request("Basic abc")), null);
  assert.equal(validBearer(request(`Bearer ${"x".repeat(257)}`)), null);
  assert.equal(validBearer(request("Bearer fixture-token")), "fixture-token");
});

test("waar-ingest requires schema v2, valid source identity, and bounded events", () => {
  assert.throws(() => validateIngestEnvelope({}), /schema_version 2/);
  assert.throws(() => validateIngestEnvelope({ schema_version: 2, source_player: { id: -1 }, events: [] }), /source_player.id/);
  assert.throws(() => validateIngestEnvelope({ schema_version: 2, source_player: { id: 1 }, source_alliance: {}, events: Array(501) }), /0 à 500/);
});

test("player ids are authoritative and synthetic display names stay out of contracts", () => {
  assert.equal(observedPlayerName("Nazz"), "Nazz");
  assert.equal(observedPlayerName("Joueur 958"), null);
  assert.equal(observedPlayerName("  "), null);
  assert.equal(validateIngestEnvelope({
    schema_version: 2, source_player: { id: 958, name: "Joueur 958" }, events: [],
  }).sourcePlayer.name, null);
  assert.equal(validateStatusRequest({
    schema_version: 1, source_player: { id: 958, name: "Joueur 958" }, source_alliance: {},
  }).playerName, null);
});

test("alliance scoping is stable and cannot fall back to a mutable alliance name", () => {
  assert.equal(canonicalAllianceKey({ id: 10, name: "Fixture A" }, 1), "id:10");
  assert.equal(canonicalAllianceKey({}, 1), "solo:1");
  assert.notEqual(canonicalAllianceKey({ id: 10 }, 1), canonicalAllianceKey({ id: 11 }, 1));
  assert.throws(() => canonicalAllianceKey({ name: "Name only" }, 1), /id requis/);
});

test("credentials authorize only their server-side player and alliance scopes", () => {
  const scopes = [{ source_player_id: 7, alliance_key: "id:10", active: true }];
  assert.ok(credentialScope(scopes, 7, "id:10"));
  assert.equal(credentialScope(scopes, 8, "id:10"), null);
  assert.equal(credentialScope(scopes, 7, "id:11"), null);
});

test("waar-ingest is idempotent for the same source event and canonical payload", () => {
  const envelope = validateIngestEnvelope({
    schema_version: 2,
    source_player: { id: 7, name: "Joueur Fixture" },
    source_alliance: { id: 10, name: "Alliance Fixture" },
    events: [],
  });
  const event = normalizeEvent({ event_id: "spy:1", kind: "spy", observed_at: "2026-08-09T00:00:00Z", data: { b: 2, a: 1 } }, 7);
  const result = classifyEvents([event], [{ event_id: event.eventId, alliance_key: "id:10", payload: { a: 1, b: 2 } }], envelope);
  assert.equal(result.accepted.length, 0);
  assert.equal(result.duplicates, 1);
  assert.equal(result.statuses.get("spy:1"), "already_known");
});

test("waar-ingest quarantines divergent copies instead of overwriting them", () => {
  const envelope = validateIngestEnvelope({
    schema_version: 2,
    source_player: { id: 7 },
    source_alliance: { id: 10 },
    events: [],
  });
  const event = normalizeEvent({ event_id: "combat:2", kind: "combat", data: { winner: "B" } }, 7, Date.parse("2026-08-09T00:00:00Z"));
  const result = classifyEvents([event], [{ event_id: event.eventId, alliance_key: "id:10", payload: { winner: "A" } }], envelope);
  assert.equal(result.accepted.length, 0);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.statuses.get("combat:2"), "conflict");
  assert.deepEqual(result.conflicts[0].existing_payload, { winner: "A" });
});

test("waar-status validates schema, action, player, and alliance isolation", () => {
  assert.throws(() => validateStatusRequest({ schema_version: 2 }), /schema_version 1/);
  assert.throws(() => validateStatusRequest({ schema_version: 1, source_player: { id: 1 }, source_alliance: { name: "No ID" } }), /id requis/);
  assert.throws(() => validateStatusRequest({ schema_version: 1, source_player: { id: 1 }, action: "delete" }), /action de statut/);
  assert.equal(validateStatusRequest({ schema_version: 1, source_player: { id: 1 }, source_alliance: { id: 20 } }).allianceKey, "id:20");
});

test("waar-simulate rejects invalid batches and deterministically deduplicates requests", () => {
  assert.throws(() => validateSimulationRequests({ requests: [] }), /1 à 100/);
  assert.throws(() => validateSimulationRequests({ requests: [{ attacker_id: 0, target_id: 2 }] }), /invalide/);
  assert.throws(() => validateSimulationRequests({ requests: [{ attacker_id: 1, target_id: 2, defender_mode: "dragon" }] }), /invalide/);
  const requests = validateSimulationRequests({ requests: [
    { attacker_id: 1, target_id: 2 },
    { attacker_id: 1, target_id: 2 },
    { attacker_id: 1, target_id: 2, viewed_report_id: 3 },
    { attacker_id: 1, target_id: 2, viewed_report_id: 3, defender_mode: "npc", defender_population: 100 },
  ] });
  assert.deepEqual(requests.map(({ requestKey }) => requestKey), ["1:2", "1:2:3", "1:2:3:npc:100"]);
  assert.equal(requests[2].defenderMode, "npc");
  assert.equal(requests[2].defenderPopulation, 100);
});

test("waar-simulate conserve l'inférence des rapports en mode PNJ historique", () => {
  const simulation = simulateSpy({
    spy: { report_id: 5, cible_id: 2, cible: "PNJ Fixture", population: 999, or_cible: 10000, moral: "normal" },
    army: { soldats: 200, lanciers: 0, archers: 0, chevaliers: 0, observed_at: "2026-08-09T00:00:00Z" },
    combats: [{ report_id: 1, attaquant_id: 2, pertes_attaquant_archers: 100 }],
    attacker: { id: 1, name: "Attaquant Fixture" },
    defenderMode: "npc",
    defenderPopulation: 101,
  });
  assert.equal(simulation.inference.origin, "combat_reports");
  assert.equal(simulation.target.population, 101);
  assert.deepEqual(simulation.inference.composition, { soldats: 0, lanciers: 0, archers: 101, chevaliers: 0 });
  assert.notEqual(simulation.inference.confidence, "exacte");
});

test("waar-simulate keeps evidence deduplicated by report and scoped to supplied combat rows", () => {
  const inference = inferComposition(100, [
    { report_id: 1, source_player_id: 7, attaquant_id: 2, pertes_attaquant_soldats: 10 },
    { report_id: 1, source_player_id: 8, attaquant_id: 2, pertes_attaquant_soldats: 10 },
  ], 2);
  assert.equal(inference.evidence.combats, 1);
  assert.equal(inference.evidence.observations, 2);
  const simulation = simulateSpy({
    spy: { report_id: 4, cible_id: 2, cible: "Cible Fixture", population: 100, or_cible: 10000, moral: "moyen" },
    army: { soldats: 200, lanciers: 0, archers: 0, chevaliers: 0, attaque: 1200, observed_at: "2026-08-09T00:00:00Z" },
    combats: [{ report_id: 1, attaquant_id: 2, pertes_attaquant_soldats: 10 }],
    attacker: { id: 1, name: "Attaquant Fixture" },
  });
  assert.equal(simulation.target.id, 2);
  assert.ok(["fridge", "green", "orange", "red"].includes(simulation.status));
});
