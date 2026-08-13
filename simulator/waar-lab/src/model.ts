import type { Army, AttackPower, EngineConfig, IterationResult, SimulationResult } from "./types";
import { UNIT_KEYS } from "./types";

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export const armySize = (army: Army) => UNIT_KEYS.reduce((total, unit) => total + army[unit], 0);

export const createSeededRandom = (seed: string): (() => number) => {
  let state = 0x811c9dc5;
  for (const character of seed) {
    state ^= character.charCodeAt(0);
    state = Math.imul(state, 0x01000193);
  }
  state >>>= 0;
  return () => {
    state |= 0;
    let value = Math.imul((state = (state + 0x6d2b79f5) | 0) ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
};

const binomial = (count: number, probability: number, random: () => number) => {
  if (count <= 0 || probability <= 0) return 0;
  if (count < 120) {
    let hits = 0;
    for (let index = 0; index < count; index += 1) if (random() < probability) hits += 1;
    return hits;
  }
  const mean = count * probability;
  const deviation = Math.sqrt(count * probability * (1 - probability));
  const normal = Math.sqrt(-2 * Math.log(Math.max(random(), 1e-9))) * Math.cos(2 * Math.PI * random());
  return clamp(Math.round(mean + normal * deviation), 0, count);
};

export function attackPower(attacker: Army, defender: Army, config: EngineConfig, random?: () => number): AttackPower {
  const defenderCount = Math.max(armySize(defender), 1);
  let base = 0;
  let extra = 0;

  for (const attackingUnit of UNIT_KEYS) {
    for (const defendingUnit of UNIT_KEYS) {
      const share = defender[defendingUnit] / defenderCount;
      const engaged = attacker[attackingUnit] * share;
      const weightedAttack = config.units[attackingUnit].attack * config.counter[attackingUnit][defendingUnit];
      base += engaged * weightedAttack;
      const probability = clamp(config.extraBall[attackingUnit][defendingUnit] / 100, 0, 1);
      const triggers = random ? binomial(Math.round(engaged), probability, random) : engaged * probability;
      extra += triggers * weightedAttack * (config.extraBallPower / 100);
    }
  }

  return {
    base: base * config.attackerFactor,
    extra: extra * config.attackerFactor,
    total: (base + extra) * config.attackerFactor,
  };
}

export function defensePower(defender: Army, config: EngineConfig) {
  return UNIT_KEYS.reduce((total, unit) => total + defender[unit] * config.units[unit].defense, 0) * config.defenderFactor;
}

export function allocateLosses(army: Army, lossCount: number, config: EngineConfig): Army {
  const weighted = UNIT_KEYS.map((unit) => army[unit] * config.units[unit].exposure);
  const totalWeight = Math.max(weighted.reduce((sum, value) => sum + value, 0), 1);
  const exact = UNIT_KEYS.map((unit, index) => Math.min(army[unit], (lossCount * weighted[index]) / totalWeight));
  const losses = Object.fromEntries(UNIT_KEYS.map((unit, index) => [unit, Math.floor(exact[index])])) as Army;
  let remainder = Math.max(0, lossCount - armySize(losses));

  [...UNIT_KEYS]
    .sort((left, right) => exact[UNIT_KEYS.indexOf(right)] % 1 - (exact[UNIT_KEYS.indexOf(left)] % 1))
    .forEach((unit) => {
      if (remainder > 0 && losses[unit] < army[unit]) {
        losses[unit] += 1;
        remainder -= 1;
      }
    });
  return losses;
}

const replacementCost = (losses: Army, config: EngineConfig) =>
  UNIT_KEYS.reduce((total, unit) => total + losses[unit] * config.units[unit].cost, 0);

export function currentLossRate(powerRatio: number): number {
  const raw = powerRatio <= 1
    ? powerRatio * 0.022
    : -1 / (powerRatio + 7) + 0.022 + 1 / 8;
  return Math.min(raw, 0.07) / 1.7;
}

function currentUnitLosses(army: Army, rate: number, random: () => number): Army {
  return Object.fromEntries(UNIT_KEYS.map((unit) => {
    const exact = army[unit] * rate;
    const scaled = exact * 1000;
    const lower = Math.floor(scaled);
    const upper = Math.ceil(scaled);
    const draw = lower + Math.floor(random() * (upper - lower + 1));
    const rounded = draw < scaled ? Math.ceil(exact) : Math.floor(exact);
    return [unit, clamp(rounded, 0, army[unit])];
  })) as Army;
}

export function simulateIteration(
  attacker: Army,
  defender: Army,
  config: EngineConfig,
  seed: string,
  iteration: number,
): IterationResult {
  const random = createSeededRandom(`${seed}:${iteration}`);
  const attack = attackPower(attacker, defender, config, random);
  const defense = Math.max(defensePower(defender, config), 1e-9);
  const ratio = attack.total / defense;
  const winProbability = config.logisticOutcome
    ? 1 / (1 + Math.exp(-config.logisticSteepness * Math.log(Math.max(ratio, 1e-9))))
    : Number(ratio > 1);
  const win = random() < winProbability;
  if (config.lossModel === "symfony-current") {
    const attackerRate = currentLossRate(defense / Math.max(attack.total, 1e-9));
    const defenderRate = currentLossRate(attack.total / defense);
    const lossA = currentUnitLosses(attacker, attackerRate, random);
    const lossB = currentUnitLosses(defender, defenderRate, random);
    const infirmaryCostShare = config.infirmary / 100;
    return {
      win,
      winProbability,
      ratio,
      attack,
      defense,
      lossA,
      lossB,
      costA: Math.trunc(replacementCost(lossA, config) * infirmaryCostShare),
      costB: Math.trunc(replacementCost(lossB, config) * infirmaryCostShare),
    };
  }
  const varianceA = 1 + (2 * random() - 1) * (config.variance / 100);
  const varianceB = 1 + (2 * random() - 1) * (config.variance / 100);
  const gap = Math.max(ratio, 1 / Math.max(ratio, 1e-9));
  const winnerRate = clamp(
    (config.parityLoss / 100 / Math.pow(gap, config.winnerExponent)) * varianceA,
    0,
    config.lossCap / 100,
  );
  const loserRate = clamp(
    (config.parityLoss / 100) * Math.pow(gap, config.loserExponent) * varianceB,
    0,
    config.lossCap / 100,
  );
  const attackerRate = win ? winnerRate : loserRate;
  const defenderRate = win ? loserRate : winnerRate;
  const lossA = allocateLosses(attacker, Math.round(armySize(attacker) * attackerRate), config);
  const lossB = allocateLosses(defender, Math.round(armySize(defender) * defenderRate), config);
  const recoveredShare = 1 - config.infirmary / 100;

  return {
    win,
    winProbability,
    ratio,
    attack,
    defense,
    lossA,
    lossB,
    costA: replacementCost(lossA, config) * recoveredShare,
    costB: replacementCost(lossB, config) * recoveredShare,
  };
}

export function simulate(
  attacker: Army,
  defender: Army,
  config: EngineConfig,
  iterations: number,
  seed: string,
): SimulationResult {
  const count = clamp(Math.floor(iterations), 1, 10_000);
  const results = Array.from({ length: count }, (_, index) => simulateIteration(attacker, defender, config, seed, index));
  const average = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;
  const percentile = (values: number[], fraction: number) =>
    [...values].sort((left, right) => left - right)[Math.floor((values.length - 1) * fraction)];
  const lossesA = results.map((result) => armySize(result.lossA));
  const lossesB = results.map((result) => armySize(result.lossB));

  return {
    wins: average(results.map((result) => Number(result.win))),
    meanA: average(lossesA),
    meanB: average(lossesB),
    p90A: percentile(lossesA, 0.9),
    p90B: percentile(lossesB, 0.9),
    costA: average(results.map((result) => result.costA)),
    costB: average(results.map((result) => result.costB)),
    ratio: average(results.map((result) => result.ratio)),
    attack: average(results.map((result) => result.attack.total)),
    extra: average(results.map((result) => result.attack.extra)),
    defense: results[0].defense,
    sampleA: results[0].lossA,
    sampleB: results[0].lossB,
  };
}

export function normalizeConfig(input: unknown): EngineConfig {
  if (!input || typeof input !== "object") throw new Error("Configuration invalide");
  const candidate = structuredClone(input) as EngineConfig & { lossExponent?: number };
  if (candidate.lossModel == null) candidate.lossModel = "power";
  if (candidate.winnerExponent == null) candidate.winnerExponent = candidate.lossExponent ?? 1;
  if (candidate.loserExponent == null) candidate.loserExponent = candidate.lossExponent ?? 1;
  delete candidate.lossExponent;
  if (!candidate.name || !candidate.units || !candidate.counter || !candidate.extraBall) {
    throw new Error("Configuration incomplète");
  }
  return candidate;
}
