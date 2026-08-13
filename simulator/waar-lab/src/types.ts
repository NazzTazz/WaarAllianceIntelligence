export const UNIT_KEYS = ["soldier", "lancer", "archer", "knight"] as const;

export type UnitKey = (typeof UNIT_KEYS)[number];
export type Army = Record<UnitKey, number>;
export type Matrix = Record<UnitKey, Record<UnitKey, number>>;

export interface UnitStats {
  name: string;
  attack: number;
  defense: number;
  cost: number;
  exposure: number;
}

export interface EngineConfig {
  name: string;
  lossModel: "power" | "symfony-current";
  units: Record<UnitKey, UnitStats>;
  counter: Matrix;
  extraBall: Matrix;
  attackerFactor: number;
  defenderFactor: number;
  parityLoss: number;
  winnerExponent: number;
  loserExponent: number;
  lossCap: number;
  variance: number;
  infirmary: number;
  extraBallPower: number;
  logisticOutcome: boolean;
  logisticSteepness: number;
}

export interface AttackPower {
  base: number;
  extra: number;
  total: number;
}

export interface IterationResult {
  win: boolean;
  winProbability: number;
  ratio: number;
  attack: AttackPower;
  defense: number;
  lossA: Army;
  lossB: Army;
  costA: number;
  costB: number;
}

export interface SimulationResult {
  wins: number;
  meanA: number;
  meanB: number;
  p90A: number;
  p90B: number;
  costA: number;
  costB: number;
  ratio: number;
  attack: number;
  extra: number;
  defense: number;
  sampleA: Army;
  sampleB: Army;
}
