import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { UNIT_STATS, WEATHER } from '../shared/simulation.js';
const source = fs.readFileSync(new URL('../modules/army-ledger.mjs', import.meta.url), 'utf8');
function setup() {
  const dom = new JSDOM('<main><section class="cadre_waar"><h5>Attaque</h5><p>90</p></section><section class="cadre_waar"><h5>Défense</h5><p>54</p></section><form action="/armee/acheter">' + Object.keys(UNIT_STATS).map(unit => '<div><h6>10</h6><input id="nb_' + unit + '"></div>').join('') + '</form><div class="progress-bar" role="progressbar" aria-valuenow="0" aria-valuemin="90" aria-valuemax="20"></div></main>', { url: 'https://waar.me/armee' });
  const c = vm.createContext({ document: dom.window.document, location: dom.window.location,
    ARMY_LEDGER_MODEL: { stats: UNIT_STATS, weather: WEATHER },
    ARMY_COMPOSITION_UNITS: Object.keys(UNIT_STATS).map(key => ({ key, label: key })),
    sourceArmy: {}, sourceBarracks: { multiplier: 1.135 }, sourceWeather: { current: 'storm' },
    norm: value => String(value ?? '').trim(), number: value => value == null ? null : Number(String(value).replace(/[^0-9.-]/g, '')) });
  vm.runInContext(source.replace('export default module;', '') + '\nglobalThis.rows=(army,barracks,weather)=>armyLedgerRows(army,barracks,weather,ARMY_LEDGER_MODEL);globalThis.weather=armyLedgerWeather;', c);
  return { dom, c };
}
test('ledger estimates every weather with morale, ignores boost and applies barracks only to attack', () => {
  const { dom, c } = setup();
  for (const current of Object.keys(WEATHER)) for (const moral of [0, 90, 100, 110]) for (const boosted of [false, true]) {
    const army = { soldats: 13, lanciers: 7, archers: 9, chevaliers: 3, moral, boosted };
    const rows = c.rows(army, { multiplier: 1.135 }, { current });
    for (const stat of ['attack', 'defense']) {
      const selected = rows.filter(row => row.stat === stat);
      const base = Object.keys(UNIT_STATS).reduce((sum, unit) => sum + army[unit] * UNIT_STATS[unit][stat] * (WEATHER[current].unit === unit ? WEATHER[current].factor : 1), 0);
      const expected = base * moral / 100 * (stat === 'attack' ? 1.135 : 1);
      const total = selected.reduce((sum, row) => sum + row.total, 0);
      assert.ok(Math.abs(total - expected) < 1e-8);
      for (const row of selected) {
        assert.ok(Math.abs(row.raw + row.barracks + row.morale + row.weather - row.total) < 1e-8);
        if (stat === 'defense') assert.equal(row.barracks, 0);
      }
    }
  }
  dom.window.close();
});
function nativeScores(army, multiplier, current, observedRule = null) {
  const weather = observedRule || WEATHER[current];
  const base = stat => Object.keys(UNIT_STATS).reduce((sum, unit) => sum
    + army[unit] * UNIT_STATS[unit][stat] * (weather.unit === unit ? weather.factor : 1), 0);
  const boost = army.boosted ? 2 : 1;
  return { ...army, attaque: Math.trunc(base('attack') * (army.moral / 100) * multiplier * boost),
    defense: Math.trunc(base('defense') * (army.moral / 100) * boost) };
}
test('native scores identify weather influences with and without an active boost', () => {
  const { dom, c } = setup();
  try {
    for (const current of Object.keys(WEATHER)) for (const moral of [0, 90, 109]) for (const boosted of [false, true]) {
      const army = nativeScores({ soldats: 13, lanciers: 7, archers: 9, chevaliers: 3, moral, boosted }, 1.195, current);
      const inferred = c.weather(army, { multiplier: 1.195 }, { stats: UNIT_STATS, weather: WEATHER });
      assert.ok(inferred.candidates.includes(current));
      const inferredRows = c.rows(army, { multiplier: 1.195 }, inferred);
      const knownRows = c.rows(army, { multiplier: 1.195 }, { current });
      for (let index = 0; index < inferredRows.length; index++) {
        assert.equal(inferredRows[index].weather, knownRows[index].weather);
        assert.equal(inferredRows[index].total, knownRows[index].total);
      }
    }
  } finally { dom.window.close(); }
});
test('noncanonical weather rate is estimated from both rounded native scores', () => {
  const { dom, c } = setup();
  try {
    for (const boosted of [false, true]) for (const factor of [0.805, 0.82, 0.943]) {
      const army = nativeScores({ soldats: 1000, lanciers: 200, archers: 500, chevaliers: 9, moral: 104, boosted }, 1.155, 'storm', { unit: 'archers', factor });
      const inferred = c.weather(army, { multiplier: 1.155 }, { stats: UNIT_STATS, weather: WEATHER });
      assert.equal(inferred.source, 'native_rate');
      assert.equal(inferred.rules.length, 1);
      const rule = inferred.rules[0];
      assert.equal(rule.unit, 'archers');
      assert.ok(rule.lower <= factor && factor < rule.upper);
      assert.ok(Math.abs(rule.factor - factor) < 0.0001);
      const rows = c.rows(army, { multiplier: 1.155 }, inferred);
      assert.ok(rows.every(row => row.total !== null));
      assert.ok(rows.filter(row => row.key !== 'archers').every(row => row.weather === 0));
      assert.ok(rows.filter(row => row.key === 'archers').every(row => row.weather < 0));
    }
  } finally { dom.window.close(); }
});
test('weather affecting an absent type causes no unknown totals or loss of points', () => {
  const { dom, c } = setup();
  try {
    const army = nativeScores({ soldats: 20, lanciers: 0, archers: 50, chevaliers: 0, moral: 109, boosted: false }, 1.195, 'thunderstorm');
    const weather = c.weather(army, { multiplier: 1.195 }, { stats: UNIT_STATS, weather: WEATHER });
    assert.ok(weather.candidates.length > 1, 'the label stays ambiguous while all point influences agree');
    const rows = c.rows(army, { multiplier: 1.195 }, weather);
    assert.ok(rows.every(row => row.weather === 0 && row.total !== null));
    assert.equal(c.rows(army, { multiplier: 1.195 }, null).find(row => row.key === 'chevaliers').weather, 0);
    const incompatible = { ...army, attaque: 1, defense: 1 };
    assert.equal(c.weather(incompatible, { multiplier: 1.195 }, { stats: UNIT_STATS, weather: WEATHER }), null);
    assert.equal(c.rows(incompatible, { multiplier: 1.195 }, null)[0].total, null);
  } finally { dom.window.close(); }
});
test('unknown modifiers stay unknown and solo barracks adds no points', () => {
  const { dom, c } = setup();
  const army = { soldats: 1, lanciers: 0, archers: 0, chevaliers: 0, moral: null, boosted: false };
  assert.equal(c.rows(army, null, null)[0].total, null);
  assert.equal(c.rows({ ...army, moral: 100 }, { multiplier: 1 }, { current: 'clear' })[0].barracks, 0);
  assert.equal(c.rows({ ...army, moral: 100 }, { multiplier: 1 }, { current: 'unrecognized' })[0].total, null);
  dom.window.close();
});

const ledgerModule = (await import('../modules/army-ledger.mjs')).default;
const settle = () => new Promise(resolve => setTimeout(resolve, 5));
async function mountFixture({ url = 'https://waar.me/armee', deferred = false, composition = false, preferences = null } = {}) {
  const { dom } = setup();
  dom.reconfigure({ url });
  const document = dom.window.document;
  const weather = document.createElement('i'); weather.title = 'Beau temps'; document.body.append(weather);
  const panel = document.createElement('aside'); const root = document.createElement('section'); root.hidden = true; panel.append(root); document.body.append(panel);
  if (preferences) dom.window.localStorage.setItem('wai:army-sections:900001', JSON.stringify(preferences));
  if (composition) {
    const section = document.createElement('section'); section.id = 'wai-army-composition'; section.className = 'wai-army-composition';
    section.innerHTML = '<div class="wai-army-composition-card"><h3 id="wai-army-composition-title">Composition de l’armée</h3><div class="wai-army-composition-body"><canvas></canvas><ul class="wai-army-composition-legend">' + Object.keys(UNIT_STATS).map(unit => '<li data-unit="' + unit + '"><div class="wai-army-composition-legend-row">' + unit + '</div></li>').join('') + '</ul></div></div>';
    document.querySelector('form').insertAdjacentElement('afterend', section);
  }
  const controller = new AbortController();
  const requests = [];
  let resolve;
  const context = { ok: true, model: { stats: UNIT_STATS, weather: WEATHER }, barracks: { multiplier: 1.135 } };
  const cleanup = ledgerModule.mount({ root, signal: controller.signal, playerId: 900001,
    request: async (operation, options) => {
      requests.push({ operation, options });
      return deferred ? new Promise(done => { resolve = done; }) : context;
    } });
  await settle();
  return { dom, document, root, requests, controller, context, cleanup, resolve: value => resolve(value) };
}
test('downloaded module inserts the ledger after purchase, updates the DOM and cleans up on abort', async () => {
  const env = await mountFixture();
  try {
    const section = env.document.querySelector('#wai-army-ledger');
    assert.equal(section.previousElementSibling.tagName, 'FORM');
    let ledgerTable = section.querySelector('.wai-army-ledger-scroll table');
    assert.deepEqual([...ledgerTable.querySelectorAll('thead [scope="colgroup"]')].map(cell => cell.firstChild.textContent), ['Soldat', 'Lancier', 'Archer', 'Chevalier']);
    assert.deepEqual([...ledgerTable.querySelectorAll('thead [scope="colgroup"]')].map(cell => cell.colSpan), [2, 2, 2, 2]);
    assert.deepEqual([...ledgerTable.querySelectorAll('thead tr:nth-child(2) th')].map(cell => cell.textContent), ['Attaque','Défense','Attaque','Défense','Attaque','Défense','Attaque','Défense']);
    assert.deepEqual([...ledgerTable.querySelectorAll('tbody tr,tfoot tr')].map(row => row.dataset.step), ['raw','barracks','morale','weather','total']);
    assert.equal(ledgerTable.querySelectorAll('tbody tr').length, 4);
    assert.equal(ledgerTable.querySelector('[data-step="raw"] [data-unit="soldats"][data-stat="attack"]').textContent, '60,00');
    assert.equal(ledgerTable.querySelector('[data-step="raw"] [data-unit="lanciers"][data-stat="defense"]').textContent, '500,00');
    assert.equal(section.querySelectorAll('table').length, 1);
    assert.equal(ledgerTable.querySelector('[data-step="morale"] th').textContent, 'Moral');
    assert.equal(ledgerTable.querySelector('[data-step="weather"] th').textContent, 'Météo');
    assert.equal(ledgerTable.querySelector('tfoot th').textContent, 'Totaux');
    const zero = ledgerTable.querySelector('[data-step="barracks"] [data-unit="soldats"][data-stat="defense"]');
    assert.equal(zero.textContent, '-');
    assert.ok(zero.querySelector('.wai-army-ledger-zero'));
    assert.match(env.document.querySelector('style').textContent, /\.wai-army-ledger-zero.*color:var\(--text-muted/);
    assert.doesNotMatch(section.textContent, /boost|Rapprochement|Total WAI/i);
    env.document.body.insertAdjacentHTML('beforeend', '<img class="fond_boost">');
    await settle();
    assert.equal(section.querySelector('[data-step="total"] [data-unit="soldats"][data-stat="attack"]').textContent, ledgerTable.querySelector('[data-step="total"] [data-unit="soldats"][data-stat="attack"]').textContent);
    assert.equal(ledgerTable.querySelector('[data-step="barracks"] th').textContent, 'Caserne');
    assert.equal(ledgerTable.querySelectorAll('.wai-army-ledger-modifier').length, 3);
    const bonus = ledgerTable.querySelector('[data-step="barracks"] [data-unit="soldats"][data-stat="attack"]');
    assert.ok(bonus.querySelector('.wai-army-ledger-positive'));
    assert.equal(bonus.querySelector('.wai-army-ledger-decimal').textContent, ',10');
    assert.equal(ledgerTable.querySelector('[data-step="raw"] .wai-army-ledger-positive'), null);
    const moraleLoss = ledgerTable.querySelector('[data-step="morale"] [data-unit="soldats"][data-stat="attack"]');
    assert.ok(moraleLoss.querySelector('.wai-army-ledger-negative'));
    assert.equal(env.requests[0].operation, 'context');
    assert.deepEqual(env.requests[0].options.body, { source_player_id: 900001 });
    env.document.querySelector('#nb_soldats').parentElement.querySelector('h6').firstChild.data = '20';
    await settle();
    ledgerTable = section.querySelector('.wai-army-ledger-scroll table');
    assert.match(ledgerTable.querySelector('thead [scope="colgroup"]').textContent, /Effectif : 20/);
    assert.equal(ledgerTable.querySelector('[data-step="raw"] [data-unit="soldats"][data-stat="attack"]').textContent, '120,00');
    env.document.querySelector('i[title]').title = 'Froid mordant';
    env.document.querySelector('.progress-bar').setAttribute('aria-valuenow', '100');
    await settle();
    assert.match(section.textContent, /110 %/);
    const weatherCell = section.querySelector('[data-step="weather"] [data-unit="soldats"][data-stat="attack"]');
    assert.equal(weatherCell.textContent, new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(-120 * 1.135 * 1.1 * 0.25));
    assert.equal(section.querySelector('[data-step="weather"] [data-unit="lanciers"][data-stat="attack"]').textContent, '-');
    assert.equal(env.document.querySelectorAll('#wai-army-ledger').length, 1);
    env.document.querySelector('.progress-bar').remove(); await settle();
    assert.match(section.querySelector('tfoot').textContent, /Inconnu/);
    env.controller.abort();
    assert.equal(env.document.querySelector('#wai-army-ledger'), null);
    assert.equal(env.document.querySelector('style'), null);
    env.cleanup();
  } finally { env.cleanup(); env.dom.window.close(); }
});
test('ledger stays below recruitment and above composition when the installed core renders again', async () => {
  const env = await mountFixture();
  try {
    const form = env.document.querySelector('form');
    const ledger = env.document.querySelector('#wai-army-ledger');
    const composition = env.document.createElement('section');
    composition.id = 'wai-army-composition';
    const card = env.document.createElement('div'); card.className = 'wai-army-composition-card';
    card.textContent = 'Répartition d’armée'; composition.append(card);
    form.insertAdjacentElement('afterend', composition);
    await settle();
    assert.equal(form.nextElementSibling, composition);
    assert.equal(composition.firstElementChild, ledger);
    assert.equal(ledger.nextElementSibling, card);
    // Repeat the existing core's placement invariant; no DOM move is needed.
    for (let index = 0; index < 3; index++) {
      if (composition.previousElementSibling !== form) form.insertAdjacentElement('afterend', composition);
      card.firstChild.data = 'Répartition actualisée ' + index;
      await settle();
      assert.equal(form.nextElementSibling, composition);
      assert.equal(composition.firstElementChild, ledger);
      assert.equal(env.document.querySelectorAll('#wai-army-ledger').length, 1);
    }
    env.cleanup();
    assert.equal(form.nextElementSibling, composition);
    assert.equal(composition.firstElementChild, card);
  } finally { env.cleanup(); env.dom.window.close(); }
});
test('sections collapse independently, preserve preferences across remounts, and restore the native card on cleanup', async () => {
  const env = await mountFixture({ composition: true });
  let remountCleanup;
  try {
    const doc = env.document;
    const ledgerButton = doc.querySelector('[data-wai-army-toggle="ledger"]');
    const compositionButton = doc.querySelector('[data-wai-army-toggle="composition"]');
    assert.equal(ledgerButton.textContent, '▸Bilan des points');
    assert.equal(compositionButton.textContent, '▸Composition de l’armée');
    assert.equal(ledgerButton.getAttribute('aria-expanded'), 'true');
    assert.equal(doc.querySelector('.wai-army-ledger-card'), null);
    assert.equal(doc.querySelector('#wai-army-composition-title').parentElement.id, 'wai-army-composition');
    ledgerButton.click();
    assert.equal(doc.querySelector('#wai-army-ledger-content').hidden, true);
    assert.equal(doc.querySelector('#wai-army-composition-content').hidden, false);
    compositionButton.click();
    assert.equal(doc.querySelector('#wai-army-composition-content').hidden, true);
    assert.deepEqual(JSON.parse(env.dom.window.localStorage.getItem('wai:army-sections:900001')), { ledger: false, composition: false });
    let resizes = 0;
    env.dom.window.Chart = { getChart: () => ({ resize: () => { resizes++; } }) };
    env.dom.window.requestAnimationFrame = fn => fn();
    compositionButton.click(); assert.equal(resizes, 1);
    assert.equal(doc.querySelector('#wai-army-composition-content').hidden, false);
    env.cleanup();
    const card = doc.querySelector('.wai-army-composition-card');
    assert.equal(card.firstElementChild.id, 'wai-army-composition-title');
    assert.equal(card.hidden, false);
    assert.equal(doc.querySelectorAll('.wai-army-investment').length, 0);
    remountCleanup = ledgerModule.mount({ root: env.root, signal: new AbortController().signal, playerId: 900001, request: async () => env.context });
    await settle();
    assert.equal(doc.querySelector('#wai-army-ledger-content').hidden, true);
    assert.equal(doc.querySelector('#wai-army-composition-content').hidden, false);
  } finally { remountCleanup?.(); env.cleanup(); env.dom.window.close(); }
});
test('gold investment uses unit cost and formats each share on a separate parenthesized line', async () => {
  const env = await mountFixture({ composition: true, preferences: { ledger: false, composition: false } });
  try {
    const doc = env.document;
    assert.equal(doc.querySelector('#wai-army-ledger-content').hidden, true);
    assert.equal(doc.querySelector('#wai-army-composition-content').hidden, true);
    const investment = unit => doc.querySelector('li[data-unit="' + unit + '"] .wai-army-investment');
    assert.equal(investment('soldats').firstChild.textContent, '100 or');
    assert.equal(investment('soldats').lastChild.textContent, '(1,4 % de l’investissement)');
    assert.equal(investment('chevaliers').lastChild.textContent, '(78,6 % de l’investissement)');
    assert.equal(investment('soldats').children[1].tagName, 'BR');
    doc.querySelector('#nb_soldats').parentElement.querySelector('h6').textContent = '20';
    await settle();
    assert.equal(investment('soldats').firstChild.textContent, '200 or');
    assert.equal(investment('soldats').lastChild.textContent, '(2,8 % de l’investissement)');
    assert.equal(doc.querySelector('#wai-army-ledger-content').hidden, true, 'live recalculation keeps the player preference');
    const soldier = doc.querySelector('li[data-unit="soldats"]');
    soldier.replaceChildren(soldier.firstElementChild.cloneNode(true));
    await settle();
    assert.equal(soldier.querySelectorAll('.wai-army-investment').length, 1);
    for (const unit of Object.keys(UNIT_STATS)) doc.querySelector('#nb_' + unit).parentElement.querySelector('h6').textContent = '0';
    await settle();
    assert.equal(investment('soldats').firstChild.textContent, '0 or');
    assert.equal(investment('soldats').lastChild.textContent, '(0 % de l’investissement)');
  } finally { env.cleanup(); env.dom.window.close(); }
});
test('army page without a weather label computes totals when native scores determine the influences', async () => {
  const env = await mountFixture();
  try {
    const army = nativeScores({ soldats: 20, lanciers: 0, archers: 50, chevaliers: 0, moral: 90, boosted: false }, 1.135, 'downpour');
    env.document.querySelector('i[title]').remove();
    for (const unit of Object.keys(UNIT_STATS)) env.document.querySelector('#nb_' + unit).parentElement.querySelector('h6').textContent = String(army[unit]);
    const cards = env.document.querySelectorAll('.cadre_waar p');
    cards[0].textContent = String(army.attaque); cards[1].textContent = String(army.defense);
    await settle();
    const section = env.document.querySelector('#wai-army-ledger');
    assert.doesNotMatch(section.querySelector('tfoot').textContent, /Inconnu/);
    assert.ok([...section.querySelectorAll('[data-step="weather"] td')].every(cell => cell.textContent === '-'));
    assert.match(section.textContent, /déduites des scores/);
  } finally { env.cleanup(); env.dom.window.close(); }
});
test('army page renders inferred penalties when the actual weather rate differs from sim estimates', async () => {
  const env = await mountFixture();
  try {
    const army = nativeScores({ soldats: 1000, lanciers: 200, archers: 500, chevaliers: 9, moral: 90, boosted: false }, 1.135, 'wind', { unit: 'archers', factor: 0.805 });
    env.document.querySelector('i[title]').title = 'Vents violents';
    for (const unit of Object.keys(UNIT_STATS)) env.document.querySelector('#nb_' + unit).parentElement.querySelector('h6').textContent = String(army[unit]);
    const cards = env.document.querySelectorAll('.cadre_waar p');
    cards[0].textContent = String(army.attaque); cards[1].textContent = String(army.defense);
    await settle();
    const section = env.document.querySelector('#wai-army-ledger');
    assert.doesNotMatch(section.querySelector('tfoot').textContent, /Inconnu/);
    assert.ok(section.querySelector('[data-step="weather"] [data-unit="archers"][data-stat="attack"]').textContent.startsWith('-'));
    assert.equal(section.querySelector('[data-step="weather"] [data-unit="soldats"][data-stat="attack"]').textContent, '-');
    assert.match(section.textContent, /Pénalité estimée à 19,5 %/);
  } finally { env.cleanup(); env.dom.window.close(); }
});
test('module does not fetch army context on another page', async () => {
  const env = await mountFixture({ url: 'https://waar.me/journal_de_bord' });
  try { assert.equal(env.requests.length, 0); assert.equal(env.document.querySelector('#wai-army-ledger'), null); }
  finally { env.cleanup(); env.dom.window.close(); }
});
test('late context response after unmount cannot inject a ledger or styles', async () => {
  const env = await mountFixture({ deferred: true });
  try {
    env.cleanup(); env.resolve(env.context); await settle();
    assert.equal(env.document.querySelector('#wai-army-ledger'), null);
    assert.equal(env.document.querySelector('style'), null);
  } finally { env.dom.window.close(); }
});
test('module payload includes no privileged browser access and the common userscript has no ledger', () => {
  assert.doesNotMatch(source, /\bGM\.|\bfetch\s*\(|\bAuthorization\b/);
  const common = fs.readFileSync(new URL('../waar-wai-collector.user.js', import.meta.url), 'utf8');
  assert.doesNotMatch(common, /wai-army-ledger|ARMY_LEDGER_MODEL|renderArmyLedger/);
});
