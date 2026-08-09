import { describe, expect, it } from "vitest";
import vectors from "../../vectors/current-model-v1.json";
import { attackPower, defensePower, normalizeConfig, simulate } from "../src/model";
import { inferredPreset, initialAttacker, initialDefender, tacticalPreset } from "../src/presets";

describe("preset moteur actuel inféré", () => {
  it("reprend les constantes canoniques", () => {
    expect(inferredPreset.parityLoss / 100).toBe(vectors.model.lossRateAtParity);
    expect(inferredPreset.winnerExponent).toBe(vectors.model.winnerExponent);
    expect(inferredPreset.loserExponent).toBe(vectors.model.loserExponent);
    expect(inferredPreset.lossCap / 100).toBe(vectors.model.lossCap);
  });

  it.each(vectors.cases)("reproduit le vecteur $id", ({ ratio, attackerLossRate, defenderLossRate }) => {
    const gap = Math.max(ratio, 1 / ratio);
    const attackerWins = ratio > 1;
    const winner = vectors.model.lossRateAtParity / gap ** vectors.model.winnerExponent;
    const loser = Math.min(vectors.model.lossCap, vectors.model.lossRateAtParity * gap ** vectors.model.loserExponent);
    expect(attackerWins ? winner : loser).toBeCloseTo(attackerLossRate, 12);
    expect(attackerWins ? loser : winner).toBeCloseTo(defenderLossRate, 12);
  });
});

describe("simulation reproductible", () => {
  it("rejoue exactement une même série", () => {
    const first = simulate(initialAttacker, initialDefender, tacticalPreset, 250, "WAAR-LAB-001");
    const second = simulate(initialAttacker, initialDefender, tacticalPreset, 250, "WAAR-LAB-001");
    expect(second).toEqual(first);
  });

  it("conserve les puissances attendues du preset legacy", () => {
    expect(attackPower(initialAttacker, initialDefender, inferredPreset).total).toBeCloseTo(227177.5, 6);
    expect(defensePower(initialDefender, inferredPreset)).toBeCloseTo(185927.4, 6);
  });
});

describe("migration des anciens exports", () => {
  it("convertit l'exposant unique sans le conserver", () => {
    const legacy = { ...structuredClone(inferredPreset), lossExponent: 3 } as unknown as Record<string, unknown>;
    delete legacy.winnerExponent;
    delete legacy.loserExponent;
    const migrated = normalizeConfig(legacy);
    expect(migrated.winnerExponent).toBe(3);
    expect(migrated.loserExponent).toBe(3);
    expect("lossExponent" in migrated).toBe(false);
  });
});
