import assert from "node:assert/strict";
import test from "node:test";

import { createIngestBatch, normalizeEvent, observedPlayerName, rawArmyPower, validateIngestEnvelope } from "./ingest-contract.ts";

test("ingest accepts historical observations and rejects excessive future clock skew", () => {
  const now = Date.parse("2026-09-24T12:00:00Z");
  const event = (observed_at: string) => ({
    event_id: "army:clock-skew",
    kind: "army",
    observed_at,
    data: { soldats: 1 }
  });

  assert.equal(
    normalizeEvent(event("2026-09-24T12:05:00Z"), 900001, now).observedAt,
    "2026-09-24T12:05:00.000Z"
  );
  assert.equal(
    normalizeEvent(event("2020-01-01T00:00:00Z"), 900001, now).observedAt,
    "2020-01-01T00:00:00.000Z"
  );
  assert.throws(
    () => normalizeEvent(event("2099-01-01T00:00:00Z"), 900001, now),
    /date d'observation située dans le futur/
  );
});

test("ingest validates the v2 envelope and keeps the historical alliance scope", () => {
  const alliance = validateIngestEnvelope({
    schema_version: 2,
    source_player: { id: 958, name: "Tristan" },
    source_alliance: { id: 42, name: "Fixture" },
    events: []
  });
  assert.equal(alliance.allianceKey, "id:42");

  const solo = validateIngestEnvelope({
    schema_version: 2,
    source_player: { id: 958, name: null },
    source_alliance: {},
    events: []
  });
  assert.equal(solo.allianceKey, "solo:958");
  assert.throws(() => validateIngestEnvelope({ schema_version: 1 }), /schema_version 2 requis/);
  assert.throws(() => validateIngestEnvelope({
    schema_version: 2,
    source_player: { id: 958 },
    source_alliance: {},
    events: Array.from({ length: 501 })
  }), /0 à 500/);
});

test("display-name metadata never fabricates the Joueur <id> fallback", () => {
  assert.equal(observedPlayerName("Joueur 958"), null);
  assert.equal(observedPlayerName("Joueur\u202f958"), null);
  assert.equal(observedPlayerName("Tristan"), "Tristan");
});

test("raw army power is frozen from composition without contextual modifiers", () => {
  const composition = {
    soldats: 4,
    lanciers: 3,
    archers: 2,
    chevaliers: 1,
    attaque: 999_999,
    defense: 888_888,
    weather: "thunderstorm",
    moral: 110,
    boosted: true,
    barracks_multiplier: 1.05
  };
  assert.deepEqual(rawArmyPower(composition), { attaque: 554, defense: 444 });

  const envelope = validateIngestEnvelope({
    schema_version: 2,
    source_player: { id: 958, name: "Tristan" },
    source_alliance: { id: 42, name: "Fixture" },
    events: [{
      event_id: "army:raw-power",
      kind: "army",
      observed_at: "2026-08-14T12:00:00Z",
      data: composition
    }]
  });
  const army = createIngestBatch(envelope, "Tristan").armies[0];
  assert.deepEqual(
    { attaque: army?.attaque, defense: army?.defense },
    { attaque: 554, defense: 444 }
  );
});

test("normalization preserves the four projection contracts", () => {
  const envelope = validateIngestEnvelope({
    schema_version: 2,
    source_player: { id: 958, name: "Tristan" },
    source_alliance: { id: 42, name: "Fixture" },
    events: [
      { event_id: "combat:1", kind: "combat", observed_at: "2026-08-14T12:00:00Z", data: {
        report_id: 1, attaquant: "A", defenseur: "B", pertes_attaquant: { soldats: -2 }
      } },
      { event_id: "spy:2", kind: "spy", observed_at: "2026-08-14T12:00:00Z", data: {
        report_id: 2, cible: "C", or: 10
      } },
      { event_id: "army:3", kind: "army", observed_at: "2026-08-14T12:00:00Z", data: {
        soldats: 4, barracks_multiplier: 1.035
      } },
      { event_id: "mine:4", kind: "mine", observed_at: "2026-08-14T12:00:00Z", data: {
        niveau: 5, production_h: 6
      } }
    ]
  });
  const batch = createIngestBatch(envelope, "Tristan");
  assert.equal(batch.raw.length, 4);
  assert.equal(batch.combats.length, 1);
  assert.equal(batch.spies.length, 1);
  assert.equal(batch.armies.length, 1);
  assert.equal(batch.mines.length, 1);
  assert.equal(batch.raw[0]?.event_id, "958:combat:1");
  assert.equal(batch.combats[0]?.pertes_attaquant_soldats, 0);
  assert.equal(batch.armies[0]?.barracks_multiplier, 1.035);
});
