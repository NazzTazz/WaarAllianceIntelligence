export const UNIT_KEYS = ["soldats", "lanciers", "archers", "chevaliers"];

export const BARRACKS_BASE_ATTACK = 1.03;
export const BARRACKS_ATTACK_PER_LEVEL = 0.005;

export const UNIT_STATS = Object.freeze({
  soldats: Object.freeze({ attack: 6, defense: 6, cost: 10 }),
  lanciers: Object.freeze({ attack: 20, defense: 50, cost: 70 }),
  archers: Object.freeze({ attack: 60, defense: 10, cost: 70 }),
  chevaliers: Object.freeze({ attack: 350, defense: 250, cost: 550 }),
});

export const WEATHER = Object.freeze({
  clear: Object.freeze({ unit: null, factor: 1 }),
  cold: Object.freeze({ unit: "soldats", factor: 0.75 }),
  blizzard: Object.freeze({ unit: "soldats", factor: 0.875 }),
  heat: Object.freeze({ unit: "lanciers", factor: 0.75 }),
  sunny: Object.freeze({ unit: "lanciers", factor: 0.875 }),
  cloudy: Object.freeze({ unit: "archers", factor: 1 }),
  storm: Object.freeze({ unit: "archers", factor: 0.75 }),
  wind: Object.freeze({ unit: "archers", factor: 0.875 }),
  rain: Object.freeze({ unit: "chevaliers", factor: 1 }),
  downpour: Object.freeze({ unit: "chevaliers", factor: 0.875 }),
  thunderstorm: Object.freeze({ unit: "chevaliers", factor: 0.75 }),
});

export const MODEL = Object.freeze({
  attackMoralEvent: 1,
  defenseMoralEvent: 1,
  defenderLossMultiplier: 1,
  infirmaryDiscountDivisor: 1.1,
  simulationsPerWeather: 500,
  expectedLootRate: 0.125,
  gloryValue: 1500,
  safeRatio: 1.05,
  fridgeRatio: 1.25,
  nearRatio: 0.90,
  prisonerMultiplier: 1,
  prisonerMinimumFactor: 0.8,
  prisonerRandomSteps: 5,
});

const nonNegative = (value) => Math.max(0, Math.floor(Number(value) || 0));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const sum = (values) => values.reduce((total, value) => total + value, 0);

export function prisonerCaptureRange(losses, multiplier = MODEL.prisonerMultiplier) {
  const totalLosses = sum(UNIT_KEYS.map((unit) => nonNegative(losses?.[unit])));
  const factors = Array.from({ length: MODEL.prisonerRandomSteps }, (_, index) =>
    (MODEL.prisonerMinimumFactor + index) * multiplier / 10,
  );
  const values = factors.map((factor) => Math.round(totalLosses * factor));
  return {
    losses: totalLosses,
    minimum: Math.min(...values),
    maximum: Math.max(...values),
    expected: Math.round(values.reduce((total, value) => total + value, 0) / values.length),
    distribution: values.map((value, index) => ({
      roll: index,
      factor: factors[index],
      prisoners: value,
    })),
  };
}

const normalizedIdentity = (value) => String(value ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase("fr-FR");

function targetSideMatches(id, name, targetId, targetName) {
  if (id !== null && id !== undefined && id !== "") return Number(id) === Number(targetId);
  const normalizedTargetName = normalizedIdentity(targetName);
  return normalizedTargetName !== "" && normalizedIdentity(name) === normalizedTargetName;
}

export function targetLosses(combat, targetId, targetName = null) {
  const prefix = targetSideMatches(combat.attaquant_id, combat.attaquant, targetId, targetName)
    ? "pertes_attaquant_"
    : targetSideMatches(combat.defenseur_id, combat.defenseur, targetId, targetName)
      ? "pertes_defenseur_"
      : null;
  if (!prefix) return null;
  return Object.fromEntries(UNIT_KEYS.map((unit) => [unit, nonNegative(combat[`${prefix}${unit}`])]));
}

function compositionFromShares(total, shares) {
  const exact = UNIT_KEYS.map((unit) => ({ unit, value: nonNegative(total) * shares[unit] }));
  const composition = Object.fromEntries(exact.map(({ unit, value }) => [unit, Math.floor(value)]));
  let remainder = nonNegative(total) - sum(Object.values(composition));
  for (const { unit } of [...exact].sort((a, b) => (b.value % 1) - (a.value % 1))) {
    if (remainder-- <= 0) break;
    composition[unit] += 1;
  }
  return composition;
}

export function inferComposition(population, combats, targetId, maxCombats = 5, targetName = null) {
  const observationsByReport = new Map();
  for (const combat of combats) {
    const losses = targetLosses(combat, targetId, targetName);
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
  if (!evidence.length) {
    return {
      kind: "unknown",
      origin: "no_combat_evidence",
      composition: null,
      hypotheses: [],
      confidence: null,
      proportions: null,
      proportions_snapped: false,
      evidence: {
        combats: 0,
        observations: 0,
        total_losses: 0,
        report_ids: [],
        source_player_ids: [],
      },
    };
  }

  const totals = Object.fromEntries(UNIT_KEYS.map((unit) => [unit, sum(evidence.map((row) => row.losses[unit]))]));
  const sample = sum(Object.values(totals));
  const rawShares = Object.fromEntries(UNIT_KEYS.map((unit) => [unit, totals[unit] / sample]));
  const snappedShares = Object.fromEntries(UNIT_KEYS.map((unit) => [unit, Math.round(rawShares[unit] / 0.05) * 0.05]));
  const useSnapped = Math.abs(sum(Object.values(snappedShares)) - 1) < 1e-9
    && UNIT_KEYS.every((unit) => Math.abs(snappedShares[unit] - rawShares[unit]) <= 0.015);
  const shares = useSnapped ? snappedShares : rawShares;
  const composition = compositionFromShares(population, shares);
  return {
    kind: "inferred",
    origin: "combat_reports",
    composition,
    hypotheses: [{
      label: "Reconstruction des combats",
      source: "combat_reports",
      composition,
      proportions: shares,
    }],
    evidence: {
      combats: evidence.length,
      observations: sum(evidence.map((row) => row.observations)),
      total_losses: sample,
      report_ids: evidence.map((row) => row.report_id),
      source_player_ids: [...new Set(evidence.flatMap((row) => row.source_player_ids))],
    },
    confidence: sample >= 120 && evidence.length >= 2
      ? "haute"
      : sample >= 40
        ? "moyenne"
        : "faible",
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

export function playerMoralFactor(moral) {
  const numeric = Number(moral);
  return Number.isFinite(numeric) && numeric > 0 ? numeric / 100 : 1;
}

function optionalNonNegativeInteger(value) {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric >= 0 ? numeric : null;
}

export function barracksFactor(army) {
  const exactMultiplier = Number(army?.barracks_multiplier);
  if (Number.isFinite(exactMultiplier) && exactMultiplier > 1) return exactMultiplier;

  const level = optionalNonNegativeInteger(army?.barracks_level);
  if (level !== null) return BARRACKS_BASE_ATTACK + level * BARRACKS_ATTACK_PER_LEVEL;

  return Number.isFinite(exactMultiplier) && exactMultiplier >= 1 ? exactMultiplier : 1;
}

export function simulateSpy({
  spy, army, mine = null, combats, attacker = { id: null, name: "Attaquant" }, weather = "clear",
  defenderMode = "intelligence", defenderPopulation = null,
}) {
  const population = defenderMode === "npc" && defenderPopulation !== null
    ? nonNegative(defenderPopulation)
    : nonNegative(spy.population);
  const inferred = inferComposition(population, combats, spy.cible_id, 5, spy.cible);
  const base = {
    report_id: Number(spy.report_id),
    target: { id: spy.cible_id == null ? null : Number(spy.cible_id), name: spy.cible, population, gold: nonNegative(spy.or_cible), moral: spy.moral },
    attacker: army ? {
      id: attacker.id == null ? null : Number(attacker.id), name: attacker.name || "Attaquant",
      soldats: nonNegative(army.soldats), lanciers: nonNegative(army.lanciers),
      archers: nonNegative(army.archers), chevaliers: nonNegative(army.chevaliers),
      attack: null, observed_attack: nonNegative(army.attaque), observed_at: army.observed_at,
      moral: Number.isFinite(Number(army.moral)) && Number(army.moral) > 0 ? Number(army.moral) : null,
      boosted: army.boosted === true,
      barracks_level: optionalNonNegativeInteger(army.barracks_level),
      barracks_multiplier: barracksFactor(army),
    } : null,
  };

  if (!army) return { ...base, status: "unknown", icon: "⚪", label: "Armée de l’attaquant inconnue", reason: "Aucun état d’armée collecté pour cet attaquant." };
  if (!inferred.composition) {
    return {
      ...base,
      status: "unknown",
      icon: "⚪",
      label: "Composition de la cible inconnue",
      reason: "Aucune perte exploitable dans les rapports de combat accessibles pour cette cible.",
      inference: inferred,
      simulation: null,
      model: MODEL,
    };
  }

  // WAI does not know the target's private combat parameters. The target
  // composition is inferred from shared reports; the fixed engine supplies
  // the remaining combat constants.
  const normalizedWeather = WEATHER[weather] ? weather : "clear";
  const currentWeather = WEATHER[normalizedWeather];
  const factorFor = (unit) => currentWeather.unit === unit ? currentWeather.factor : 1;
  const compositionAttack = (composition, moral = 1, bonus = 1, boost = 1) => Math.trunc(sum(UNIT_KEYS.map((unit) =>
    composition[unit] * UNIT_STATS[unit].attack * factorFor(unit),
  )) * MODEL.attackMoralEvent * moral * bonus * boost);
  const compositionDefense = (composition, moral = 1, boost = 1) => Math.trunc(sum(UNIT_KEYS.map((unit) =>
    composition[unit] * UNIT_STATS[unit].defense * factorFor(unit),
  )) * MODEL.defenseMoralEvent * moral * boost);
  const attackerComposition = {
    soldats: nonNegative(army.soldats),
    lanciers: nonNegative(army.lanciers),
    archers: nonNegative(army.archers),
    chevaliers: nonNegative(army.chevaliers),
  };
  const attackerMoral = playerMoralFactor(army.moral);
  const attackerBonus = barracksFactor(army);
  const attackerBoost = army.boosted === true ? 2 : 1;
  const defenderMoral = moralFactor(spy.moral);
  const attackerDefense = compositionDefense(attackerComposition, attackerMoral, attackerBoost);
  const defenderAttack = compositionAttack(inferred.composition, defenderMoral);
  const defenderDefense = compositionDefense(inferred.composition, defenderMoral);
  const defenderDefenseForMoral = (moral) => compositionDefense(inferred.composition, moral);
  // Les effectifs observés sont la source de vérité. Le score attaque
  // remonté par la page Armée reste une observation de contrôle, jamais
  // un override du calcul.
  const attackerAttack = compositionAttack(attackerComposition, attackerMoral, attackerBonus, attackerBoost);
  base.attacker.attack = attackerAttack;
  const ratio = defenderDefense > 0 ? attackerAttack / defenderDefense : Infinity;
  const calculateLossRate = (powerRatio) => {
    const raw = powerRatio <= 1
      ? powerRatio * 0.022
      : -1 / (powerRatio + 7) + 0.022 + 1 / 8;
    return Math.min(raw, 0.07) / 1.7;
  };
  const attackerLossRate = defenderDefense > 0
    ? calculateLossRate(defenderDefense / Math.max(attackerAttack, 1e-9))
    : 0;
  const defenderLossRate = defenderDefense > 0
    ? calculateLossRate(attackerAttack / Math.max(defenderDefense, 1e-9))
    : 0;
  const roundedLosses = (composition, rate, defender = false) => Object.fromEntries(
    UNIT_KEYS.map((unit) => {
      const rounded = Math.floor(composition[unit] * rate)
        + (composition[unit] * rate % 1 > 0.5 ? 1 : 0);
      return [unit, Math.min(composition[unit], defender
        ? rounded * MODEL.defenderLossMultiplier
        : rounded)];
    }),
  );
  const attackerLosses = roundedLosses(attackerComposition, attackerLossRate);
  const defenderLosses = roundedLosses(inferred.composition, defenderLossRate, true);
  const healCost = Math.trunc(sum(UNIT_KEYS.map((unit) =>
    attackerLosses[unit] * UNIT_STATS[unit].cost,
  )) / MODEL.infirmaryDiscountDivisor);
  const expectedLoot = Math.round(nonNegative(spy.or_cible) * MODEL.expectedLootRate);
  const expectedNet = expectedLoot - healCost - MODEL.gloryValue;
  const prisonerLosses = ratio > 1 ? defenderLosses : attackerLosses;
  const prisonersWon = prisonerCaptureRange(prisonerLosses);
  const compositionHypotheses = inferred.hypotheses.map((hypothesis) => {
    const defense = compositionDefense(hypothesis.composition, defenderMoral);
    return {
      label: hypothesis.label,
      source: hypothesis.source,
      composition: hypothesis.composition,
      defense,
      ratio: defense > 0 ? attackerAttack / defense : Infinity,
    };
  });
  const winAttackGap = Math.max(0, defenderDefense * 1.001 - attackerAttack);
  const safeAttackGap = Math.max(0, defenderDefense * MODEL.safeRatio - attackerAttack);
  const attackerMultiplier = factorFor("archers") * MODEL.attackMoralEvent
    * attackerMoral * attackerBonus * attackerBoost;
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
    inference: { ...inferred, defense: defenderDefense, moral_factor: defenderMoral },
    simulation: {
      winner: ratio > 1 ? (attacker.name || "Attaquant") : spy.cible,
      ratio,
      attacker_attack: attackerAttack,
      attacker_defense: attackerDefense,
      defender_attack: defenderAttack,
      defender_defense: defenderDefense,
      worst_case: { defender_moral: 1.10, defender_defense: defenderDefenseForMoral(1.10) },
      best_case: { defender_moral: 0.90, defender_defense: defenderDefenseForMoral(0.90) },
      attacker_loss_rate: attackerLossRate, defender_loss_rate: defenderLossRate,
      attacker_losses: attackerLosses, defender_losses: defenderLosses,
      prisoners_won: prisonersWon,
      composition_hypotheses: compositionHypotheses,
      heal_cost: Math.max(0, healCost), expected_loot: expectedLoot, expected_net_after_glory: expectedNet,
      archers_to_win: archersToWin, ticks_to_win: ticksToWin,
      archers_to_safe_ratio: archersToSafe, ticks_to_safe_ratio: ticksToSafe,
      weather: normalizedWeather,
    },
    model: MODEL,
  };
}
