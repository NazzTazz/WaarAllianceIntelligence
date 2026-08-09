import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { combatPower, lossRates, npcComposition, runMonteCarlo, simulateCombat } from '../src/engine';
import { CURRENT_MODEL, DEFAULT_STATS, UNIT_TYPES, type Army, type CombatInput, type UnitStats, type WeatherId } from '../src/model';

interface CanonicalCombatCase {
  id: string;
  seed: string;
  stochastic: boolean;
  input: Omit<CombatInput, 'stats'> & { weather: WeatherId };
  unitCosts: Record<keyof Army, number>;
  expected: {
    winner: 'a' | 'b';
    ratio: number;
    attackerLossRate: number;
    defenderLossRate: number;
    attackerLosses: Army;
    defenderLosses: Army;
    attackerInfirmaryCost: number;
    defenderInfirmaryCost: number;
  };
}

const vectors = JSON.parse(readFileSync(new URL('../../vectors/current-model-v1.json', import.meta.url), 'utf8')) as {
  schemaVersion: number;
  version: number;
  model: typeof CURRENT_MODEL;
  cases: Array<{ id: string; ratio: number; attackerLossRate: number; defenderLossRate: number }>;
  combatCases: CanonicalCombatCase[];
};
const base: CombatInput = {
  attacker: { soldier: 1450, lancer: 500, archer: 1000, knight: 50 },
  defender: { soldier: 1450, lancer: 500, archer: 1000, knight: 50 },
  attackerMorale: 1.1,
  defenderMorale: 1.1,
  attackerBonus: 1,
  defenderBonus: 1,
  weather: 'clear',
};

describe('current model vectors', () => {
  it.each(vectors.cases)('$id', vector => {
    expect(lossRates(vector.ratio).attackerLossRate).toBeCloseTo(vector.attackerLossRate, 14);
    expect(lossRates(vector.ratio).defenderLossRate).toBeCloseTo(vector.defenderLossRate, 14);
  });

  it('caps extreme loser losses at 15%', () => {
    expect(lossRates(100).defenderLossRate).toBe(CURRENT_MODEL.lossCap);
    expect(lossRates(0.01).attackerLossRate).toBe(CURRENT_MODEL.lossCap);
  });

  it('declares the versioned corpus schema and complete canonical constants', () => {
    expect(vectors.schemaVersion).toBe(2);
    expect(vectors.version).toBe(1);
    expect(vectors.model).toMatchObject(CURRENT_MODEL);
  });

  it.each(vectors.combatCases)('$id', vector => {
    const stats = Object.fromEntries(UNIT_TYPES.map(type => [
      type,
      { ...DEFAULT_STATS[type], cost: vector.unitCosts[type] },
    ])) as UnitStats;
    const result = simulateCombat({ ...vector.input, stats }, vector.seed, { stochastic: vector.stochastic });
    expect(result.winner).toBe(vector.expected.winner);
    expect(result.ratio).toBeCloseTo(vector.expected.ratio, 14);
    expect(result.attackerLossRate).toBeCloseTo(vector.expected.attackerLossRate, 14);
    expect(result.defenderLossRate).toBe(vector.expected.defenderLossRate);
    expect(result.attackerLosses).toEqual(vector.expected.attackerLosses);
    expect(result.defenderLosses).toEqual(vector.expected.defenderLosses);
    expect(result.attackerInfirmaryCost).toBe(vector.expected.attackerInfirmaryCost);
    expect(result.defenderInfirmaryCost).toBe(vector.expected.defenderInfirmaryCost);
  });
});

describe('combat behavior', () => {
  it('selects attacker and defender outcomes on opposite sides of parity', () => {
    expect(simulateCombat({ ...base, attackerBonus: 2 }, 'a', { stochastic: false }).winner).toBe('a');
    expect(simulateCombat({ ...base, defenderBonus: 2 }, 'b', { stochastic: false }).winner).toBe('b');
  });

  it('treats exact parity as a defender hold', () => {
    const parity: CombatInput = {
      ...base,
      attacker: { soldier: 100, lancer: 0, archer: 0, knight: 0 },
      defender: { soldier: 100, lancer: 0, archer: 0, knight: 0 },
    };
    const result = simulateCombat(parity, 'parity', { stochastic: false });
    expect(result.ratio).toBe(1);
    expect(result.winner).toBe('b');
    expect(result.attackerLossRate).toBe(CURRENT_MODEL.lossRateAtParity);
    expect(result.defenderLossRate).toBe(CURRENT_MODEL.lossRateAtParity);
  });

  it('returns a free victory against an empty defense', () => {
    const result = simulateCombat({ ...base, defender: { soldier: 0, lancer: 0, archer: 0, knight: 0 } }, 'empty');
    expect(result.free).toBe(true);
    expect(result.attackerLosses).toEqual({ soldier: 0, lancer: 0, archer: 0, knight: 0 });
  });

  it('applies weather to the affected unit on both camps', () => {
    const clear = combatPower(base);
    const sunny = combatPower({ ...base, weather: 'sunny' });
    expect(sunny.attackerAttack).toBeLessThan(clear.attackerAttack);
    expect(sunny.defenderDefense).toBeLessThan(clear.defenderDefense);
  });

  it('calculates infirmary costs at 90% of lost unit cost', () => {
    const result = simulateCombat(base, 'care', { stochastic: false });
    const expected = Object.entries(result.attackerLosses).reduce((sum, [type, count]) => sum + DEFAULT_STATS[type as keyof typeof DEFAULT_STATS].cost * count * 0.9, 0);
    expect(result.attackerInfirmaryCost).toBe(expected);
  });

  it('keeps seeded variance reproducible and within ±7%', () => {
    const deterministic = simulateCombat(base, 'stable-seed', { stochastic: false });
    const first = simulateCombat(base, 'stable-seed');
    const second = simulateCombat(base, 'stable-seed');
    expect(second).toEqual(first);
    expect(first.attackerLossRate).toBeGreaterThanOrEqual(deterministic.attackerLossRate * 0.93);
    expect(first.attackerLossRate).toBeLessThanOrEqual(deterministic.attackerLossRate * 1.07);
  });

  it('produces reproducible Monte Carlo sequences', () => {
    expect(runMonteCarlo(base, 'series', 100).results).toEqual(runMonteCarlo(base, 'series', 100).results);
  });
});

describe('NPC mode', () => {
  it('uses the canonical 60/30/0/10 composition and preserves population', () => {
    expect(npcComposition(3001)).toEqual({ soldier: 1801, lancer: 900, archer: 0, knight: 300 });
    expect(Object.values(npcComposition(3001)).reduce((sum, count) => sum + count, 0)).toBe(3001);
  });
});
