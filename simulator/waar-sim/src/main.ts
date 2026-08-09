import { combatPower, npcComposition, simulateCombat, totalUnits } from './engine';
import { DEFAULT_STATS, UNIT_TYPES, WEATHER, type Army, type CombatInput, type ModelConfig, type SimulationResult, type UnitStats, type WeatherId } from './model';
import { parseSimulatorQuery } from './url';
import { WEATHER_ICONS } from './weather-icons';

const labels = { soldier: 'Soldat', lancer: 'Lancier', archer: 'Archer', knight: 'Chevalier' } as const;
const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const element = <T extends HTMLElement>(id: string) => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Élément #${id} introuvable`);
  return found as T;
};
const input = (id: string) => element<HTMLInputElement>(id);
const numberValue = (id: string) => Number(input(id).value) || 0;
const integerValue = (id: string) => Math.max(0, Math.floor(numberValue(id)));
const percent = (value: number) => `${numberFormat.format(value * 100)} %`;
const lossesTotal = (army: Army) => totalUnits(army);
let selectedWeather: WeatherId = 'clear';

function buildUnits() {
  element('unit-table').innerHTML = UNIT_TYPES.map(type => `<tr><td>${labels[type]}</td><td><input id="stat-${type}-attack" type="number" value="${DEFAULT_STATS[type].attack}"></td><td><input id="stat-${type}-defense" type="number" value="${DEFAULT_STATS[type].defense}"></td><td><input id="stat-${type}-cost" type="number" value="${DEFAULT_STATS[type].cost}"></td></tr>`).join('');
}

function weatherIcon(id: WeatherId, label: string) {
  const icon = WEATHER_ICONS[id];
  return `<svg class="weather-icon" viewBox="0 0 ${icon.width} 512" role="img" aria-label="${label}"><g transform="translate(0 448) scale(1 -1)"><path d="${icon.path}"></path></g></svg>`;
}

function chooseWeather(weather: WeatherId) {
  selectedWeather = weather;
  document.querySelectorAll<HTMLButtonElement>('.weather-option').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.weather === weather)));
  renderPower();
}

function buildWeather() {
  element('weather-picker').innerHTML = Object.entries(WEATHER).map(([id, weather]) => `<button type="button" class="weather-option" data-weather="${id}" aria-pressed="${id === 'clear'}" title="${weather.label}">${weatherIcon(id as WeatherId, weather.label)}<span>${weather.label}</span></button>`).join('');
  document.querySelectorAll<HTMLButtonElement>('.weather-option').forEach(button => button.addEventListener('click', () => chooseWeather(button.dataset.weather as WeatherId)));
}

function army(side: 'a' | 'b'): Army {
  return Object.fromEntries(UNIT_TYPES.map(type => [type, integerValue(`${side}-${type}`)])) as Army;
}

function stats(): UnitStats {
  return Object.fromEntries(UNIT_TYPES.map(type => [type, {
    attack: numberValue(`stat-${type}-attack`),
    defense: numberValue(`stat-${type}-defense`),
    cost: numberValue(`stat-${type}-cost`),
  }])) as UnitStats;
}

function combatInput(): CombatInput {
  return {
    attacker: army('a'),
    defender: army('b'),
    attackerMorale: numberValue('a-morale'),
    defenderMorale: numberValue('b-morale'),
    attackerBonus: numberValue('a-bonus'),
    defenderBonus: numberValue('b-bonus'),
    weather: selectedWeather,
    stats: stats(),
  };
}

function config(): Partial<ModelConfig> {
  return {
    lossRateAtParity: numberValue('base-k') / 100,
    winnerExponent: numberValue('winner-exponent'),
    loserExponent: numberValue('loser-exponent'),
    variance: numberValue('sigma') / 100,
    lossCap: numberValue('cap') / 100,
    infirmaryRate: numberValue('heal-rate'),
    stochastic: input('stochastic').checked,
  };
}

function renderPower() {
  const power = combatPower(combatInput());
  element('power-a').textContent = `A: ${numberFormat.format(power.attackerAttack)} / D: ${numberFormat.format(power.attackerDefense)}`;
  element('power-b').textContent = `A: ${numberFormat.format(power.defenderAttack)}* / D: ${numberFormat.format(power.defenderDefense)}`;
}

function applyNpcPopulation() {
  if (!input('b-npc').checked) return;
  const composition = npcComposition(integerValue('b-population'));
  for (const type of UNIT_TYPES) input(`b-${type}`).value = String(composition[type]);
  element('b-npc-note').textContent = `Armée calculée : ${numberFormat.format(composition.soldier)} soldats · ${numberFormat.format(composition.lancer)} lanciers · ${numberFormat.format(composition.archer)} archers · ${numberFormat.format(composition.knight)} chevaliers.`;
  renderPower();
}

function setNpcMode(enabled: boolean, syncPopulation = true) {
  input('b-npc').checked = enabled;
  input('b-population').disabled = !enabled;
  element('b-npc-builder').classList.toggle('off', !enabled);
  for (const type of UNIT_TYPES) input(`b-${type}`).disabled = enabled;
  if (enabled) {
    if (syncPopulation) input('b-population').value = String(totalUnits(army('b')));
    applyNpcPopulation();
  } else {
    element('b-npc-note').textContent = 'Active le mode PNJ pour calculer automatiquement l’armée du village.';
    renderPower();
  }
}

function favorableWeather() {
  const current = combatInput();
  const favorable = Object.entries(WEATHER).flatMap(([id, weather]) => {
    const ratio = combatPower({ ...current, weather: id as WeatherId }).ratio;
    return ratio > 1 ? [{ id: id as WeatherId, weather, ratio }] : [];
  });
  if (!favorable.length) return '<div class="resultbox"><strong class="win-b">Aucune météo favorable</strong><br><span class="weather-times">L’attaque ne passe sous aucune météo du jeu.</span></div>';
  return `<div class="resultbox"><strong class="win-a">Météos permettant l’attaque</strong><div class="weather-results">${favorable.map(item => `<div class="weather-result">${weatherIcon(item.id, item.weather.label)}<strong>${item.weather.label}</strong> · ratio ${numberFormat.format(item.ratio)}</div>`).join('')}</div></div>`;
}

function rows(losses: Army) {
  return UNIT_TYPES.map(type => `<tr><td>${labels[type]}</td><td>${numberFormat.format(losses[type])}</td></tr>`).join('');
}

function renderOne(result: SimulationResult) {
  element('result-badge').textContent = 'Combat unique';
  const className = result.winner === 'a' ? 'win-a' : 'win-b';
  const outcome = result.winner === 'a' ? 'Victoire du Camp A' : 'Victoire du Camp B';
  element('result').innerHTML = `<div class="metrics"><div class="metric"><div class="k">Issue</div><div class="v ${className}">${outcome}</div></div><div class="metric"><div class="k">Ratio A/D</div><div class="v">${result.free ? '∞' : numberFormat.format(result.ratio)}</div></div><div class="metric"><div class="k">Pertes A</div><div class="v">${lossesTotal(result.attackerLosses)}</div></div><div class="metric"><div class="k">Pertes B</div><div class="v">${lossesTotal(result.defenderLosses)}</div></div><div class="metric"><div class="k">Soins A</div><div class="v">${numberFormat.format(result.attackerInfirmaryCost)}</div></div><div class="metric"><div class="k">Soins B</div><div class="v">${numberFormat.format(result.defenderInfirmaryCost)}</div></div></div>
  <div class="resultbox">${result.free ? 'Défense nulle : victoire sans pertes.' : `Taux tirés : Camp A ${percent(result.attackerLossRate)} · Camp B ${percent(result.defenderLossRate)}.`}</div>${favorableWeather()}
  <div class="grid2"><div class="tablewrap"><table><thead><tr><th>Pertes Camp A</th><th>Nombre</th></tr></thead><tbody>${rows(result.attackerLosses)}</tbody></table></div><div class="tablewrap"><table><thead><tr><th>Pertes Camp B</th><th>Nombre</th></tr></thead><tbody>${rows(result.defenderLosses)}</tbody></table></div></div>`;
}

function average(values: number[]) { return values.reduce((sum, value) => sum + value, 0) / values.length; }
function quantile(values: number[], target: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * target;
  const base = Math.floor(position);
  const fraction = position - base;
  const low = sorted[base] ?? 0;
  return sorted[base + 1] === undefined ? low : low + fraction * ((sorted[base + 1] ?? low) - low);
}

async function monteCarlo() {
  const count = Math.min(20_000, Math.max(100, integerValue('iterations')));
  const seed = input('seed').value || '0';
  const currentInput = combatInput();
  const currentConfig = config();
  const results: SimulationResult[] = [];
  const runButton = element<HTMLButtonElement>('run-many');
  const progress = element('progress');

  runButton.disabled = true;
  progress.classList.add('on');
  try {
    for (let start = 0; start < count; start += 50) {
      const end = Math.min(count, start + 50);
      for (let index = start; index < end; index++) {
        results.push(simulateCombat(currentInput, `${seed}#${index}`, currentConfig));
      }
      const completion = end / count * 100;
      element('progress-bar').style.width = `${completion}%`;
      element('progress-text').textContent = `${numberFormat.format(completion)} %`;
      await new Promise(resolve => setTimeout(resolve, 0));
    }

    const attackerLosses = results.map(result => lossesTotal(result.attackerLosses));
    const defenderLosses = results.map(result => lossesTotal(result.defenderLosses));
    const wins = results.filter(result => result.winner === 'a').length;
    element('result-badge').textContent = `${numberFormat.format(count)} simulations`;
    element('result').innerHTML = `<div class="metrics"><div class="metric"><div class="k">Victoires A</div><div class="v win-a">${percent(wins / count)}</div></div><div class="metric"><div class="k">Pertes moyennes A</div><div class="v">${numberFormat.format(average(attackerLosses))}</div></div><div class="metric"><div class="k">Pertes P95 A</div><div class="v">${numberFormat.format(quantile(attackerLosses, 0.95))}</div></div><div class="metric"><div class="k">Pertes moyennes B</div><div class="v">${numberFormat.format(average(defenderLosses))}</div></div><div class="metric"><div class="k">Pertes P95 B</div><div class="v">${numberFormat.format(quantile(defenderLosses, 0.95))}</div></div><div class="metric"><div class="k">Soins moyens A / B</div><div class="v">${numberFormat.format(average(results.map(result => result.attackerInfirmaryCost)))} / ${numberFormat.format(average(results.map(result => result.defenderInfirmaryCost)))}</div></div></div>${favorableWeather()}`;
  } finally {
    runButton.disabled = false;
    progress.classList.remove('on');
  }
}

function bindRange(id: string, outputId: string, formatter: (value: number) => string) {
  const refresh = () => { element<HTMLOutputElement>(outputId).value = formatter(numberValue(id)); };
  input(id).addEventListener('input', refresh);
  refresh();
}

function hydrate() {
  const hydrated = parseSimulatorQuery(location.search);
  for (const [type, value] of Object.entries(hydrated.attacker)) input(`a-${type}`).value = String(value);
  for (const [type, value] of Object.entries(hydrated.defender)) input(`b-${type}`).value = String(value);
  if (hydrated.attackerMorale !== undefined) input('a-morale').value = String(hydrated.attackerMorale);
  if (hydrated.defenderMorale !== undefined) input('b-morale').value = String(hydrated.defenderMorale);
  if (hydrated.attackerBonus !== undefined) input('a-bonus').value = String(hydrated.attackerBonus);
  if (hydrated.defenderBonus !== undefined) input('b-bonus').value = String(hydrated.defenderBonus);
  if (hydrated.defenderPopulation !== undefined) input('b-population').value = String(hydrated.defenderPopulation);
  if (hydrated.attackerBarracksLevel !== undefined) element('a-bonus-note').textContent = `Connu : Caserne niveau ${hydrated.attackerBarracksLevel} (+${numberFormat.format((numberValue('a-bonus') - 1) * 100)} %).`;
  if (hydrated.defenderNpc) setNpcMode(true, hydrated.defenderPopulation === undefined);
  if (hydrated.weather) chooseWeather(hydrated.weather);
  if (hydrated.target) document.title = `Simulation — ${hydrated.target} — Waar`;
  if (hydrated.report) input('seed').value = `rapport-${hydrated.report}`;
  return hydrated.auto;
}

function reset() {
  for (const side of ['a', 'b'] as const) for (const [type, value] of Object.entries({ soldier: 1450, lancer: 500, archer: 1000, knight: 50 })) input(`${side}-${type}`).value = String(value);
  input('a-morale').value = '1.10'; input('a-bonus').value = '1'; input('b-morale').value = '1.10'; input('b-bonus').value = '1';
  input('b-population').value = '3000'; input('seed').value = 'WAAR-COMBAT-001'; setNpcMode(false); chooseWeather('clear');
}

buildUnits();
buildWeather();
element('forecast-note').textContent = 'Le simulateur analyse les effets connus des climats. Les prévisions ne sont pas transmises par Waar.';
bindRange('base-k', 'base-k-out', value => `${numberFormat.format(value)} %`);
bindRange('sigma', 'sigma-out', value => `±${numberFormat.format(value)} %`);
bindRange('cap', 'cap-out', value => `${numberFormat.format(value)} %`);
document.querySelectorAll<HTMLInputElement>('input,select').forEach(control => control.addEventListener('input', renderPower));
input('b-npc').addEventListener('change', () => setNpcMode(input('b-npc').checked));
input('b-population').addEventListener('input', applyNpcPopulation);
document.querySelectorAll<HTMLButtonElement>('.tab').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(tab => tab.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(panel => panel.classList.remove('active'));
  button.classList.add('active');
  document.querySelector(`[data-panel="${button.dataset.tab}"]`)?.classList.add('active');
}));
element('run-one').addEventListener('click', () => renderOne(simulateCombat(combatInput(), input('seed').value || '0', config())));
element('run-many').addEventListener('click', monteCarlo);
element('reset').addEventListener('click', reset);
const autoRun = hydrate();
renderPower();
if (autoRun) renderOne(simulateCombat(combatInput(), input('seed').value || '0', config()));
