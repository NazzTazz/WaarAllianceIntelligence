import assert from "node:assert/strict";
import test from "node:test";

import {
  bucketKey,
  detailPeriod,
  eraPeriod,
  knowledgeState,
  safeTimeZone,
  validateStatusRequest,
  zonedWallTimeToDate
} from "./status-contract.ts";

test("status validates identity, action, observations and alliance isolation", () => {
  const now = Date.parse("2026-08-14T16:00:00Z");
  const request = validateStatusRequest({
    schema_version: 1,
    source_player: { id: 958, name: "Joueur 958" },
    source_alliance: { id: 42, name: "Fixture" },
    client: { version: "3.0.0-rc.14" },
    observations: { identity: { observed_at: "2026-08-14T15:00:00Z" } }
  }, now);
  assert.equal(request.playerName, null);
  assert.equal(request.allianceKey, "id:42");
  assert.equal(request.identityObservedAt, "2026-08-14T15:00:00.000Z");
  assert.throws(() => validateStatusRequest({ schema_version: 2 }, now), /schema_version 1 requis/);
  assert.throws(() => validateStatusRequest({
    schema_version: 1,
    source_player: { id: 958 },
    source_alliance: {},
    observations: { army: { observed_at: "2026-08-14T17:00:00Z" } }
  }, now), /située dans le futur/);
});

test("period and timezone handling are deterministic across Europe/Paris", () => {
  assert.equal(detailPeriod("24h").bucketCount, 24);
  assert.equal(detailPeriod("invalid").key, "7d");
  assert.equal(safeTimeZone("Europe/Paris"), "Europe/Paris");
  assert.equal(safeTimeZone("Mars/Olympus"), "UTC");
  assert.equal(zonedWallTimeToDate("14/08/2026 15:00", "Europe/Paris")?.toISOString(), "2026-08-14T13:00:00.000Z");
  assert.equal(bucketKey("2026-08-14T13:00:00Z", "hour", "Europe/Paris"), "2026-08-14T15:00");
});

test("chart axes never start before the current era", () => {
  const start = Date.parse("2026-12-24T00:41:16+01:00");
  const now = Date.parse("2026-12-28T13:30:00+01:00");
  const count = (key: string, at = now) => eraPeriod(detailPeriod(key), start, "Europe/Paris", at).bucketCount;
  assert.equal(count("24h"), 24);
  assert.equal(count("7d"), 110);
  assert.equal(count("14d"), 5);
  assert.equal(count("56d"), 5);
  assert.equal(count("56d", start), 1);
  assert.equal(count("24h", start), 1);
  assert.equal(count("56d", Date.parse("2027-04-01T12:00:00+02:00")), 56);
  assert.deepEqual(eraPeriod(detailPeriod("56d"), -Infinity, "Europe/Paris", now), detailPeriod("56d"));
});

test("knowledge freshness exposes stable action reasons", () => {
  const now = Date.parse("2026-08-14T16:00:00Z");
  assert.equal(knowledgeState(null, 6, 24, { unknown: "Inconnue", stale: "À actualiser" }, now).status, "unknown");
  assert.equal(knowledgeState("2026-08-14T15:00:00Z", 6, 24, { unknown: "Inconnue", stale: "À actualiser" }, now).status, "fresh");
  assert.equal(knowledgeState("2026-08-13T20:00:00Z", 6, 24, { unknown: "Inconnue", stale: "À actualiser" }, now).status, "aging");
  assert.equal(knowledgeState("2026-08-12T16:00:00Z", 6, 24, { unknown: "Inconnue", stale: "À actualiser" }, now).status, "stale");
});
