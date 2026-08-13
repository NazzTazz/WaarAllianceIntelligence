export const UNIT_TYPES = ['soldier', 'lancer', 'archer', 'knight'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];
export type Army = Record<UnitType, number>;
export type WeatherId = 'clear' | 'cold' | 'blizzard' | 'heat' | 'sunny' | 'cloudy' | 'storm' | 'wind' | 'rain' | 'downpour' | 'thunderstorm';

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
  cold: { label: 'Froid mordant', emoji: '🧊', unit: 'soldier', factor: 0.75 },
  blizzard: { label: 'Blizzard', emoji: '❄️', unit: 'soldier', factor: 0.875 },
  heat: { label: 'Canicule', emoji: '🔥', unit: 'lancer', factor: 0.75 },
  sunny: { label: 'Ensoleillé', emoji: '🌞', unit: 'lancer', factor: 0.875 },
  cloudy: { label: 'Nuageux', emoji: '🌤️', unit: 'archer', factor: 1 },
  storm: { label: 'Tempête', emoji: '🌪️', unit: 'archer', factor: 0.75 },
  wind: { label: 'Vents violents', emoji: '🌬️', unit: 'archer', factor: 0.875 },
  rain: { label: 'Pluies éparses', emoji: '🌦️', unit: 'knight', factor: 1 },
  downpour: { label: 'Pluies diluviennes', emoji: '🌧️', unit: 'knight', factor: 0.875 },
  thunderstorm: { label: 'Orages', emoji: '⛈️', unit: 'knight', factor: 0.75 },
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
  /** Optional score supplied by Waar for a snapshot observed at referenceWeather. */
  attackerPowerOverride?: number;
  defenderPowerOverride?: number;
  referenceWeather?: WeatherId;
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
