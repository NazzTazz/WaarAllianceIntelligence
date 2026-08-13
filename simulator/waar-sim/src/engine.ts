import { DEFAULT_STATS, ENGINE, WEATHER, UNIT_TYPES, type Army, type CombatInput, type SimulationResult, type UnitType, type WeatherId } from './model';

export const emptyArmy = (): Army => ({ soldier: 0, lancer: 0, archer: 0, knight: 0 });
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const safeInteger = (value: number) => Math.max(0, Math.floor(Number(value) || 0));
export const totalUnits = (army: Army) => UNIT_TYPES.reduce((sum, type) => sum + army[type], 0);

export function npcComposition(population: number): Army {
  const total = safeInteger(population);
  const shares: Record<UnitType, number> = { soldier: 0.6, lancer: 0.3, archer: 0, knight: 0.1 };
  const exact = UNIT_TYPES.map((type, index) => ({ type, index, value: total * shares[type] }));
  const composition = emptyArmy();
  for (const item of exact) composition[item.type] = Math.floor(item.value);
  let remainder = total - totalUnits(composition);
  for (const item of [...exact].sort((a, b) => (b.value % 1) - (a.value % 1) || a.index - b.index)) {
    if (remainder-- <= 0) break;
    composition[item.type] += 1;
  }
  return composition;
}

export function hashSeed(seed: string): number {
  let hash = 2166136261 >>> 0;
  for (const character of String(seed)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const weatherFactor = (weather: WeatherId, type: UnitType) => {
  const selected = WEATHER[weather] ?? WEATHER.clear;
  return selected.unit === type ? selected.factor : 1;
};

function rawCombatPower(input: CombatInput, weather: WeatherId) {
  const defenderMoral = input.defenderMoral ?? 1;
  const defenderBoost = input.defenderBoosted ? 2 : 1;
  const attack = Math.trunc(UNIT_TYPES.reduce((sum, type) =>
    sum + input.attacker[type] * DEFAULT_STATS[type].attack * weatherFactor(weather, type), 0)
    * input.attackerMoral * ENGINE.attackMoralEvent * input.attackerBonus * (input.attackerBoosted ? 2 : 1));
  const defense = Math.trunc(UNIT_TYPES.reduce((sum, type) =>
    sum + input.defender[type] * DEFAULT_STATS[type].defense * weatherFactor(weather, type), 0)
    * defenderMoral * ENGINE.defenseMoralEvent * defenderBoost);
  return { attack, defense };
}

export function combatPowers(input: CombatInput) {
  const raw = rawCombatPower(input, input.weather);
  const attackerDefense = UNIT_TYPES.reduce((sum, type) =>
    sum + input.attacker[type] * DEFAULT_STATS[type].defense * weatherFactor(input.weather, type), 0)
    * input.attackerMoral * ENGINE.defenseMoralEvent * (input.attackerBoosted ? 2 : 1);
  const defenderAttack = UNIT_TYPES.reduce((sum, type) =>
    sum + input.defender[type] * DEFAULT_STATS[type].attack * weatherFactor(input.weather, type), 0)
    * (input.defenderMoral ?? 1) * ENGINE.attackMoralEvent * (input.defenderBonus ?? 1)
    * (input.defenderBoosted ? 2 : 1);
  return {
    attackerAttack: raw.attack,
    attackerDefense,
    defenderAttack,
    defenderDefense: raw.defense,
    ratio: raw.defense > 0 ? raw.attack / raw.defense : Infinity,
  };
}

export function combatPower(input: CombatInput) {
  const powers = combatPowers(input);
  return { attack: powers.attackerAttack, defense: powers.defenderDefense, ratio: powers.ratio };
}

export function calculateLossRate(ratio: number): number {
  const value = ratio <= 1
    ? ratio * 0.022
    : -1 / (ratio + 7) + 0.022 + 1 / 8;
  return Math.min(value, 0.07) / 1.7;
}

function roundedUnitLoss(value: number, rng: () => number): number {
  const scaled = value * 1000;
  const lower = Math.floor(scaled);
  const upper = Math.ceil(scaled);
  const draw = lower + Math.floor(rng() * (upper - lower + 1));
  return draw < scaled ? Math.ceil(value) : Math.floor(value);
}

function lossesFor(army: Army, rate: number, rng: () => number, defender: boolean): Army {
  return Object.fromEntries(UNIT_TYPES.map(type => {
    const rounded = Math.max(0, roundedUnitLoss(army[type] * rate, rng));
    const multiplied = defender ? rounded * ENGINE.defenderLossMultiplier : rounded;
    return [type, Math.min(army[type], multiplied)];
  })) as Army;
}

const armyCost = (army: Army) => UNIT_TYPES.reduce((sum, type) => sum + army[type] * DEFAULT_STATS[type].cost, 0);

export function simulateCombat(input: CombatInput, seed: string): SimulationResult {
  const power = combatPower(input);
  if (totalUnits(input.defender) === 0 || power.defense <= 0) {
    return {
      winner: 'a', ratio: Infinity, attackerAttack: power.attack, defenderDefense: power.defense,
      attackerLossRate: 0, defenderLossRate: 0, attackerLosses: emptyArmy(), defenderLosses: emptyArmy(),
      attackerInfirmaryCost: 0, defenderInfirmaryCost: 0, weather: input.weather, free: true,
    };
  }
  const rng = createRng(hashSeed(seed));
  const attackerRate = calculateLossRate(power.defense / Math.max(power.attack, 1e-9));
  const defenderRate = calculateLossRate(power.attack / Math.max(power.defense, 1e-9));
  const attackerLosses = lossesFor(input.attacker, attackerRate, rng, false);
  const defenderLosses = lossesFor(input.defender, defenderRate, rng, true);
  return {
    winner: power.attack > power.defense ? 'a' : 'b',
    ratio: power.ratio,
    attackerAttack: power.attack,
    defenderDefense: power.defense,
    attackerLossRate: attackerRate,
    defenderLossRate: defenderRate,
    attackerLosses,
    defenderLosses,
    attackerInfirmaryCost: Math.trunc(armyCost(attackerLosses) / ENGINE.infirmaryDiscountDivisor),
    defenderInfirmaryCost: Math.trunc(armyCost(defenderLosses) / ENGINE.infirmaryDiscountDivisor),
    weather: input.weather,
    free: false,
  };
}

export function runWeatherMonteCarlo(input: Omit<CombatInput, 'weather'>, seed: string) {
  const rows: SimulationResult[] = [];
  for (const weather of Object.keys(WEATHER) as WeatherId[]) {
    for (let index = 0; index < ENGINE.simulationsPerWeather; index++) {
      rows.push(simulateCombat({ ...input, weather }, `${seed}:${weather}:${index}`));
    }
  }
  return rows;
}
