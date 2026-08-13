import { strict as assert } from "node:assert";
import test from "node:test";
import { simulateSpy } from "../functions/waar-simulate/simulator.js";

test("la simulation API expose les quatre scores de combat", () => {
  const result = simulateSpy({
    spy: {
      report_id: 1,
      cible: "Cible",
      cible_id: 22,
      or_cible: 10000,
      population: 3000,
      moral: "inconnu",
    },
    army: {
      soldats: 1800,
      lanciers: 900,
      archers: 0,
      chevaliers: 300,
      attaque: 500000,
      observed_at: "2026-08-13T00:00:00Z",
    },
    combats: [],
    attacker: { id: 7, name: "Attaquant" },
    weather: "clear",
  });

  assert.equal(typeof result.simulation.attacker_attack, "number");
  assert.equal(typeof result.simulation.attacker_defense, "number");
  assert.equal(typeof result.simulation.defender_attack, "number");
  assert.equal(typeof result.simulation.defender_defense, "number");
  assert.equal(result.simulation.attacker_attack, 401400);
  assert.ok(result.simulation.attacker_defense > 0);

  const sameArmyDifferentObservedScore = simulateSpy({
    spy: {
      report_id: 1,
      cible: "Cible",
      cible_id: 22,
      or_cible: 10000,
      population: 3000,
      moral: "inconnu",
    },
    army: {
      soldats: 1800,
      lanciers: 900,
      archers: 0,
      chevaliers: 300,
      attaque: 1,
      observed_at: "2026-08-13T00:00:00Z",
    },
    combats: [],
    attacker: { id: 7, name: "Attaquant" },
    weather: "clear",
  });

  assert.equal(sameArmyDifferentObservedScore.simulation.attacker_attack, result.simulation.attacker_attack);
  assert.ok(result.simulation.defender_attack > 0);
  assert.ok(result.simulation.defender_defense > 0);
});
