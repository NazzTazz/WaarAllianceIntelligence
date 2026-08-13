import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const vectors = JSON.parse(
  await readFile(new URL("../vectors/current-model-v1.json", import.meta.url), "utf8"),
);

function lossRatesForRatio(ratio) {
  assert.ok(ratio > 0, "ratio must be positive");
  const { rate, slope, rawLossCap, coefficient } = vectors.model;
  const lossRate = powerRatio => Math.min(
    powerRatio <= 1 ? powerRatio * rate : -1 / (powerRatio + slope) + rate + 1 / (1 + slope),
    rawLossCap,
  ) / coefficient;
  return { attackerLossRate: lossRate(1 / ratio), defenderLossRate: lossRate(ratio) };
}

for (const vector of vectors.cases) {
  test(vector.id, () => {
    const actual = lossRatesForRatio(vector.ratio);
    assert.ok(Math.abs(actual.attackerLossRate - vector.attackerLossRate) <= 1e-15);
    assert.ok(Math.abs(actual.defenderLossRate - vector.defenderLossRate) <= 1e-15);
  });
}

test("reciprocal ratios exchange camps", () => {
  const win = lossRatesForRatio(1.4);
  const loss = lossRatesForRatio(1 / 1.4);
  assert.deepEqual(win, {
    attackerLossRate: loss.defenderLossRate,
    defenderLossRate: loss.attackerLossRate,
  });
});

const unitKeys = ["soldier", "lancer", "archer", "knight"];
const stats = {
  soldier: { attack: 6, defense: 6 }, lancer: { attack: 20, defense: 50 },
  archer: { attack: 60, defense: 10 }, knight: { attack: 350, defense: 250 },
};
const seededRandom = seed => {
  let state = 2166136261 >>> 0;
  for (const character of seed) {
    state ^= character.charCodeAt(0);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};
const roundedLoss = (value, random) => {
  const scaled = value * 1000;
  const lower = Math.floor(scaled);
  const upper = Math.ceil(scaled);
  const draw = lower + Math.floor(random() * (upper - lower + 1));
  return draw < scaled ? Math.ceil(value) : Math.floor(value);
};

for (const combatCase of vectors.combatCases) {
  test(combatCase.id, () => {
    const attack = unitKeys.reduce((sum, unit) => sum + combatCase.input.attacker[unit] * stats[unit].attack, 0);
    const defense = unitKeys.reduce((sum, unit) => sum + combatCase.input.defender[unit] * stats[unit].defense, 0);
    const rates = lossRatesForRatio(attack / defense);
    const random = seededRandom(combatCase.seed);
    const attackerLosses = Object.fromEntries(unitKeys.map(unit => [unit, roundedLoss(combatCase.input.attacker[unit] * rates.attackerLossRate, random)]));
    const defenderLosses = Object.fromEntries(unitKeys.map(unit => [unit, roundedLoss(combatCase.input.defender[unit] * rates.defenderLossRate, random)]));
    const cost = losses => Math.trunc(unitKeys.reduce((sum, unit) => sum + losses[unit] * combatCase.unitCosts[unit], 0) / vectors.model.infirmaryDiscountDivisor);
    assert.deepEqual({
      winner: attack > defense ? "a" : "b",
      ratio: attack / defense,
      attackerLossRate: rates.attackerLossRate,
      defenderLossRate: rates.defenderLossRate,
      attackerLosses,
      defenderLosses,
      attackerInfirmaryCost: cost(attackerLosses),
      defenderInfirmaryCost: cost(defenderLosses),
    }, combatCase.expected);
  });
}
