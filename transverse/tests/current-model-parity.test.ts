import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CURRENT_MODEL, UNIT_TYPES } from '../../simulator/waar-sim/src/model';
import { lossRates, simulateCombat } from '../../simulator/waar-sim/src/engine';
import { MODEL as WAI_MODEL, simulateSpy } from '../../wai/supabase/functions/waar-simulate/simulator.js';

type Army = Record<'soldier' | 'lancer' | 'archer' | 'knight', number>;
type WaiArmy = Record<'soldats' | 'lanciers' | 'archers' | 'chevaliers', number>;
const vectors = JSON.parse(readFileSync(new URL('../../simulator/vectors/current-model-v1.json', import.meta.url), 'utf8'));
const unitMap = { soldier: 'soldats', lancer: 'lanciers', archer: 'archers', knight: 'chevaliers' } as const;
const toWaiArmy = (army: Army): WaiArmy => Object.fromEntries(
  UNIT_TYPES.map(unit => [unitMap[unit], army[unit]]),
) as WaiArmy;
const expectClose = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 12);

function runWaiAtRatio(ratio: number) {
  const population = 7_000_000;
  const defenderDefense = population * 6;
  const attack = Math.round(ratio * defenderDefense);
  return simulateSpy({
    spy: { report_id: 1, cible_id: 2, cible: 'Cible', population, or_cible: 0, moral: 'normal' },
    army: { soldats: population, lanciers: 0, archers: 0, chevaliers: 0, attaque: attack, or_disponible: 0 },
    combats: [{ report_id: 1, defenseur_id: 2, pertes_defenseur_soldats: 1, pertes_defenseur_lanciers: 0, pertes_defenseur_archers: 0, pertes_defenseur_chevaliers: 0 }],
    attacker: { id: 1, name: 'Attaquant' },
  }).simulation;
}

function runWaiCombat(vector: any) {
  const defender = toWaiArmy(vector.input.defender);
  const attacker = toWaiArmy(vector.input.attacker);
  return simulateSpy({
    spy: { report_id: 2, cible_id: 2, cible: 'Cible', population: Object.values(defender).reduce((a, b) => a + b, 0), or_cible: 0, moral: 'normal' },
    army: { ...attacker, attaque: 0, or_disponible: 0 },
    combats: [{
      report_id: 2,
      defenseur_id: 2,
      ...Object.fromEntries(Object.entries(defender).map(([unit, count]) => [`pertes_defenseur_${unit}`, count])),
    }],
    attacker: { id: 1, name: 'Attaquant' },
  }).simulation;
}

describe('[owner:sim] canonical implementation', () => {
  it('exposes exactly the canonical constants', () => {
    expect(CURRENT_MODEL).toMatchObject(vectors.model);
  });
  it.each(vectors.cases)('$id', (vector: any) => {
    const result = lossRates(vector.ratio);
    expectClose(result.attackerLossRate, vector.attackerLossRate);
    expectClose(result.defenderLossRate, vector.defenderLossRate);
  });
  it.each(vectors.combatCases)('$id', (vector: any) => {
    const stats = Object.fromEntries(UNIT_TYPES.map(unit => [
      unit,
      { ...{ soldier: { attack: 6, defense: 6 }, lancer: { attack: 20, defense: 50 }, archer: { attack: 60, defense: 10 }, knight: { attack: 350, defense: 250 } }[unit], cost: vector.unitCosts[unit] },
    ]));
    const result = simulateCombat({ ...vector.input, stats }, vector.seed, { stochastic: vector.stochastic });
    expect(result).toMatchObject(vector.expected);
  });
});

describe('[owner:wai] canonical implementation', () => {
  it('maps its public constants to the canonical model', () => {
    expect(WAI_MODEL.lossRateAtParity).toBe(vectors.model.lossRateAtParity);
    expect(WAI_MODEL.winnerRatioExponent).toBe(vectors.model.winnerExponent);
    expect(WAI_MODEL.loserRatioExponent).toBe(vectors.model.loserExponent);
    expect(WAI_MODEL.maxLossRate).toBe(vectors.model.lossCap);
    expect(WAI_MODEL.healRate).toBe(vectors.model.infirmaryRate);
  });
  it.each(vectors.cases)('$id', (vector: any) => {
    const result = runWaiAtRatio(vector.ratio);
    expectClose(result.ratio, vector.ratio);
    expectClose(result.attacker_loss_rate, vector.attackerLossRate);
    expectClose(result.defender_loss_rate, vector.defenderLossRate);
  });
  it.each(vectors.combatCases)('$id', (vector: any) => {
    const result = runWaiCombat(vector);
    expectClose(result.ratio, vector.expected.ratio);
    expectClose(result.attacker_loss_rate, vector.expected.attackerLossRate);
    expect(result.defender_loss_rate).toBe(vector.expected.defenderLossRate);
    expect(result.attacker_losses).toEqual(toWaiArmy(vector.expected.attackerLosses));
    expect(result.defender_losses).toEqual(toWaiArmy(vector.expected.defenderLosses));
    expect(result.heal_cost).toBe(vector.expected.attackerInfirmaryCost);
  });
});

describe('[owner:x] SIM ↔ WAI parity', () => {
  it.each(vectors.cases)('$id', (vector: any) => {
    const sim = lossRates(vector.ratio);
    const wai = runWaiAtRatio(vector.ratio);
    expectClose(wai.attacker_loss_rate, sim.attackerLossRate);
    expectClose(wai.defender_loss_rate, sim.defenderLossRate);
  });
});
