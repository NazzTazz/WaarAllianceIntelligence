import { strict as assert } from "node:assert";
import test from "node:test";
import { simulateSpy } from "../../shared/simulation.js";

const targetEvidence = [{
  report_id: 10,
  defenseur_id: 22,
  pertes_defenseur_soldats: 60,
  pertes_defenseur_lanciers: 30,
  pertes_defenseur_archers: 0,
  pertes_defenseur_chevaliers: 10,
}];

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
    combats: targetEvidence,
    attacker: { id: 7, name: "Attaquant" },
    weather: "clear",
  });

  assert.equal(typeof result.simulation.attacker_attack, "number");
  assert.equal(typeof result.simulation.attacker_defense, "number");
  assert.equal(typeof result.simulation.defender_attack, "number");
  assert.equal(typeof result.simulation.defender_defense, "number");
  assert.equal(result.simulation.attacker_attack, 133800);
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
    combats: targetEvidence,
    attacker: { id: 7, name: "Attaquant" },
    weather: "clear",
  });

  assert.equal(sameArmyDifferentObservedScore.simulation.attacker_attack, result.simulation.attacker_attack);
  assert.ok(result.simulation.defender_attack > 0);
  assert.ok(result.simulation.defender_defense > 0);
});

test("l'attaque dérivée applique moral, caserne et boost aux effectifs", () => {
  const result = simulateSpy({
    spy: { report_id: 2, cible: "Cible", cible_id: 22, or_cible: 10000, population: 3000, moral: "normal" },
    army: {
      soldats: 0, lanciers: 0, archers: 10, chevaliers: 0,
      moral: 110, barracks_multiplier: 1.08, boosted: true,
      attaque: 1, observed_at: "2026-08-13T00:00:00Z",
    },
    combats: targetEvidence,
    attacker: { id: 7, name: "Attaquant" },
    weather: "clear",
  });

  assert.equal(result.simulation.attacker_attack, 1425);
  assert.equal(result.attacker.observed_attack, 1);
  assert.equal(result.attacker.attack, 1425);
  assert.equal(
    result.simulation.archers_to_win,
    Math.ceil((result.simulation.defender_defense * 1.001 - 1425) / (60 * 1.1 * 1.08 * 2)),
  );
});
