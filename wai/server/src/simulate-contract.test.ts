import assert from "node:assert/strict";
import test from "node:test";

import { validateSimulationEnvelope } from "./simulate-contract.ts";

test("simulation validates, deduplicates and bounds attacker/target couples", () => {
  const parsed = validateSimulationEnvelope({
    mode: "full",
    weather: "rain",
    requests: [
      { attacker_id: 958, target_id: 42, viewed_report_id: 10 },
      { attacker_id: 958, target_id: 42, viewed_report_id: 10 },
      { attacker_id: 958, target_id: 42, viewed_report_id: 10, defender_mode: "npc", defender_population: 101 },
      { attacker_id: "invalid", target_id: 43 }
    ]
  });
  assert.equal(parsed.mode, "full");
  assert.equal(parsed.weather, "rain");
  assert.deepEqual(parsed.requests, [
    {
      attackerId: 958,
      targetId: 42,
      viewedReportId: 10,
      defenderMode: "intelligence",
      defenderPopulation: null,
      requestKey: "958:42:10"
    },
    {
      attackerId: 958,
      targetId: 42,
      viewedReportId: 10,
      defenderMode: "npc",
      defenderPopulation: 101,
      requestKey: "958:42:10:npc:101"
    }
  ]);
  assert.throws(() => validateSimulationEnvelope({ requests: [] }), /1 à 100/);
  assert.throws(() => validateSimulationEnvelope({ mode: "unsafe", requests: [{}] }), /mode de simulation invalide/);
  assert.throws(() => validateSimulationEnvelope({ requests: [{ attacker_id: 958, target_id: 42, defender_mode: "dragon" }] }), /invalide/);
});
