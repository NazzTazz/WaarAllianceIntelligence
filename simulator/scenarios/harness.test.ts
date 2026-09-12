import { describe, expect, it } from 'vitest';
import {
  calculateLossRate,
  combatPower,
  npcComposition,
  simulateCombat,
  totalUnits,
} from '../waar-sim/src/engine';
import { DEFAULT_STATS, WEATHER, UNIT_TYPES } from '../waar-sim/src/model';
// The WAI function is plain JavaScript by design (it also runs in Supabase Edge Functions).
// @ts-expect-error No declaration file is needed for this executable parity fixture.
import {
  inferComposition,
  moralFactor,
  simulateSpy,
  UNIT_KEYS,
  UNIT_STATS,
  WEATHER as WAI_WEATHER,
} from '../../wai/supabase/functions/waar-simulate/simulator.js';
import engineCatalog from './engines-v1.json';
import scenarioCatalog from './scenarios-v1.json';
import { validateCatalogs } from './schema';
import { simulate } from '../waar-lab/src/model';
import { inferredPreset } from '../waar-lab/src/presets';

const PUBLIC_TO_WAI = {
  soldier: 'soldats',
  lancer: 'lanciers',
  archer: 'archers',
  knight: 'chevaliers',
};

const WAI_TO_PUBLIC = Object.fromEntries(
  Object.entries(PUBLIC_TO_WAI).map(([publicKey, waiKey]) => [waiKey, publicKey]),
);

const toWaiArmy = (army) => Object.fromEntries(
  UNIT_TYPES.map((unit) => [PUBLIC_TO_WAI[unit], army[unit]]),
);

const toPublicArmy = (army) => Object.fromEntries(
  UNIT_KEYS.map((unit) => [WAI_TO_PUBLIC[unit], army[unit]]),
);

const targetPopulation = 1000;
const targetArmy = { soldier: 600, lancer: 300, archer: 0, knight: 100 };
const attackerArmy = { soldier: 250, lancer: 100, archer: 25, knight: 5 };
const combatEvidence = [{
  report_id: 101,
  defenseur_id: 42,
  pertes_defenseur_soldats: 60,
  pertes_defenseur_lanciers: 30,
  pertes_defenseur_archers: 0,
  pertes_defenseur_chevaliers: 10,
}];

const spy = {
  report_id: 7,
  cible_id: 42,
  cible: 'Cible',
  population: targetPopulation,
  or_cible: 10000,
  moral: 'moyen',
};

function runWai(weather) {
  return simulateSpy({
    spy,
    army: {
      ...toWaiArmy(attackerArmy),
      moral: 'moyen',
      attaque: 0,
    },
    combats: combatEvidence,
    attacker: { id: 1, name: 'Camp A' },
    weather,
  });
}

describe('waar-sim / WAI parity', () => {
  it('keeps unit stats and weather modifiers identical', () => {
    for (const unit of UNIT_TYPES) {
      const waiUnit = PUBLIC_TO_WAI[unit];
      expect(UNIT_STATS[waiUnit]).toEqual(DEFAULT_STATS[unit]);
    }

    for (const weather of Object.keys(WEATHER)) {
      const publicWeather = WEATHER[weather];
      const waiWeather = WAI_WEATHER[weather];
      expect(waiWeather).toEqual({
        unit: publicWeather.unit === null ? null : PUBLIC_TO_WAI[publicWeather.unit],
        factor: publicWeather.factor,
      });
    }
  });

  it('reconstructs the public NPC composition from explicit combat evidence', () => {
    const publicComposition = npcComposition(targetPopulation);
    const inferred = inferComposition(
      targetPopulation,
      combatEvidence,
      spy.cible_id,
    );

    expect(publicComposition).toEqual(targetArmy);
    expect(toPublicArmy(inferred.composition)).toEqual(publicComposition);
  });

  it('matches combat power and loss rates for every supported weather', () => {
    for (const weather of Object.keys(WEATHER)) {
      const publicResult = combatPower({
        attacker: attackerArmy,
        defender: targetArmy,
        attackerMoral: 1,
        defenderMoral: 1,
        attackerBonus: 1,
        defenderBonus: 1,
        attackerBoosted: false,
        weather,
      });
      const waiResult = runWai(weather);

      expect(moralFactor('moyen')).toBe(1);
      expect(waiResult.simulation.weather).toBe(weather);
      expect(waiResult.simulation.attacker_attack).toBeCloseTo(publicResult.attack, 10);
      expect(waiResult.simulation.defender_defense).toBeCloseTo(publicResult.defense, 10);
      expect(waiResult.simulation.ratio).toBeCloseTo(publicResult.ratio, 10);
      expect(waiResult.simulation.attacker_loss_rate).toBeCloseTo(
        calculateLossRate(publicResult.defense / publicResult.attack),
        12,
      );
      expect(waiResult.simulation.defender_loss_rate).toBeCloseTo(
        calculateLossRate(publicResult.attack / publicResult.defense),
        12,
      );
    }
  });
});

describe('catalogue de non-régression du moteur courant', () => {
  it('valide le schéma et les deux issues avec waar-sim et le Lab', () => {
    validateCatalogs(engineCatalog, scenarioCatalog);
    const average = (values) => values.reduce((total, value) => total + value, 0) / values.length;

    for (const scenario of scenarioCatalog.scenarios) {
      const rows = Array.from({ length: scenario.iterations }, (_, index) => simulateCombat({
        attacker: scenario.attacker,
        defender: scenario.defender,
        attackerMoral: 1,
        attackerBonus: 1,
        attackerBoosted: false,
        weather: scenario.weather,
      }, `${scenario.seed}:${index}`));
      const publicActual = {
        winnerRate: average(rows.map((row) => Number(row.winner === 'a'))),
        ratio: rows[0].ratio,
        meanAttackerLosses: average(rows.map((row) => totalUnits(row.attackerLosses))),
        meanDefenderLosses: average(rows.map((row) => totalUnits(row.defenderLosses))),
        meanAttackerCost: average(rows.map((row) => row.attackerInfirmaryCost)),
        meanDefenderCost: average(rows.map((row) => row.defenderInfirmaryCost)),
        sampleAttackerLosses: rows[0].attackerLosses,
        sampleDefenderLosses: rows[0].defenderLosses,
      };
      const labResult = simulate(scenario.attacker, scenario.defender, inferredPreset, scenario.iterations, scenario.seed);
      const labActual = {
        winnerRate: labResult.wins,
        ratio: labResult.ratio,
        meanAttackerLosses: labResult.meanA,
        meanDefenderLosses: labResult.meanB,
        meanAttackerCost: labResult.costA,
        meanDefenderCost: labResult.costB,
        sampleAttackerLosses: labResult.sampleA,
        sampleDefenderLosses: labResult.sampleB,
      };

      for (const [engine, actual] of [['public-current', publicActual], ['lab-current', labActual]]) {
        const expected = scenario.expected[engine];
        for (const key of ['winnerRate', 'ratio', 'meanAttackerLosses', 'meanDefenderLosses', 'meanAttackerCost', 'meanDefenderCost']) {
          expect(actual[key]).toBeCloseTo(expected[key], 12);
        }
        expect(actual.sampleAttackerLosses).toEqual(expected.sampleAttackerLosses);
        expect(actual.sampleDefenderLosses).toEqual(expected.sampleDefenderLosses);
      }
    }
  });
});
