import { describe, expect, it } from "vitest";
import vectors from "../../vectors/current-model-v1.json";
import { attackPower, currentLossRate, defensePower, normalizeConfig, simulate } from "../src/model";
import { inferredPreset, initialAttacker, initialDefender, tacticalPreset } from "../src/presets";

describe("preset moteur actuel Symfony", () => {
  it("reprend les constantes canoniques", () => {
    expect(inferredPreset.parityLoss / 100).toBe(vectors.model.lossRateAtParity);
    expect(inferredPreset.lossModel).toBe("symfony-current");
    expect(inferredPreset.lossCap / 100).toBeCloseTo(vectors.model.lossCap, 15);
  });

  it.each(vectors.cases)("reproduit le vecteur $id", ({ ratio, attackerLossRate, defenderLossRate }) => {
    expect(currentLossRate(1 / ratio)).toBeCloseTo(attackerLossRate, 12);
    expect(currentLossRate(ratio)).toBeCloseTo(defenderLossRate, 12);
  });
});

describe("simulation reproductible", () => {
  it("rejoue exactement une même série", () => {
    const first = simulate(initialAttacker, initialDefender, tacticalPreset, 250, "WAAR-LAB-001");
    const second = simulate(initialAttacker, initialDefender, tacticalPreset, 250, "WAAR-LAB-001");
    expect(second).toEqual(first);
  });

  it("conserve les puissances unitaires du moteur Symfony", () => {
    expect(attackPower(initialAttacker, initialDefender, inferredPreset).total).toBeCloseTo(181742, 6);
    expect(defensePower(initialDefender, inferredPreset)).toBeCloseTo(206586, 6);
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
