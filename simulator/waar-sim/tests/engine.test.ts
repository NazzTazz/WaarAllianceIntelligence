import { describe, expect, it } from 'vitest';
import {
  calculateLossRate,
  combatPower,
  npcComposition,
  runWeatherMonteCarlo,
  simulateCombat,
  totalUnits,
} from '../src/engine';
import { DEFAULT_STATS, ENGINE, WEATHER, type Army, type CombatInput } from '../src/model';

const army = (partial: Partial<Army> = {}): Army => ({
  soldier: 0,
  lancer: 0,
  archer: 0,
  knight: 0,
  ...partial,
});

const input = (partial: Partial<CombatInput> = {}): CombatInput => ({
  attacker: army({ lancer: 1 }),
  defender: army({ lancer: 1 }),
  attackerMoral: 1,
  attackerBonus: 1,
  attackerBoosted: false,
  weather: 'clear',
  ...partial,
});

describe('Moteur de combat Waar', () => {
  it('conserve les statistiques canoniques des unités', () => {
    expect(DEFAULT_STATS).toEqual({
      soldier: { attack: 6, defense: 6, cost: 10 },
      lancer: { attack: 20, defense: 50, cost: 70 },
      archer: { attack: 60, defense: 10, cost: 70 },
      knight: { attack: 350, defense: 250, cost: 550 },
    });
  });

  it('calcule la puissance avec uniquement le contexte connu du camp A', () => {
    expect(combatPower(input())).toEqual({ attack: 20, defense: 50, ratio: 0.4 });
    expect(combatPower(input({ attackerBonus: 1.05, attackerBoosted: true }))).toEqual({
      attack: 42,
      defense: 50,
      ratio: 0.84,
    });
  });

  it('calcule l’attaque à partir des effectifs et des réglages connus', () => {
    expect(combatPower(input())).toEqual({ attack: 20, defense: 50, ratio: 0.4 });
    expect(combatPower(input({ attacker: army({ lancer: 2 }) }))).toEqual({
      attack: 40,
      defense: 50,
      ratio: 0.8,
    });
  });


  it('applique la météo à la classe d’unité concernée', () => {
    const result = combatPower(input({ weather: 'heat' }));
    expect(result.attack).toBe(15);
    expect(result.defense).toBe(37);
    expect(result.ratio).toBe(15 / 37);
    expect(WEATHER.heat.unit).toBe('lancer');
  });

  it('préserve la répartition PNJ et la population totale', () => {
    expect(npcComposition(100)).toEqual({ soldier: 60, lancer: 30, archer: 0, knight: 10 });
    expect(totalUnits(npcComposition(17))).toBe(17);
    expect(npcComposition(17)).toEqual({ soldier: 10, lancer: 5, archer: 0, knight: 2 });
  });

  it('utilise la courbe de pertes fixe de Waar', () => {
    expect(calculateLossRate(1)).toBeCloseTo(0.022 / 1.7, 12);
    expect(calculateLossRate(0)).toBe(0);
    expect(calculateLossRate(100)).toBe(0.07 / 1.7);
  });

  it('déclare l’attaquant vainqueur seulement si son attaque est strictement supérieure', () => {
    expect(simulateCombat(input({ attacker: army({ lancer: 3 }) }), 'test').winner).toBe('a');
    expect(simulateCombat(input({ attacker: army({ lancer: 2, soldier: 1 }) }), 'test').winner).toBe('b');
  });

  it('retourne une victoire gratuite contre une cible vide', () => {
    const result = simulateCombat(input({ defender: army() }), 'test');
    expect(result.free).toBe(true);
    expect(result.winner).toBe('a');
    expect(result.attackerLosses).toEqual(army());
    expect(result.defenderLosses).toEqual(army());
  });

  it('borne les pertes et calcule le coût d’infirmerie', () => {
    const result = simulateCombat(
      input({ attacker: army({ lancer: 100 }), defender: army({ soldier: 100 }) }),
      'loss-cap',
    );
    expect(result.attackerLosses.lancer).toBeGreaterThanOrEqual(0);
    expect(result.attackerLosses.lancer).toBeLessThanOrEqual(100);
    expect(result.defenderLosses.soldier).toBeGreaterThanOrEqual(0);
    expect(result.defenderLosses.soldier).toBeLessThanOrEqual(100);
    expect(result.attackerInfirmaryCost).toBe(Math.trunc(result.attackerLosses.lancer * 70 / ENGINE.infirmaryDiscountDivisor));
    expect(result.defenderInfirmaryCost).toBe(Math.trunc(result.defenderLosses.soldier * 10 / ENGINE.infirmaryDiscountDivisor));
  });

  it('exécute le nombre fixe de simulations pour chaque météo', () => {
    const results = runWeatherMonteCarlo({
      attacker: army({ lancer: 100 }),
      defender: army({ soldier: 100 }),
      attackerMoral: 1,
      attackerBonus: 1,
      attackerBoosted: false,
      defenderMoral: 1,
      defenderBonus: 1,
      defenderBoosted: false,
    }, 'weather-suite');

    expect(Object.keys(WEATHER)).toHaveLength(11);
    expect(results).toHaveLength(Object.keys(WEATHER).length * ENGINE.simulationsPerWeather);
    expect(new Set(results.map(result => result.weather))).toEqual(new Set(Object.keys(WEATHER)));
  });
});
