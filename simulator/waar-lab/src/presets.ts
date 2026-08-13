import type { Army, EngineConfig, Matrix } from "./types";
import { UNIT_KEYS } from "./types";

export const zeroMatrix = (): Matrix =>
  Object.fromEntries(
    UNIT_KEYS.map((row) => [row, Object.fromEntries(UNIT_KEYS.map((column) => [column, 0]))]),
  ) as Matrix;

export const neutralMatrix = (): Matrix =>
  Object.fromEntries(
    UNIT_KEYS.map((row) => [row, Object.fromEntries(UNIT_KEYS.map((column) => [column, 1]))]),
  ) as Matrix;

export const inferredPreset: EngineConfig = {
  name: "Moteur actuel Symfony",
  lossModel: "symfony-current",
  units: {
    soldier: { name: "Soldat", attack: 6, defense: 6, cost: 10, exposure: 1 },
    lancer: { name: "Lancier", attack: 20, defense: 50, cost: 70, exposure: 1 },
    archer: { name: "Archer", attack: 60, defense: 10, cost: 70, exposure: 1 },
    knight: { name: "Chevalier", attack: 350, defense: 250, cost: 550, exposure: 1 },
  },
  counter: neutralMatrix(),
  extraBall: zeroMatrix(),
  attackerFactor: 1,
  defenderFactor: 1,
  parityLoss: 1.2941176470588236,
  winnerExponent: 1,
  loserExponent: 1,
  lossCap: 4.117647058823529,
  variance: 0,
  infirmary: 100 / 1.1,
  extraBallPower: 100,
  logisticOutcome: false,
  logisticSteepness: 12,
};

export const tacticalPreset: EngineConfig = {
  ...structuredClone(inferredPreset),
  name: "Prototype tactique V2",
  lossModel: "power",
  counter: {
    soldier: { soldier: 1, lancer: 0.85, archer: 1.18, knight: 0.72 },
    lancer: { soldier: 1.12, lancer: 1, archer: 0.78, knight: 1.35 },
    archer: { soldier: 1.28, lancer: 1.16, archer: 1, knight: 0.82 },
    knight: { soldier: 1.38, lancer: 0.78, archer: 1.32, knight: 1 },
  },
  extraBall: {
    soldier: { soldier: 0, lancer: 0, archer: 4, knight: 0 },
    lancer: { soldier: 0, lancer: 0, archer: 0, knight: 12 },
    archer: { soldier: 8, lancer: 5, archer: 0, knight: 0 },
    knight: { soldier: 10, lancer: 0, archer: 8, knight: 0 },
  },
  winnerExponent: 1.6,
  loserExponent: 1.6,
  logisticOutcome: true,
  logisticSteepness: 18,
  variance: 4,
};

export const presets = {
  inferred: inferredPreset,
  neutral: {
    ...structuredClone(inferredPreset),
    name: "Bac à sable neutre",
    lossModel: "power",
    attackerFactor: 1,
    defenderFactor: 1,
    winnerExponent: 1,
    loserExponent: 1,
  },
  tactical: tacticalPreset,
} satisfies Record<string, EngineConfig>;

export const initialAttacker: Army = { soldier: 3157, lancer: 760, archer: 2145, knight: 54 };
export const initialDefender: Army = { soldier: 2931, lancer: 1465, archer: 0, knight: 463 };
