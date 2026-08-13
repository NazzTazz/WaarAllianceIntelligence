import { combatPowers, npcComposition, combatPower, runWeatherMonteCarlo, totalUnits } from './engine';
import { ENGINE, LABELS, UNIT_TYPES, WEATHER, type Army, type UnitType, type WeatherId } from './model';
import { parseSimulatorQuery } from './url';

const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const emptyArmy = (): Army => ({ soldier: 0, lancer: 0, archer: 0, knight: 0 });
const element = <T extends HTMLElement>(id: string) => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Élément #${id} introuvable`);
  return found as T;
};
const input = (id: string) => element<HTMLInputElement>(id);
const numberValue = (id: string) => Number(input(id).value) || 0;
const integerValue = (id: string) => Math.max(0, Math.floor(numberValue(id)));
let exactAttackerBonus: number | null = null;
let defenderMoral = 1;
let defenderBonus = 1;
let defenderBoosted = false;

function readArmy(side: 'a' | 'b'): Army {
  return Object.fromEntries(UNIT_TYPES.map(type => [type, integerValue(`${side}-${type}`) ])) as Army;
}

function writeArmy(side: 'a' | 'b', army: Army) {
  for (const type of UNIT_TYPES) input(`${side}-${type}`).value = String(army[type]);
}

function attackerBonus() {
  return exactAttackerBonus ?? 1.03 + integerValue('a-barracks') * 0.005;
}

function combatInput(weather: WeatherId = 'clear') {
  return {
    attacker: readArmy('a'),
    defender: readArmy('b'),
    attackerMoral: Math.max(0, numberValue('a-morale')),
    attackerBonus: attackerBonus(),
    attackerBoosted: input('a-boost').checked,
    defenderMoral,
    defenderBonus,
    defenderBoosted,
    weather,
  };
}

function renderPower() {
  const power = combatPowers(combatInput());
  element('power-a').textContent = `A ${nf.format(power.attackerAttack)} · D ${nf.format(power.attackerDefense)}`;
  element('power-b').textContent = `A ${nf.format(power.defenderAttack)} · D ${nf.format(power.defenderDefense)}`;
  element('context-note').textContent = `Scores B estimés · caserne A ×${attackerBonus().toFixed(3)} · moral A ${numberValue('a-morale').toFixed(2)} · boost ${input('a-boost').checked ? '×2' : 'inactif'}`;
}

function applyNpc() {
  if (!input('b-npc').checked) return;
  const army = npcComposition(integerValue('b-population'));
  writeArmy('b', army);
  element('npc-note').textContent = `Répartition PNJ : ${nf.format(army.soldier)} soldats, ${nf.format(army.lancer)} lanciers, ${nf.format(army.archer)} archers, ${nf.format(army.knight)} chevaliers.`;
  renderPower();
}

function setNpcMode(enabled: boolean) {
  input('b-population').disabled = !enabled;
  for (const type of UNIT_TYPES) input(`b-${type}`).disabled = enabled;
  element('npc-box').classList.toggle('disabled', !enabled);
  if (enabled) applyNpc();
  else {
    element('npc-note').textContent = 'La composition du camp B est saisie directement.';
    renderPower();
  }
}

function avg(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function renderResults(rows: ReturnType<typeof runWeatherMonteCarlo>) {
  const grouped = new Map<WeatherId, typeof rows>();
  for (const row of rows) grouped.set(row.weather, [...(grouped.get(row.weather) ?? []), row]);
  const wins = rows.filter(row => row.winner === 'a').length;
  const aLosses = rows.map(row => totalUnits(row.attackerLosses));
  const bLosses = rows.map(row => totalUnits(row.defenderLosses));
  const power = combatPowers(combatInput());
  element('result-badge').textContent = `${nf.format(rows.length)} combats`;
  element('result').innerHTML = `
    <div class="metrics">
      <div class="metric"><span>Attaque A</span><strong class="a-text">${nf.format(power.attackerAttack)}</strong></div>
      <div class="metric"><span>Défense A</span><strong>${nf.format(power.attackerDefense)}</strong></div>
      <div class="metric"><span>Attaque B estimée</span><strong>${nf.format(power.defenderAttack)}</strong></div>
      <div class="metric"><span>Défense B estimée</span><strong>${nf.format(power.defenderDefense)}</strong></div>
      <div class="metric"><span>Victoires A</span><strong class="a-text">${nf.format(wins / rows.length * 100)} %</strong></div>
      <div class="metric"><span>Pertes moyennes A</span><strong>${nf.format(avg(aLosses))}</strong></div>
      <div class="metric"><span>Pertes moyennes B</span><strong>${nf.format(avg(bLosses))}</strong></div>
      <div class="metric"><span>Météos testées</span><strong>${Object.keys(WEATHER).length}</strong></div>
    </div>
    <div class="resultbox"><strong>Résultats par météo</strong><div class="weather-table">
      <div class="weather-row header"><span>Météo</span><span>Victoires A</span><span>Ratio moyen</span><span>Pertes A / B</span></div>
      ${[...grouped.entries()].map(([weather, values]) => {
        const winsWeather = values.filter(row => row.winner === 'a').length;
        return `<div class="weather-row"><span>${WEATHER[weather].emoji} ${WEATHER[weather].label}</span><strong>${nf.format(winsWeather / values.length * 100)} %</strong><span>${nf.format(avg(values.map(row => row.ratio)))}</span><span>${nf.format(avg(values.map(row => totalUnits(row.attackerLosses))))} / ${nf.format(avg(values.map(row => totalUnits(row.defenderLosses))))}</span></div>`;
      }).join('')}
    </div></div>
    <p class="note">Chaque météo a été simulée ${ENGINE.simulationsPerWeather} fois. Les arrondis de pertes suivent le tirage du moteur.</p>`;
}

async function run() {
  const button = element<HTMLButtonElement>('run');
  const status = element('status');
  button.disabled = true;
  status.textContent = 'Simulation des météos…';
  await new Promise(resolve => setTimeout(resolve, 0));
  try {
    const current = combatInput();
    const { weather: _weather, ...simulationInput } = current;
    const rows = runWeatherMonteCarlo(simulationInput, 'waar-sim');
    renderResults(rows);
    status.textContent = `${nf.format(rows.length)} résolutions effectuées`;
  } finally {
    button.disabled = false;
  }
}

function hydrate() {
  const query = parseSimulatorQuery(location.search);
  for (const type of UNIT_TYPES) {
    if (query.attacker[type] !== undefined) input(`a-${type}`).value = String(query.attacker[type]);
    if (query.defender[type] !== undefined) input(`b-${type}`).value = String(query.defender[type]);
  }
  if (query.attackerMorale !== undefined) input('a-morale').value = String(query.attackerMorale);
  if (query.attackerBarracksLevel !== undefined) input('a-barracks').value = String(query.attackerBarracksLevel);
  exactAttackerBonus = query.attackerBonus ?? null;
  input('a-boost').checked = query.attackerBoosted;
  defenderMoral = query.defenderMorale ?? 1;
  defenderBonus = query.defenderBonus ?? 1;
  defenderBoosted = query.defenderBoosted;
  if (query.defenderNpc && query.defenderPopulation !== undefined) {
    input('b-npc').checked = true;
    input('b-population').value = String(query.defenderPopulation);
    setNpcMode(true);
  }
  if (query.target) document.title = `Waar — ${query.target}`;
}

function reset() {
  writeArmy('a', emptyArmy());
  writeArmy('b', emptyArmy());
  input('a-morale').value = '1';
  input('a-barracks').value = '0';
  input('a-boost').checked = false;
  exactAttackerBonus = null;
  defenderMoral = 1;
  defenderBonus = 1;
  defenderBoosted = false;
  input('b-npc').checked = false;
  input('b-population').value = '0';
  setNpcMode(false);
  element('result').innerHTML = '<p class="note">Lance une simulation pour comparer toutes les météos.</p>';
  element('result-badge').textContent = 'En attente';
  renderPower();
}

for (const control of document.querySelectorAll<HTMLInputElement>('input')) {
  control.addEventListener('input', () => {
    if (control.id === 'a-barracks') exactAttackerBonus = null;
    if (control.id !== 'b-population' || input('b-npc').checked) {
      if (control.id === 'b-population') applyNpc();
      renderPower();
    }
  });
}
input('b-npc').addEventListener('change', () => setNpcMode(input('b-npc').checked));
input('b-population').addEventListener('input', applyNpc);
element('run').addEventListener('click', run);
element('reset').addEventListener('click', reset);
hydrate();
renderPower();
