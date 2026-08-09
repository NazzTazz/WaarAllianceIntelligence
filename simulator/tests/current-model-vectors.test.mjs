import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const vectors = JSON.parse(
  await readFile(new URL("../vectors/current-model-v1.json", import.meta.url), "utf8"),
);

function lossRatesForRatio(ratio) {
  assert.ok(ratio > 0, "ratio must be positive");
  const { lossRateAtParity: k, winnerExponent, loserExponent, lossCap } = vectors.model;
  const gap = Math.max(ratio, 1 / ratio);
  const winner = Math.min(lossCap, k / gap ** winnerExponent);
  const loser = Math.min(lossCap, k * gap ** loserExponent);
  if (ratio > 1) return { attackerLossRate: winner, defenderLossRate: loser };
  if (ratio < 1) return { attackerLossRate: loser, defenderLossRate: winner };
  return { attackerLossRate: k, defenderLossRate: k };
}

for (const vector of vectors.cases) {
  test(vector.id, () => {
    const actual = lossRatesForRatio(vector.ratio);
    assert.ok(Math.abs(actual.attackerLossRate - vector.attackerLossRate) <= 1e-15);
    assert.ok(Math.abs(actual.defenderLossRate - vector.defenderLossRate) <= 1e-15);
  });
}

test("reciprocal ratios exchange camps", () => {
  const win = lossRatesForRatio(1.4);
  const loss = lossRatesForRatio(1 / 1.4);
  assert.deepEqual(win, {
    attackerLossRate: loss.defenderLossRate,
    defenderLossRate: loss.attackerLossRate,
  });
});
