export const UNIT_TYPES = ['soldier', 'lancer', 'archer', 'knight'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];
export type Army = Record<UnitType, number>;
export type WeatherId = 'clear' | 'cloudy' | 'sunny' | 'rain' | 'downpour' | 'wind' | 'blizzard';

export const LABELS: Record<UnitType, string> = {
  soldier: 'Soldat',
  lancer: 'Lancier',
  archer: 'Archer',
  knight: 'Chevalier',
};

export const DEFAULT_STATS: Record<UnitType, { attack: number; defense: number; cost: number }> = {
  soldier: { attack: 6, defense: 6, cost: 10 },
  lancer: { attack: 20, defense: 50, cost: 70 },
  archer: { attack: 60, defense: 10, cost: 70 },
  knight: { attack: 350, defense: 250, cost: 550 },
};

export const WEATHER: Record<WeatherId, { label: string; emoji: string; unit: UnitType | null; factor: number }> = {
  clear: { label: 'Beau temps', emoji: '☀️', unit: null, factor: 1 },
  cloudy: { label: 'Nuageux', emoji: '🌤️', unit: null, factor: 1 },
  sunny: { label: 'Ensoleillé', emoji: '🌞', unit: 'lancer', factor: 0.65 },
  rain: { label: 'Pluies éparses', emoji: '🌦️', unit: 'knight', factor: 0.8 },
  downpour: { label: 'Pluies diluviennes', emoji: '🌧️', unit: 'knight', factor: 0.55 },
  wind: { label: 'Vents violents', emoji: '🌬️', unit: 'archer', factor: 0.55 },
  blizzard: { label: 'Blizzard', emoji: '❄️', unit: 'soldier', factor: 0.55 },
};

export const ENGINE = Object.freeze({
  attackMoralEvent: 3,
  defenseMoralEvent: 2,
  defenderLossMultiplier: 3,
  infirmaryCostFactor: 0.9,
  simulationsPerWeather: 500,
});

export interface CombatInput {
  attacker: Army;
  defender: Army;
  attackerMoral: number;
  attackerBonus: number;
  attackerBoosted: boolean;
  weather: WeatherId;
}

export interface SimulationResult {
  winner: 'a' | 'b';
  ratio: number;
  attackerAttack: number;
  defenderDefense: number;
  attackerLossRate: number;
  defenderLossRate: number;
  attackerLosses: Army;
  defenderLosses: Army;
  attackerInfirmaryCost: number;
  defenderInfirmaryCost: number;
  weather: WeatherId;
  free: boolean;
}
