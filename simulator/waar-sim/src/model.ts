export const UNIT_TYPES = ['soldier', 'lancer', 'archer', 'knight'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];
export type Army = Record<UnitType, number>;
export type UnitStats = Record<UnitType, { attack: number; defense: number; cost: number }>;
export type WeatherId = 'clear' | 'cloudy' | 'sunny' | 'rain' | 'downpour' | 'wind' | 'blizzard';

export const DEFAULT_STATS: UnitStats = {
  soldier: { attack: 6, defense: 6, cost: 10 },
  lancer: { attack: 20, defense: 50, cost: 70 },
  archer: { attack: 60, defense: 10, cost: 70 },
  knight: { attack: 350, defense: 250, cost: 550 },
};

export const WEATHER: Record<WeatherId, { label: string; unit: UnitType | null; factor: number }> = {
  clear: { label: 'Beau temps', unit: null, factor: 1 },
  cloudy: { label: 'Nuageux', unit: null, factor: 1 },
  sunny: { label: 'Ensoleillé', unit: 'lancer', factor: 0.65 },
  rain: { label: 'Pluies éparses', unit: 'knight', factor: 0.8 },
  downpour: { label: 'Pluies diluviennes', unit: 'knight', factor: 0.55 },
  wind: { label: 'Vents violents', unit: 'archer', factor: 0.55 },
  blizzard: { label: 'Blizzard', unit: 'soldier', factor: 0.55 },
};

export const CURRENT_MODEL = Object.freeze({
  lossRateAtParity: 0.01246,
  winnerExponent: 1.25,
  loserExponent: 0.9,
  lossCap: 0.15,
  variance: 0.07,
  infirmaryRate: 0.9,
});

export interface CombatInput {
  attacker: Army;
  defender: Army;
  attackerMorale: number;
  defenderMorale: number;
  attackerBonus: number;
  defenderBonus: number;
  weather: WeatherId;
  stats?: UnitStats;
}

export interface ModelConfig {
  lossRateAtParity: number;
  winnerExponent: number;
  loserExponent: number;
  lossCap: number;
  variance: number;
  infirmaryRate: number;
  stochastic: boolean;
}

export interface SimulationResult {
  winner: 'a' | 'b';
  ratio: number;
  attackerLossRate: number;
  defenderLossRate: number;
  attackerLosses: Army;
  defenderLosses: Army;
  attackerInfirmaryCost: number;
  defenderInfirmaryCost: number;
  free: boolean;
}
