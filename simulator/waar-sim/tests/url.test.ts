import { describe, expect, it } from 'vitest';
import { parseSimulatorQuery } from '../src/url';

describe('WAI simulator URL contract 1.0.0', () => {
  it('hydrates every recognized field and report-derived metadata', () => {
    const parsed = parseSimulatorQuery('?auto=1&target=Citadelle&report=42&a-soldier=12&a-lancer=3&a-archer=4&a-knight=5&b-soldier=20&b-lancer=6&b-archer=7&b-knight=8&a-morale=1.2&b-morale=1.1&a-bonus=1.05&b-bonus=1.08&a-boost=1&b-boost=1&a-barracks-level=9&b-npc=1&b-population=3001&weather=wind');
    expect(parsed).toMatchObject({
      auto: true, target: 'Citadelle', report: 42,
      attacker: { soldier: 12, lancer: 3, archer: 4, knight: 5 },
      defender: { soldier: 20, lancer: 6, archer: 7, knight: 8 },
      attackerMorale: 1.2, defenderMorale: 1.1, attackerBonus: 1.05, defenderBonus: 1.08,
      attackerBoosted: true, defenderBoosted: true,
      attackerBarracksLevel: 9, defenderNpc: true, defenderPopulation: 3001, weather: 'wind',
    });
  });

  it('ignores unknown fields, invalid weather, and removed forecast', () => {
    const parsed = parseSimulatorQuery('?unknown=value&weather=tornado&forecast=%5B%7B%22weather%22%3A%22sunny%22%7D%5D');
    expect(parsed.weather).toBeUndefined();
    expect(parsed).not.toHaveProperty('forecast');
    expect(parsed.attacker).toEqual({});
    expect(parsed).not.toHaveProperty('attackerPower');
    expect(parsed).not.toHaveProperty('defenderPower');
  });

  it('sanitizes armies and rejects non-positive multipliers', () => {
    const parsed = parseSimulatorQuery('?a-soldier=-3&b-knight=5.9&a-morale=0&b-bonus=nope&report=0');
    expect(parsed.attacker.soldier).toBe(0);
    expect(parsed.defender.knight).toBe(5);
    expect(parsed.attackerMorale).toBeUndefined();
    expect(parsed.defenderBonus).toBeUndefined();
    expect(parsed.report).toBeUndefined();
  });
});
