import { CURRENT_MODEL, DEFAULT_STATS, UNIT_TYPES, WEATHER, type Army, type CombatInput, type ModelConfig, type SimulationResult, type UnitType } from './model';

export const emptyArmy = (): Army => ({ soldier: 0, lancer: 0, archer: 0, knight: 0 });
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));
const safeInteger = (value: number) => Math.max(0, Math.floor(Number(value) || 0));
export const totalUnits = (army: Army) => UNIT_TYPES.reduce((total, type) => total + army[type], 0);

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

export function lossRates(ratio: number, config: Pick<ModelConfig, 'lossRateAtParity' | 'winnerExponent' | 'loserExponent' | 'lossCap'> = CURRENT_MODEL) {
  const gap = Math.max(ratio, 1 / Math.max(ratio, 1e-9));
  const winnerRate = clamp(config.lossRateAtParity / Math.pow(gap, config.winnerExponent), 0, config.lossCap);
  const loserRate = clamp(config.lossRateAtParity * Math.pow(gap, config.loserExponent), 0, config.lossCap);
  return ratio > 1
    ? { attackerLossRate: winnerRate, defenderLossRate: loserRate }
    : { attackerLossRate: loserRate, defenderLossRate: winnerRate };
}

export function combatPower(input: CombatInput) {
  const stats = input.stats ?? DEFAULT_STATS;
  const weather = WEATHER[input.weather] ?? WEATHER.clear;
  const factor = (type: UnitType) => weather.unit === type ? weather.factor : 1;
  const attackerAttack = UNIT_TYPES.reduce((sum, type) => sum + input.attacker[type] * stats[type].attack * factor(type), 0) * input.attackerMorale * input.attackerBonus;
  const attackerDefense = UNIT_TYPES.reduce((sum, type) => sum + input.attacker[type] * stats[type].defense * factor(type), 0) * input.attackerMorale;
  const defenderAttack = UNIT_TYPES.reduce((sum, type) => sum + input.defender[type] * stats[type].attack * factor(type), 0) * input.defenderMorale;
  const defenderDefense = UNIT_TYPES.reduce((sum, type) => sum + input.defender[type] * stats[type].defense * factor(type), 0) * input.defenderMorale * input.defenderBonus;
  return { attackerAttack, attackerDefense, defenderAttack, defenderDefense, ratio: defenderDefense > 0 ? attackerAttack / defenderDefense : Infinity };
}

export function simulateCombat(input: CombatInput, seed: string, overrides: Partial<ModelConfig> = {}): SimulationResult {
  const config: ModelConfig = { ...CURRENT_MODEL, stochastic: true, ...overrides };
  const stats = input.stats ?? DEFAULT_STATS;
  const power = combatPower(input);
  if (totalUnits(input.defender) === 0 || power.defenderDefense <= 0) {
    return { winner: 'a', ratio: Infinity, attackerLossRate: 0, defenderLossRate: 0, attackerLosses: emptyArmy(), defenderLosses: emptyArmy(), attackerInfirmaryCost: 0, defenderInfirmaryCost: 0, free: true };
  }
  const winner = power.ratio > 1 ? 'a' : 'b';
  let { attackerLossRate, defenderLossRate } = lossRates(power.ratio, config);
  if (config.stochastic) {
    const rng = createRng(hashSeed(seed));
    attackerLossRate = clamp(attackerLossRate * (1 + (rng() * 2 - 1) * config.variance), 0, config.lossCap);
    defenderLossRate = clamp(defenderLossRate * (1 + (rng() * 2 - 1) * config.variance), 0, config.lossCap);
  }
  const losses = (army: Army, rate: number): Army => Object.fromEntries(UNIT_TYPES.map(type => [type, Math.min(army[type], Math.max(0, Math.round(army[type] * rate)))])) as Army;
  const attackerLosses = losses(input.attacker, attackerLossRate);
  const defenderLosses = losses(input.defender, defenderLossRate);
  const infirmary = (army: Army) => UNIT_TYPES.reduce((sum, type) => sum + army[type] * stats[type].cost * config.infirmaryRate, 0);
  return { winner, ratio: power.ratio, attackerLossRate, defenderLossRate, attackerLosses, defenderLosses, attackerInfirmaryCost: infirmary(attackerLosses), defenderInfirmaryCost: infirmary(defenderLosses), free: false };
}

export function runMonteCarlo(input: CombatInput, seed: string, iterations: number, overrides: Partial<ModelConfig> = {}) {
  const count = clamp(safeInteger(iterations), 100, 20_000);
  const results = Array.from({ length: count }, (_, index) => simulateCombat(input, `${seed}#${index}`, overrides));
  return { count, results };
}
