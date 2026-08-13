import { WEATHER, type Army, type WeatherId } from './model';

export interface HydratedQuery {
  auto: boolean;
  target?: string;
  report?: number;
  attacker: Partial<Army>;
  defender: Partial<Army>;
  attackerMorale?: number;
  defenderMorale?: number;
  attackerBonus?: number;
  defenderBonus?: number;
  attackerBarracksLevel?: number;
  attackerPower?: number;
  defenderPower?: number;
  defenderNpc: boolean;
  defenderPopulation?: number;
  weather?: WeatherId;
}

const nonNegativeInteger = (value: string | null) => value !== null && Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : undefined;
const positiveNumber = (value: string | null) => value !== null && Number(value) > 0 ? Number(value) : undefined;

export function parseSimulatorQuery(search: string): HydratedQuery {
  const query = new URLSearchParams(search);
  const army = (side: 'a' | 'b') => Object.fromEntries(['soldier', 'lancer', 'archer', 'knight'].flatMap(type => {
    const value = nonNegativeInteger(query.get(`${side}-${type}`));
    return value === undefined ? [] : [[type, value]];
  })) as Partial<Army>;
  const weather = query.get('weather');
  const report = nonNegativeInteger(query.get('report'));
  return {
    auto: query.get('auto') === '1',
    ...(query.get('target') ? { target: query.get('target')! } : {}),
    ...(report && report > 0 ? { report } : {}),
    attacker: army('a'),
    defender: army('b'),
    ...(positiveNumber(query.get('a-morale')) !== undefined ? { attackerMorale: positiveNumber(query.get('a-morale')) } : {}),
    ...(positiveNumber(query.get('b-morale')) !== undefined ? { defenderMorale: positiveNumber(query.get('b-morale')) } : {}),
    ...(positiveNumber(query.get('a-bonus')) !== undefined ? { attackerBonus: positiveNumber(query.get('a-bonus')) } : {}),
    ...(positiveNumber(query.get('b-bonus')) !== undefined ? { defenderBonus: positiveNumber(query.get('b-bonus')) } : {}),
    ...(nonNegativeInteger(query.get('a-barracks-level')) !== undefined ? { attackerBarracksLevel: nonNegativeInteger(query.get('a-barracks-level')) } : {}),
    ...(nonNegativeInteger(query.get('a-attack')) !== undefined ? { attackerPower: nonNegativeInteger(query.get('a-attack')) } : {}),
    ...(nonNegativeInteger(query.get('b-defense')) !== undefined ? { defenderPower: nonNegativeInteger(query.get('b-defense')) } : {}),
    defenderNpc: query.get('b-npc') === '1',
    ...(nonNegativeInteger(query.get('b-population')) !== undefined ? { defenderPopulation: nonNegativeInteger(query.get('b-population')) } : {}),
    ...(weather && weather in WEATHER ? { weather: weather as WeatherId } : {}),
  };
}
