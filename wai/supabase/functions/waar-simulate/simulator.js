export const UNIT_KEYS = ["soldats", "lanciers", "archers", "chevaliers"];

export const UNIT_STATS = Object.freeze({
  soldats: Object.freeze({ attack: 6, defense: 6, cost: 10 }),
  lanciers: Object.freeze({ attack: 20, defense: 50, cost: 70 }),
  archers: Object.freeze({ attack: 60, defense: 10, cost: 70 }),
  chevaliers: Object.freeze({ attack: 350, defense: 250, cost: 550 }),
});

export const MODEL = Object.freeze({
  lossRateAtParity: 0.01246,
  winnerRatioExponent: 1.25,
  loserRatioExponent: 0.90,
  maxLossRate: 0.15,
  healRate: 0.90,
  expectedLootRate: 0.125,
  gloryValue: 1500,
  safeRatio: 1.05,
  fridgeRatio: 1.25,
  nearRatio: 0.90,
});

const nonNegative = (value) => Math.max(0, Math.floor(Number(value) || 0));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const sum = (values) => values.reduce((total, value) => total + value, 0);

export function targetLosses(combat, targetId) {
  const prefix = Number(combat.attaquant_id) === Number(targetId)
    ? "pertes_attaquant_"
    : Number(combat.defenseur_id) === Number(targetId)
      ? "pertes_defenseur_"
      : null;
  if (!prefix) return null;
  return Object.fromEntries(UNIT_KEYS.map((unit) => [unit, nonNegative(combat[`${prefix}${unit}`])]));
}

export function inferComposition(population, combats, targetId, maxCombats = 5) {
  const observationsByReport = new Map();
  for (const combat of combats) {
    const losses = targetLosses(combat, targetId);
    const total = losses ? sum(UNIT_KEYS.map((unit) => losses[unit])) : 0;
    if (total <= 0) continue;
    const reportId = Number(combat.report_id);
    const prior = observationsByReport.get(reportId);
    if (!prior) {
      observationsByReport.set(reportId, {
        report_id: reportId, losses, total, observations: 1,
        source_player_ids: combat.source_player_id == null ? [] : [Number(combat.source_player_id)],
      });
    } else {
      prior.observations += 1;
      if (combat.source_player_id != null && !prior.source_player_ids.includes(Number(combat.source_player_id))) {
        prior.source_player_ids.push(Number(combat.source_player_id));
      }
      if (total > prior.total) Object.assign(prior, { losses, total });
    }
  }
  const evidence = [...observationsByReport.values()].slice(0, maxCombats);
  if (!evidence.length) return null;

  const totals = Object.fromEntries(UNIT_KEYS.map((unit) => [unit, sum(evidence.map((row) => row.losses[unit]))]));
  const sample = sum(Object.values(totals));
  const rawShares = Object.fromEntries(UNIT_KEYS.map((unit) => [unit, totals[unit] / sample]));
  const snappedShares = Object.fromEntries(UNIT_KEYS.map((unit) => [unit, Math.round(rawShares[unit] / 0.05) * 0.05]));
  const useSnapped = Math.abs(sum(Object.values(snappedShares)) - 1) < 1e-9
    && UNIT_KEYS.every((unit) => Math.abs(snappedShares[unit] - rawShares[unit]) <= 0.015);
  const shares = useSnapped ? snappedShares : rawShares;
  const exact = UNIT_KEYS.map((unit) => ({ unit, value: nonNegative(population) * shares[unit] }));
  const composition = Object.fromEntries(exact.map(({ unit, value }) => [unit, Math.floor(value)]));
  let remainder = nonNegative(population) - sum(Object.values(composition));
  for (const { unit } of [...exact].sort((a, b) => (b.value % 1) - (a.value % 1))) {
    if (remainder-- <= 0) break;
    composition[unit] += 1;
  }

  const confidence = sample >= 120 && evidence.length >= 2
    ? "haute"
    : sample >= 40
      ? "moyenne"
      : "faible";
  return {
    composition,
    evidence: {
      combats: evidence.length,
      observations: sum(evidence.map((row) => row.observations)),
      total_losses: sample,
      report_ids: evidence.map((row) => row.report_id),
      source_player_ids: [...new Set(evidence.flatMap((row) => row.source_player_ids))],
    },
    confidence,
    proportions: shares,
    proportions_snapped: useSnapped,
  };
}

export function moralFactor(moral) {
  const normalized = String(moral || "").trim().toLowerCase();
  if (normalized === "haut") return 1.10;
  if (normalized === "bas") return 0.90;
  return 1;
}

export function simulateSpy({ spy, army, mine = null, combats, attacker = { id: null, name: "Attaquant" } }) {
  const inferred = inferComposition(spy.population, combats, spy.cible_id);
  const base = {
    report_id: Number(spy.report_id),
    target: { id: spy.cible_id == null ? null : Number(spy.cible_id), name: spy.cible, population: nonNegative(spy.population), gold: nonNegative(spy.or_cible), moral: spy.moral },
    attacker: army ? {
      id: attacker.id == null ? null : Number(attacker.id), name: attacker.name || "Attaquant",
      soldats: nonNegative(army.soldats), lanciers: nonNegative(army.lanciers),
      archers: nonNegative(army.archers), chevaliers: nonNegative(army.chevaliers),
      attack: nonNegative(army.attaque), observed_at: army.observed_at,
    } : null,
  };

  if (!army) return { ...base, status: "unknown", icon: "⚪", label: "Armée de l’attaquant inconnue", reason: "Aucun état d’armée collecté pour cet attaquant." };
  if (!inferred) return { ...base, status: "unknown", icon: "⚪", label: "Composition inconnue", reason: "Aucun combat exploitable contre cette cible." };

  const defenderFactor = moralFactor(spy.moral);
  const defenderDefense = Math.round(sum(UNIT_KEYS.map((unit) => inferred.composition[unit] * UNIT_STATS[unit].defense)) * defenderFactor);
  const attackerAttack = nonNegative(army.attaque) || Math.round(sum(UNIT_KEYS.map((unit) => nonNegative(army[unit]) * UNIT_STATS[unit].attack)));
  const ratio = defenderDefense > 0 ? attackerAttack / defenderDefense : Infinity;
  const powerGap = Math.max(ratio, 1 / Math.max(ratio, 1e-9));
  const winnerLossRate = defenderDefense > 0 ? clamp(MODEL.lossRateAtParity / Math.pow(powerGap, MODEL.winnerRatioExponent), 0, MODEL.maxLossRate) : 0;
  const loserLossRate = defenderDefense > 0 ? clamp(MODEL.lossRateAtParity * Math.pow(powerGap, MODEL.loserRatioExponent), 0, MODEL.maxLossRate) : 0;
  const attackerLossRate = ratio > 1 ? winnerLossRate : loserLossRate;
  const defenderLossRate = ratio > 1 ? loserLossRate : winnerLossRate;
  const attackerLosses = Object.fromEntries(UNIT_KEYS.map((unit) => [unit, Math.min(nonNegative(army[unit]), Math.round(nonNegative(army[unit]) * attackerLossRate))]));
  const defenderLosses = Object.fromEntries(UNIT_KEYS.map((unit) => [unit, Math.min(inferred.composition[unit], Math.round(inferred.composition[unit] * defenderLossRate))]));
  const healCost = Math.round(sum(UNIT_KEYS.map((unit) => attackerLosses[unit] * UNIT_STATS[unit].cost)) * MODEL.healRate);
  const expectedLoot = Math.round(nonNegative(spy.or_cible) * MODEL.expectedLootRate);
  const expectedNet = expectedLoot - healCost - MODEL.gloryValue;
  const winAttackGap = Math.max(0, defenderDefense * 1.001 - attackerAttack);
  const safeAttackGap = Math.max(0, defenderDefense * MODEL.safeRatio - attackerAttack);
  const attackerMultiplier = attackerAttack > 0
    ? attackerAttack / Math.max(1, sum(UNIT_KEYS.map((unit) => nonNegative(army[unit]) * UNIT_STATS[unit].attack)))
    : 1;
  const archerAttack = Math.max(1, UNIT_STATS.archers.attack * attackerMultiplier);
  const archersToWin = Math.ceil(winAttackGap / archerAttack);
  const archersToSafe = Math.ceil(safeAttackGap / archerAttack);
  const availableGold = nonNegative(army.or_disponible);
  const production = nonNegative(mine?.production_h) + nonNegative(mine?.production_prisonniers_h);
  const ticksFor = (archers) => production > 0
    ? Math.ceil(Math.max(0, archers * UNIT_STATS.archers.cost - availableGold) / production)
    : null;
  const ticksToWin = ticksFor(archersToWin);
  const ticksToSafe = ticksFor(archersToSafe);

  let status;
  let icon;
  let label;
  if (ratio >= MODEL.fridgeRatio && expectedNet >= 0) {
    status = "fridge"; icon = "🧊"; label = "Frigo";
  } else if (ratio >= MODEL.safeRatio && expectedNet >= 0) {
    status = "green"; icon = "🟢"; label = "Attaque favorable";
  } else if (ratio >= MODEL.safeRatio) {
    status = "orange"; icon = "🟠"; label = "Victoire sûre, rendement faible";
  } else if (ratio > 1) {
    status = "orange"; icon = "🟠"; label = "Victoire trop serrée";
  } else if (ratio >= MODEL.nearRatio || (ticksToWin !== null && ticksToWin <= 3)) {
    status = "orange"; icon = "🟠"; label = "Bientôt attaquable";
  } else {
    status = "red"; icon = "🔴"; label = "Attaque défavorable";
  }

  return {
    ...base, status, icon, label,
    inference: { ...inferred, defense: defenderDefense, moral_factor: defenderFactor },
    simulation: {
      winner: ratio > 1 ? (attacker.name || "Attaquant") : spy.cible,
      ratio, attacker_attack: attackerAttack, defender_defense: defenderDefense,
      attacker_loss_rate: attackerLossRate, defender_loss_rate: defenderLossRate,
      attacker_losses: attackerLosses, defender_losses: defenderLosses,
      heal_cost: healCost, expected_loot: expectedLoot, expected_net_after_glory: expectedNet,
      archers_to_win: archersToWin, ticks_to_win: ticksToWin,
      archers_to_safe_ratio: archersToSafe, ticks_to_safe_ratio: ticksToSafe,
    },
    model: MODEL,
  };
}

