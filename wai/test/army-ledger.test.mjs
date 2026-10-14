import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { UNIT_STATS, WEATHER } from '../shared/simulation.js';
const source = fs.readFileSync(new URL('../src/runtime/ui-army-ledger.js', import.meta.url), 'utf8');
function setup() {
  const dom = new JSDOM('<main><section class="cadre_waar"><h5>Attaque</h5><p>90</p></section><section class="cadre_waar"><h5>Défense</h5><p>54</p></section><form action="/armee/acheter">' + Object.keys(UNIT_STATS).map(unit => '<div><h6>10</h6><input id="nb_' + unit + '"></div>').join('') + '</form><div class="progress-bar" role="progressbar" aria-valuenow="0" aria-valuemin="90" aria-valuemax="20"></div></main>', { url: 'https://waar.me/armee' });
  const c = vm.createContext({ document: dom.window.document, location: dom.window.location,
    ARMY_LEDGER_MODEL: { stats: UNIT_STATS, weather: WEATHER },
    ARMY_COMPOSITION_UNITS: Object.keys(UNIT_STATS).map(key => ({ key, label: key })),
    sourceArmy: {}, sourceBarracks: { multiplier: 1.135 }, sourceWeather: { current: 'storm' },
    norm: value => String(value ?? '').trim(), number: value => value == null ? null : Number(String(value).replace(/[^0-9.-]/g, '')) });
  vm.runInContext(source + '\nglobalThis.rows=armyLedgerRows;globalThis.render=renderArmyLedger;', c);
  return { dom, c };
}
test('ledger reconciles every weather, morale and boost without applying barracks to defense', () => {
  const { dom, c } = setup();
  for (const current of Object.keys(WEATHER)) for (const moral of [0, 90, 100, 110]) for (const boosted of [false, true]) {
    const army = { soldats: 13, lanciers: 7, archers: 9, chevaliers: 3, moral, boosted };
    const rows = c.rows(army, { multiplier: 1.135 }, { current });
    for (const stat of ['attack', 'defense']) {
      const selected = rows.filter(row => row.stat === stat);
      const base = Object.keys(UNIT_STATS).reduce((sum, unit) => sum + army[unit] * UNIT_STATS[unit][stat] * (WEATHER[current].unit === unit ? WEATHER[current].factor : 1), 0);
      const expected = base * moral / 100 * (stat === 'attack' ? 1.135 : 1) * (boosted ? 2 : 1);
      const total = selected.reduce((sum, row) => sum + row.total, 0);
      assert.ok(Math.abs(total - expected) < 1e-8);
      for (const row of selected) {
        assert.ok(Math.abs(row.raw + row.barracks + row.morale + row.weather + row.boost - row.total) < 1e-8);
        if (stat === 'defense') assert.equal(row.barracks, 0);
      }
    }
  }
  dom.window.close();
});
test('unknown modifiers stay unknown and solo barracks adds no points', () => {
  const { dom, c } = setup();
  const army = { soldats: 1, lanciers: 0, archers: 0, chevaliers: 0, moral: null, boosted: false };
  assert.equal(c.rows(army, null, null)[0].total, null);
  assert.equal(c.rows({ ...army, moral: 100 }, { multiplier: 1 }, { current: 'clear' })[0].barracks, 0);
  assert.equal(c.rows({ ...army, moral: 100 }, { multiplier: 1 }, { current: 'unrecognized' })[0].total, null);
  dom.window.close();
});
test('ledger sits before recruitment, updates from the DOM and never duplicates itself', () => {
  const { dom, c } = setup();
  c.render();
  const section = dom.window.document.querySelector('#wai-army-ledger');
  assert.equal(section.nextElementSibling.tagName, 'FORM');
  assert.equal(section.querySelectorAll('tbody tr').length, 8);
  assert.match(section.textContent, /Écart/);
  c.render();
  assert.equal(dom.window.document.querySelectorAll('#wai-army-ledger').length, 1);
  dom.window.document.querySelector('#nb_soldats').parentElement.querySelector('h6').textContent = '20';
  c.render();
  assert.equal(section.querySelector('tbody tr td').textContent, '20');
  dom.window.document.querySelector('.progress-bar').remove();
  c.render();
  assert.match(section.querySelector('tfoot').textContent, /Inconnu/);
  c.sourceArmy = null; c.render();
  assert.equal(dom.window.document.querySelector('#wai-army-ledger'), null);
  dom.window.close();
});
