import test from "node:test";
import assert from "node:assert/strict";
import { inferComposition, prisonerCaptureRange, simulateSpy } from "../shared/simulation.js";

const spy = {
  report_id: 42,
  cible_id: 9001,
  cible: "Bourg",
  population: 100,
  or_cible: 10000,
  moral: "haut",
};

const army = {
  soldats: 0,
  lanciers: 10,
  archers: 0,
  chevaliers: 0,
  moral: "normal",
  or_disponible: 0,
  attaque: 0,
  observed_at: "2026-08-12T00:00:00Z",
};

const combat = {
  report_id: 7,
  defenseur_id: 9001,
  attaquant_id: 123,
  pertes_defenseur_soldats: 60,
  pertes_defenseur_lanciers: 30,
  pertes_defenseur_archers: 0,
  pertes_defenseur_chevaliers: 10,
  source_player_id: 123,
};

test("l'inférence conserve la population et les proportions observées", () => {
  const result = inferComposition(100, [combat], 9001);
  assert.deepEqual(result.composition, {
    soldats: 60,
    lanciers: 30,
    archers: 0,
    chevaliers: 10,
  });
  assert.equal(result.evidence.total_losses, 100);
});

test("les prisonniers suivent la formule du moteur Waar", () => {
  const result = prisonerCaptureRange({
    soldats: 60,
    lanciers: 30,
    archers: 0,
    chevaliers: 10,
  });

  assert.equal(result.losses, 100);
  assert.deepEqual(result.distribution.map(row => row.prisoners), [8, 18, 28, 38, 48]);
  assert.equal(result.minimum, 8);
  assert.equal(result.maximum, 48);
  assert.equal(result.expected, 28);
});

test("l'API expose les constantes du moteur fixe", () => {
  const result = simulateSpy({
    spy,
    army,
    combats: [combat],
    attacker: { id: 123, name: "Nazz" },
  });

  assert.equal(result.simulation.weather, "clear");
  assert.equal(result.model.attackMoralEvent, 1);
  assert.equal(result.model.defenseMoralEvent, 1);
  assert.equal(result.model.defenderLossMultiplier, 1);
  assert.equal(result.model.infirmaryDiscountDivisor, 1.1);
  assert.equal(result.model.winnerRatioExponent, undefined);
  assert.equal(result.model.loserRatioExponent, undefined);
  assert.equal(result.simulation.attacker_attack, 200);
  assert.equal(result.simulation.defender_defense, 4796);
  assert.deepEqual(result.attacker, {
    id: 123,
    name: "Nazz",
    soldats: 0,
    lanciers: 10,
    archers: 0,
    chevaliers: 0,
    attack: 200,
    observed_attack: 0,
    observed_at: "2026-08-12T00:00:00Z",
    moral: null,
    boosted: false,
    barracks_level: null,
    barracks_multiplier: 1,
  });
  assert.ok(result.simulation.heal_cost >= 0);
  assert.equal(result.inference.composition.soldats, 60);
  assert.deepEqual(result.simulation.prisoners_won.distribution.map(row => row.prisoners), [0, 0, 0, 0, 0]);
  assert.equal(result.simulation.prisoners_won.minimum, 0);
  assert.equal(result.simulation.prisoners_won.maximum, 0);
});

test("l'API applique la météo actuelle transmise par WAI", () => {
  const result = simulateSpy({
    spy,
    army,
    combats: [combat],
    attacker: { id: 123, name: "Nazz" },
    weather: "heat",
  });

  assert.equal(result.simulation.weather, "heat");
  assert.equal(result.simulation.attacker_attack, 150);
  assert.equal(result.simulation.defender_defense, 4383);
  assert.deepEqual(result.simulation.worst_case, { defender_moral: 1.10, defender_defense: 4383 });
  assert.deepEqual(result.simulation.best_case, { defender_moral: 0.90, defender_defense: 3586 });
});

test("l'API propose des compositions-types quand aucun combat n'est disponible", () => {
  const result = simulateSpy({
    spy,
    army: { ...army, attaque: 100000 },
    combats: [],
    attacker: { id: 123, name: "Nazz" },
  });

  assert.equal(result.inference.kind, "hypotheses");
  assert.equal(result.inference.origin, "population_only");
  assert.equal(result.inference.hypotheses.length, 5);
  assert.equal(result.inference.hypotheses[0].composition.soldats, 25);
  assert.equal(result.inference.hypotheses[0].composition.lanciers, 25);
  assert.equal(result.simulation.composition_hypotheses.length, 5);
  assert.ok(result.simulation.composition_hypotheses.some(candidate => candidate.label === "Chevaliers dominants"));
});

test("le backend applique les modificateurs connus et ne dérive la caserne que de son niveau connu", () => {
  const known = simulateSpy({
    spy,
    army: {
      ...army,
      lanciers: 0,
      archers: 10,
      moral: 110,
      boosted: true,
      barracks_level: 10,
      barracks_multiplier: 1,
    },
    combats: [combat],
    attacker: { id: 123, name: "Nazz" },
  });

  assert.equal(known.simulation.attacker_attack, 1425);
  assert.equal(known.attacker.moral, 110);
  assert.equal(known.attacker.boosted, true);
  assert.equal(known.attacker.barracks_level, 10);
  assert.equal(known.attacker.barracks_multiplier, 1.08);

  const unknown = simulateSpy({
    spy,
    army: {
      ...army,
      lanciers: 0,
      archers: 10,
      moral: null,
      boosted: false,
      barracks_level: null,
      barracks_multiplier: null,
    },
    combats: [combat],
    attacker: { id: 123, name: "Nazz" },
  });

  assert.equal(unknown.simulation.attacker_attack, 600);
  assert.equal(unknown.attacker.moral, null);
  assert.equal(unknown.attacker.boosted, false);
  assert.equal(unknown.attacker.barracks_level, null);
  assert.equal(unknown.attacker.barracks_multiplier, 1);
});
