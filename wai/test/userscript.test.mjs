import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = path.resolve(import.meta.dirname, '..');
const script = fs.readFileSync(path.join(root, 'waar-wai-collector.user.js'), 'utf8');
const collectorSource = fs.readFileSync(path.join(root, 'modules/collector.mjs'), 'utf8');
const statsSource = fs.readFileSync(path.join(root, 'modules/stats.mjs'), 'utf8');
function installModuleLoader(window) {
  const blobs = new Map();
  Object.defineProperty(window, 'crypto', { value: webcrypto });
  window.TextEncoder = TextEncoder;
  window.Blob = Blob;
  window.URL.createObjectURL = blob => { const url = `blob:wai-${blobs.size}`; blobs.set(url, blob); return url; };
  window.URL.revokeObjectURL = url => blobs.delete(url);
  window.__import = async url => ({ default: window.eval(`(() => { ${
    (await blobs.get(url).text()).replace('export default module;', 'return module;')
  } })()`) });
}
function respondToModuleRequest(options, { stats = false } = {}) {
  const url = new URL(options.url);
  const path = url.pathname;
  if (path === '/v1/modules') {
    const current = url.searchParams.get('schema') === '3';
    const modules = current ? [
      ...(stats ? [{ id: 'wai-stats', version: '0.1.0', host_contract_version: 3,
        sha256: createHash('sha256').update(statsSource).digest('hex'), role: 'player', surface: 'menu', label: 'Stats' }] : []),
      { id: 'wai-collector', version: '0.1.0', host_contract_version: 4,
        sha256: createHash('sha256').update(collectorSource).digest('hex'), role: 'collector', surface: 'background' }
    ] : [];
    queueMicrotask(() => options.onload({ status: 200, finalUrl: options.url,
      responseText: JSON.stringify({ ok: true, schema_version: current ? 3 : 2,
        host_contract_version: current ? 3 : 2, modules }) }));
    return true;
  }
  const source = path === '/v1/modules/wai-collector/0.1.0/code' ? collectorSource
    : stats && path === '/v1/modules/wai-stats/0.1.0/code' ? statsSource : null;
  if (!source) return false;
  queueMicrotask(() => options.onload({ status: 200, finalUrl: options.url,
    responseText: source, responseHeaders: 'content-type: text/javascript; charset=utf-8' }));
  return true;
}
test('own profile heading resolves identity without borrowing another player name', () => {
  const c = vm.createContext({ URL });
  vm.runInContext(fs.readFileSync(path.join(root, 'src/runtime/domain.js'), 'utf8') + '\nglobalThis.read=accountFrom;', c);
  const html = '<nav id="menu_joueur"><a title="Accès à mon profil" href="/profil/900001"><img></a></nav><main><h2>Profil de Pseudo Fixture</h2><a href="/profil/9000010">Autre joueur</a></main>';
  for (const [path, expected] of [['/profil/900001', 'Pseudo Fixture'], ['/profil/900002', null], ['/journal_de_bord', null]]) {
    const dom = new JSDOM(html, { url: `https://waar.me${path}` });
    assert.equal(c.read(dom.window.document).id, 900001);
    assert.equal(c.read(dom.window.document).name, expected);
    dom.window.close();
  }
});
function journalHtml() {
  return fs.readFileSync(path.join(root, 'test/fixtures/Journal_synthetic.html'), 'utf8');
}

for (const scenario of ['own', 'redirect', 'foreign', 'changed-account']) test(`identity enrichment from own profile: ${scenario}`, async () => {
  const menu = id => `<nav id="menu_joueur"><a href="/profil/${id}"><img></a></nav>`;
  const dom = new JSDOM(menu(900001), { url: 'https://waar.me/messages' });
  let calls = 0;
  const c = vm.createContext({
    URL, AbortSignal, DOMParser: dom.window.DOMParser, document: dom.window.document,
    location: { origin: 'https://waar.me' }, sourcePlayer: { id: 900001, name: null },
    fetch: async path => {
      calls++; assert.equal(path, '/profil/900001');
      return { ok: true, url: scenario === 'redirect' ? 'https://waar.me/profil/900002' : scenario === 'foreign' ? 'https://other.example/profil/900001' : 'https://waar.me/profil/900001',
        text: async () => menu(scenario === 'changed-account' ? 900002 : 900001) + '<main><h2>Profil de Pseudo Fixture</h2></main>' };
    }
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'src/runtime/domain.js'), 'utf8') + fs.readFileSync(path.join(root, 'src/runtime/collectors.js'), 'utf8') + '\nglobalThis.resolve=resolvePlayerName;', c);
  const player = { id: 900001, name: null };
  await c.resolve(player);
  assert.equal(player.name, scenario === 'own' ? 'Pseudo Fixture' : null);
  c.sourcePlayer = player;
  const next = { id: 900001, name: null };
  await c.resolve(next);
  assert.equal(next.name, player.name);
  assert.equal(calls, 1, 'no repeated profile fetch every poll');
  dom.window.close();
});

const accountMenu = `
  <nav id="menu_joueur"><a href="https://waar.me/profil/900001" title="Accès à mon profil">Joueur Fixture</a></nav>`;
const idOnlyAccountMenu = `
  <nav id="menu_joueur"><a href="https://waar.me/profil/900001" title="Accès à mon profil"><i class="far fa-user"></i></a></nav>`;
const allianceHtml = `${accountMenu}
  <nav><a href="/alliance/1">Une autre alliance</a></nav>
  <main id="contenu_connecte"><h1>Alliance Fixture <span class="btn-group"><a href="/alliance">Résumé</a><a href="/alliance/batiments">Bâtiments</a></span></h1>
    <section class="cadre_waar"><ul><li>Or : 9 827</li><li>Caserne : 21</li><li>Atelier de siège : 4</li></ul></section></main>`;
const allianceRankingHtml = `${accountMenu}
  <nav><a href="/alliance">Alliance</a></nav>
  <table><tbody><tr><td><a href="/alliance/1">Autre alliance</a></td></tr>
    <tr><td><a href="/alliance/900002">Alliance Fixture</a></td></tr></tbody></table>`;
const armyHtml = `${accountMenu}
  <img class="fond_boost" alt="Boost actif">
  <div><h6>4 144</h6><input id="nb_soldats"></div><div><h6>771</h6><input id="nb_lanciers"></div>
  <div><h6>2 173</h6><input id="nb_archers"></div><div><h6>56</h6><input id="nb_chevaliers"></div>
  <section class="cadre_waar"><h5>Attaque</h5><p>190 000</p></section>
  <section class="cadre_waar"><h5>Défense</h5><p>120 000</p></section>
  <div class="progress-bar" role="progressbar" aria-valuenow="50" aria-valuemin="90" aria-valuemax="20"></div>`;
const armyCompositionHtml = (knights = 99, lancers = 106) => `${accountMenu}
  <main id="contenu_connecte"><div class="row">
    <form method="post" action="/armee/acheter" class="container">
      <div><h6>Soldat <br> 0</h6><input id="nb_soldats"></div>
      <div><h6>Lancier <br> ${lancers}</h6><input id="nb_lanciers"></div>
      <div><h6>Archer <br> 0</h6><input id="nb_archers"></div>
      <div><h6>Chevalier <br> ${knights}</h6><input id="nb_chevaliers"></div>
      <button type="submit">Recruter</button>
    </form>
  </div></main>
  <section class="cadre_waar"><h5>Attaque</h5><p>36 785</p></section>
  <section class="cadre_waar"><h5>Défense</h5><p>30 050</p></section>
  <div class="progress-bar" role="progressbar" aria-valuenow="50" aria-valuemin="90" aria-valuemax="20"></div>`;
const mineHtml = `${accountMenu}
  <section class="cadre_waar"><h5>Niveau actuel</h5><p>Niveau actuel : 16 Production : 2 275 / h Taxes : 0</p></section>`;
const weatherHtml = `${accountMenu}
  <nav id="menu_principal"><i class="weather-icon" title="Beau temps"></i></nav>
  <article class="meteo-card">21:00 Blizzard</article>`;

const waitFor = async (predicate, timeout = 2000) => {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('timeout');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

test('affiche les ACK et renseignements WAI sans doublon sur le DOM synthétique du Journal', async () => {
  const dom = new JSDOM(journalHtml(), { url: 'https://waar.me/journal_de_bord', runScripts: 'outside-only' });
  const { window } = dom;
  installModuleLoader(window);
  const store = new Map([['waar-alliance-intel:credential:v1', 'a'.repeat(64)]]);
  let conflictedReportId = null;
  let statusAnomaly = false;
  let detailPolls = 0;
  let statsCodeRequests = 0;
  let collectedArmy = null;
  let registeredAllianceId = null;
  const detailPeriods = [];
  const chartConfigs = [];
  const simulationPayloads = [];
  window.Chart = class {
    constructor(_canvas, config) { this.config = config; chartConfigs.push(config); }
    destroy() {}
  };
  let poll = null;
  window.setInterval = (callback, delay) => (delay === 120000 && (poll = callback), 0);
  window.GM = {
    getValue: async (key, fallback) => store.has(key) ? store.get(key) : fallback,
    setValue: async (key, value) => store.set(key, value),
    notification: () => {},
    xmlHttpRequest(options) {
      if (new URL(options.url).pathname === '/v1/modules/wai-stats/0.1.0/code') {
        statsCodeRequests++;
      }
      if (respondToModuleRequest(options, { stats: true })) return;
      const payload = JSON.parse(options.data);
      if (/\/register$/.test(new URL(options.url).pathname)) {
        registeredAllianceId = payload.source_alliance.id;
        const allianceKey = payload.source_alliance.id
          ? `id:${payload.source_alliance.id}`
          : `solo:${payload.source_player.id}`;
        queueMicrotask(() => options.onload({
          status: 200,
          responseText: JSON.stringify({ ok: true, registered: false, source_player_id: 900001, alliance_key: allianceKey }),
        }));
        return;
      }
      if (/\/(?:waar-)?ingest$/.test(new URL(options.url).pathname)) {
        collectedArmy = payload.events.find(event => event.kind === 'army')?.data || collectedArmy;
        const results = payload.events.map(event => ({
          event_id: event.event_id,
          status: event.kind === 'combat' && conflictedReportId === null
            ? (conflictedReportId = event.data.report_id, 'conflict')
            : event.kind === 'spy' ? 'already_known' : 'ingested'
        }));
        queueMicrotask(() => options.onload({ status: 200, finalUrl: options.url,
          responseText: JSON.stringify({ ok: true, results }) }));
        return;
      }
      if (/\/(?:waar-)?status$/.test(new URL(options.url).pathname)) {
        if (payload.action === 'evolution_detail') {
          detailPolls += 1;
          detailPeriods.push(payload.period);
          const hourly = ['24h', '48h', '7d'].includes(payload.period);
          queueMicrotask(() => options.onload({
            status: 200,
            responseText: JSON.stringify({
              ok: true,
              detail: {
                period: {
                  key: payload.period,
                  label: payload.period,
                  granularity: hourly ? 'hour' : 'day',
                  bucketCount: payload.period === '24h' ? 24 : payload.period === '48h' ? 48 : payload.period === '7d' ? 168 : 14,
                  timeZone: payload.time_zone,
                },
                army: [{ at: '2026-08-08T12:00:00Z', offense: 221404, defense: 110961 }],
                mining: [{ at: '2026-08-08T12:00:00Z', net: 2248 }],
                combats: [{ bucket: hourly ? new Date().toISOString().slice(0, 13) + ':00' : new Date().toISOString().slice(0, 10), wins: 3, losses: 1 }],
                combatEvents: [{ reportId: 123, at: '2026-08-08T12:00:00Z', result: 'victoire' }]
              }
            })
          }));
          return;
        }
        queueMicrotask(() => options.onload({
          status: 200,
          responseText: JSON.stringify({
            ok: true,
            connection: { status: 'ok', serverVersion: '2' },
            client: { currentVersion: '3.0.0-rc.12', minimumVersion: '3.0.0-rc.10', updateRequired: false },
            stats: {
              player: { spyReports: 182, combatReports: 205 },
              alliance: { spyReports: 1284, combatReports: 392 },
              global: { spyReports: 1510, combatReports: 490 },
              totalReports: 2000
            },
            evolution: {
              army: [
                { at: '2026-08-07T12:00:00Z', offense: 190000, defense: 120000 },
                { at: '2026-08-08T12:00:00Z', offense: 221404, defense: 110961 }
              ],
              mining: [
                { at: '2026-08-07T12:00:00Z', net: 1940 },
                { at: '2026-08-08T12:00:00Z', net: 2248 }
              ],
              combats: [
                { day: new Date(Date.now() - 86400000).toISOString().slice(0, 10), wins: 2, losses: 0 },
                { day: new Date().toISOString().slice(0, 10), wins: 3, losses: 1 }
              ]
            },
            currentPlayer: {
              id: 900001,
              name: 'Joueur Fixture',
              alliance: { id: 900002, name: 'Alliance Fixture' },
              knowledge: {
                identity: { status: 'fresh', detail: "À l'instant" },
                alliance: { status: 'fresh', detail: "À l'instant" },
                army: statusAnomaly
                  ? { status: 'stale', detail: 'À actualiser', reasonLabel: 'Combat postérieur', action: { path: '/armee', label: "Actualiser l'armée", icon: 'far fa-users-crown' } }
                  : { status: 'fresh', detail: "À l'instant" }
              }
            }
          })
        }));
        return;
      }
      simulationPayloads.push(payload);
      const results = Object.fromEntries(payload.requests.map((request, index) => {
        const reportKey = request.viewed_report_id ? `:${request.viewed_report_id}` : '';
        const key = `${request.attacker_id}:${request.target_id}${reportKey}`;
        const known = index === 0;
        const latestReportId = known ? 999998 : 999999;
        return [key, {
          report_id: latestReportId,
          target_id: request.target_id,
          target: { id: request.target_id, name: 'Ville', population: request.defender_population ?? 4598 },
          status: 'unknown', icon: '⚪', label: 'Composition inférée',
          inference: {
            composition: { soldats: 2759, lanciers: 1379, archers: 0, chevaliers: 460 },
            confidence: 'haute',
            origin: 'combat_reports'
          },
          attacker: { soldats: 4144, lanciers: 771, archers: 2173, chevaliers: 56, attack: 190000 },
          simulation: payload.mode === 'full'
            ? {
              attacker_attack: 190000, defender_defense: 120000, ratio: 1.583,
              worst_case: { defender_moral: 1.10, defender_defense: 130000 },
              best_case: { defender_moral: 0.90, defender_defense: 110000 },
              attacker_loss_rate: 0.007, defender_loss_rate: 0.02,
              attacker_losses: { soldats: 29, lanciers: 5, archers: 15, chevaliers: 1 },
              defender_losses: { soldats: 55, lanciers: 28, archers: 0, chevaliers: 9 },
              heal_cost: 1200, expected_loot: 3000, expected_net_after_glory: 300,
              weather: 'clear'
            }
            : undefined,
          intelligence: {
            newer: {
              origin: known ? 'personal' : 'community',
              report_id: latestReportId,
              occurred_at: '08/08/2026 21:30:00',
              target: {
                id: request.target_id,
                name: `Ville ${request.target_id}`,
                gold: 7123,
                population: request.defender_population ?? 4598,
                glwaare: 121,
                moral: 'haut'
              }
            },
            composition: known
              ? { kind: 'known', valid_at: '08/08/2026 20:00:00' }
              : { kind: 'inferred', valid_at: '08/08/2026 20:00:00', confidence: 'haute' }
          }
        }];
      }));
      queueMicrotask(() => options.onload({ status: 200, responseText: JSON.stringify({ ok: true, results }) }));
    }
  };
  window.fetch = async input => {
    const url = new URL(String(input), window.location.origin);
    const html = url.pathname === '/alliance' ? allianceHtml
      : url.pathname === '/classement/alliances' ? allianceRankingHtml
        : url.pathname === '/armee' ? armyHtml
          : url.pathname === '/mine' ? mineHtml
            : url.pathname === '/meteo' ? weatherHtml
              : url.pathname.includes('/plus_rm') ? ''
                : journalHtml();
    return { ok: true, status: 200, text: async () => html };
  };

  window.eval(script.replace('await import(url)', 'await globalThis.__import(url)'));
  await waitFor(() => window.document.querySelector('.wai-army-inferred')
    && window.document.querySelector('.wai-army-known')
    && window.document.querySelector('.wai-connection-ok'));

  let panel = window.document.querySelector('#wai-panel');
  assert.ok(panel);
  const nativeJournalToast = window.document.createElement('div');
  nativeJournalToast.className = 'toast fade show';
  window.document.body.append(nativeJournalToast);
  for (const toast of window.document.querySelectorAll('.toast')) {
    toast.classList.remove('show');
    toast.style.display = 'none';
  }
  assert.equal(nativeJournalToast.style.display, 'none');
  assert.equal(panel.matches('.toast'), false);
  assert.notEqual(panel.style.display, 'none');
  await waitFor(() => [...window.document.querySelectorAll('.wai-injected-report > .toast')]
    .every(toast => toast.classList.contains('show') && toast.style.display !== 'none'));
  nativeJournalToast.remove();
  assert.match(store.get('waar-alliance-intel:credential:v1'), /^[0-9a-f]{64}$/);
  assert.equal(registeredAllianceId, 900002);
  assert.equal(collectedArmy?.moral, 100);
  assert.equal(collectedArmy?.moral_progress, 50);
  assert.equal(collectedArmy?.boosted, true);
  assert.equal(collectedArmy?.barracks_level, 21);
  assert.equal(collectedArmy?.barracks_multiplier, 1.135);
  assert.equal(panel.querySelector('.wai-player-name').textContent, 'Joueur Fixture');
  assert.equal(panel.querySelector('.wai-player-alliance').textContent, 'Alliance Fixture');
  assert.equal(panel.querySelector('.wai-spy-count').textContent, '182');
  assert.equal(panel.querySelector('.wai-combat-count').textContent, '205');
  assert.equal(panel.querySelector('.wai-alliance-spy-count').textContent.replace(/\D/g, ''), '1284');
  assert.equal(panel.querySelector('.wai-alliance-combat-count').textContent, '392');
  assert.equal(panel.querySelector('.wai-global-report-count').textContent.replace(/\D/g, ''), '2000');
  assert.equal(panel.querySelector('.wai-knowledge-summary').textContent.trim(), 'Compte à jour');
  assert.equal(panel.querySelectorAll('.wai-knowledge-row').length, 0);
  assert.equal(panel.querySelectorAll('.wai-chart-svg').length, 3);
  assert.equal(panel.querySelectorAll('.wai-chart-line').length, 3);
  assert.ok(panel.querySelectorAll('.wai-combat-win').length >= 2);
  assert.ok(panel.querySelectorAll('.wai-combat-loss').length >= 1);
  const evolution = panel.querySelector('.wai-evolution');
  assert.equal(evolution.open, false);
  evolution.open = true;
  evolution.dispatchEvent(new window.Event('toggle'));
  await waitFor(() => store.get('waar-alliance-intel:evolution-expanded:v1') === true);
  const removedPanel = panel;
  removedPanel.remove();
  await waitFor(() => window.document.querySelector('#wai-panel') && window.document.querySelector('#wai-panel') !== removedPanel);
  panel = window.document.querySelector('#wai-panel');
  assert.equal(panel.querySelector('.wai-evolution').open, true);
  assert.equal(panel.querySelector('.wai-player-name').textContent, 'Joueur Fixture');
  const statsNav = window.document.querySelector('.wai-stats-nav-link');
  const nativeActive = window.document.querySelector('#menu_principal .nav-link.active');
  const normalContent = window.document.querySelector('#flashMessages');
  assert.ok(statsNav);
  assert.equal(statsNav.querySelector('span').textContent, 'Stats');
  assert.equal(statsCodeRequests, 0, 'detailed statistics are not downloaded at startup');
  panel.querySelector('.wai-chart-combats').click();
  await waitFor(() => chartConfigs.length === 3);
  assert.ok(window.document.querySelector('#wai-stats-view'));
  assert.equal(window.document.querySelector('.wai-detail-backdrop'), null);
  assert.ok(statsNav.classList.contains('active'));
  assert.ok(normalContent.hidden);
  assert.ok(!nativeActive.classList.contains('active'));
  assert.equal(detailPolls, 1);
  assert.equal(statsCodeRequests, 1);
  assert.match(window.document.querySelector('.wai-detail-summary').textContent, /Armée offensive.*221 404.*Combats enregistrés/s);
  assert.deepEqual(detailPeriods, ['7d']);
  assert.equal(window.document.querySelectorAll('.wai-range').length, 6);
  assert.equal(chartConfigs[2].type, 'bar');
  assert.equal(chartConfigs[2].options.plugins.title.text, 'Combats par heure');
  assert.ok(chartConfigs[2].data.datasets[0].data.some(value => value > 0));
  assert.ok(chartConfigs[2].data.datasets[1].data.some(value => value < 0));
  window.document.querySelector('.wai-range[data-period="14d"]').click();
  await waitFor(() => detailPolls === 2 && chartConfigs.length === 6);
  assert.deepEqual(detailPeriods, ['7d', '14d']);
  assert.equal(chartConfigs[5].options.plugins.title.text, 'Combats par jour');
  const destroyedBeforeClose = chartConfigs.length;
  window.document.querySelector('.wai-detail-close').click();
  assert.equal(window.document.querySelector('#wai-stats-view'), null);
  assert.equal(normalContent.hidden, false);
  assert.ok(nativeActive.classList.contains('active'));
  statsNav.click();
  await waitFor(() => chartConfigs.length === destroyedBeforeClose + 3);
  assert.equal(window.document.querySelectorAll('#wai-stats-view').length, 1);
  statsNav.click();
  assert.equal(window.document.querySelectorAll('#wai-stats-view').length, 1);
  window.document.querySelector('.wai-detail-close').click();
  statusAnomaly = true;
  await poll();
  await waitFor(() => panel.querySelectorAll('.wai-knowledge-row').length === 3);
  assert.equal(panel.querySelector('.wai-knowledge-summary'), null);
  assert.equal(panel.querySelectorAll('.wai-knowledge-fresh').length, 2);
  assert.equal(panel.querySelectorAll('.wai-knowledge-stale').length, 1);
  assert.equal(panel.querySelector('.wai-action')?.getAttribute('href'), 'https://waar.me/armee');
  panel.querySelector('.wai-collapse').click();
  await waitFor(() => panel.classList.contains('wai-panel-collapsed'));
  assert.equal(store.get('waar-alliance-intel:panel-collapsed:v1'), true);

  const spy = window.document.querySelector('.carte-jdb[waar-type="rm"]:not(.wai-injected-report)');
  assert.equal(spy.querySelectorAll('.wai-ingested').length, 1);
  assert.ok(spy.querySelector('.wai-ingested').classList.contains('fa-check-circle'));
  assert.ok(window.document.querySelector('.wai-newer-personal').classList.contains('fa-history'));
  assert.ok(window.document.querySelector('.wai-newer-community').classList.contains('fa-history'));
  assert.ok(window.document.querySelector('.wai-army-known').classList.contains('fas'));
  assert.ok(window.document.querySelector('.wai-army-inferred').classList.contains('fal'));
  assert.match(window.document.querySelector('.wai-newer-community').title, /communautaire plus récent/i);
  assert.match(window.document.querySelector('.wai-army-inferred').title, /confiance haute/i);

  const inlineSimulationLinks = [...window.document.querySelectorAll('.waar-report-sim-link')];
  assert.ok(inlineSimulationLinks.length > 0);
  for (const link of inlineSimulationLinks) {
    assert.equal(link.getAttribute('href'), '#wai-simulation');
    assert.equal(link.target, '');
    assert.ok(link.querySelector('.fa-crosshairs'));
    assert.match(link.getAttribute('aria-label'), /Simul/i);
  }
  assert.equal(window.document.querySelectorAll('.waar-npc-sim-link').length, 0);
  const combatSimulationLinks = [...window.document.querySelectorAll('.waar-combat-sim-link')];
  assert.ok(combatSimulationLinks.length > 0);
  for (const link of combatSimulationLinks) {
    assert.equal(link.getAttribute('href'), '#wai-simulation');
    assert.equal(link.target, '');
    assert.ok(link.querySelector('.fa-crosshairs'));
    assert.match(link.getAttribute('aria-label'), /Simul/i);
  }
  const combatSummaryRequests = simulationPayloads
    .filter(payload => payload.mode === 'summary')
    .flatMap(payload => payload.requests)
    .filter(request => !Object.hasOwn(request, 'viewed_report_id'));
  assert.ok(combatSummaryRequests.length > 0);

  assert.equal(window.document.querySelectorAll('.wai-injected-report').length, 1);
  assert.equal(window.document.querySelector('[data-wai-newer-for="999998"]'), null);
  assert.deepEqual(
    [...window.document.querySelectorAll('.wai-injected-report')].map(card => Number(card.dataset.waiNewerFor)),
    [999999]
  );
  const collaborativeReport = window.document.querySelector('.wai-injected-report');
  assert.ok(collaborativeReport.classList.contains('jdb-right'));
  assert.ok(collaborativeReport.querySelector(':scope > .toast.fade.show'));
  assert.equal(collaborativeReport.querySelector('.toast-header img').getAttribute('src'), '/img/journal/espionnage.png');
  assert.equal(collaborativeReport.querySelector('.toast-header img').getAttribute('alt'), "Rapport d'espionnage");
  assert.match(collaborativeReport.querySelector('.toast-header strong').textContent, /Rapport d'espionnage de Ville/);
  assert.match(collaborativeReport.querySelector('.toast-header strong a').getAttribute('href'), /\/profil\/\d+$/);
  assert.ok(collaborativeReport.querySelector('.wai-collaborative-report-icon.fa-project-diagram'));
  assert.doesNotMatch(collaborativeReport.querySelector('.toast-header').textContent, /Rapport WAI plus récent|communautaire|personnel/i);
  assert.match(collaborativeReport.querySelector('.jdb-date').textContent, /^il y a \d+ j$/);
  assert.match(collaborativeReport.querySelector('.jdb-date').dataset.originalTitle, /^08\/08\/2026 21:30:00$/);
  assert.match(collaborativeReport.querySelector('.toast-body').textContent, /7[\s\u202f]123 or, 4[\s\u202f]598 pop, 121 Glwaare, Le moral de ses troupes est haut !/);
  assert.equal(collaborativeReport.querySelector('.wai-collaborative-report-note').textContent, 'Rapport collaboratif');
  assert.ok(collaborativeReport.querySelector('.wai-collaborative-report-note').classList.contains('text-muted'));
  const personalReport = window.document.querySelector('.carte-jdb[waar-type="rm"] [waar-dismiss$="/2001"]')?.closest('.carte-jdb');
  assert.equal(personalReport.dataset.waiObsolete, undefined);
  assert.equal(personalReport.querySelector('.toast-body').hidden, false);
  const obsolete = window.document.querySelector('.carte-jdb[waar-type="rm"] [waar-dismiss$="/2002"]')?.closest('.carte-jdb');
  assert.equal(obsolete.dataset.waiObsolete, '1');
  assert.match(obsolete.querySelector('.toast-header strong').textContent, /Rapport obsolète/);
  assert.equal(obsolete.querySelector('.toast-body').hidden, true);

  inlineSimulationLinks[0].click();
  await waitFor(() => !panel.querySelector('.wai-simulation-details').disabled);
  assert.equal(window.document.querySelector('#wai-stats-view'), null);
  panel.querySelector('.wai-simulation-details').click();
  await waitFor(() => window.document.querySelectorAll('.wai-combat-card').length === 2);
  assert.ok(window.document.querySelector('.wai-combat-card-unfavorable'));
  assert.ok(window.document.querySelector('.wai-combat-card-favorable'));
  assert.notEqual(
    window.document.querySelector('.wai-combat-card-unfavorable .wai-combat-side-b .wai-combat-score strong').textContent,
    window.document.querySelector('.wai-combat-card-favorable .wai-combat-side-b .wai-combat-score strong').textContent,
  );
  assert.equal(window.document.querySelector('.wai-combat-card-unfavorable .wai-combat-card-header strong').textContent, 'Pire cas — moral 1,1');
  assert.equal(window.document.querySelector('.wai-combat-card-favorable .wai-combat-card-header strong').textContent, 'Meilleur cas — moral 0,9');
  assert.equal(window.document.querySelectorAll('.wai-unit-row').length, 16);
  const attackerCardText = window.document.querySelector('.wai-combat-card-unfavorable .wai-combat-side-a').textContent;
  assert.match(attackerCardText, /4\s*144/);
  assert.match(attackerCardText, /771/);
  assert.match(attackerCardText, /2\s*173/);
  assert.match(attackerCardText, /56/);
  assert.doesNotMatch(attackerCardText, /Soldats\s*0/);
  assert.match(window.document.querySelector('.wai-simulation-note').textContent, /combats partagés|compositions-types/i);

  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal(spy.querySelectorAll('[data-wai-indicator="ingested"]').length, 1);
  assert.equal(spy.querySelectorAll('[data-wai-indicator="newer"]').length, 1);
  assert.equal(spy.querySelectorAll('[data-wai-indicator="composition"]').length, 1);
  const conflictCard = window.document.querySelector(`.carte-jdb[waar-type="rc"] [waar-dismiss$="/${conflictedReportId}"]`)?.closest('.carte-jdb');
  assert.ok(conflictCard);
  assert.equal(conflictCard.querySelector('.wai-ingested'), null);
  assert.ok([...window.document.querySelectorAll('.carte-jdb[waar-type="rc"]')].some(card => card.querySelector('.wai-ingested')));
  dom.window.close();
});

test('affiche une composition d’armée en anneau sous le formulaire sans doublon', async () => {
  let activeArmyHtml = armyCompositionHtml();
  const dom = new JSDOM(activeArmyHtml, { url: 'https://waar.me/armee', runScripts: 'outside-only' });
  const { window } = dom;
  installModuleLoader(window);
  const store = new Map([['waar-alliance-intel:credential:v1', 'a'.repeat(64)]]);
  const chartConfigs = [];
  let destroyedCharts = 0;
  let poll = null;
  window.Chart = class {
    constructor(_canvas, config) { this.config = config; chartConfigs.push(config); }
    destroy() { destroyedCharts += 1; }
  };
  window.setInterval = (callback, delay) => (delay === 120000 && (poll = callback), 0);
  window.GM = {
    getValue: async (key, fallback) => store.has(key) ? store.get(key) : fallback,
    setValue: async (key, value) => store.set(key, value),
    notification: () => {},
    xmlHttpRequest(options) {
      if (respondToModuleRequest(options)) return;
      const payload = JSON.parse(options.data);
      const path = new URL(options.url).pathname;
      if (/\/register$/.test(path)) {
        queueMicrotask(() => options.onload({
          status: 200,
          responseText: JSON.stringify({ ok: true, registered: false, source_player_id: 900001, alliance_key: 'id:900002' }),
        }));
        return;
      }
      if (/\/(?:waar-)?ingest$/.test(path)) {
        queueMicrotask(() => options.onload({
          status: 200, finalUrl: options.url,
          responseText: JSON.stringify({
            ok: true,
            results: payload.events.map(event => ({ event_id: event.event_id, status: 'ingested' })),
          }),
        }));
        return;
      }
      queueMicrotask(() => options.onload({
        status: 200,
        responseText: JSON.stringify({
          ok: true,
          connection: { status: 'ok', serverVersion: '2' },
          currentPlayer: {
            id: 900001,
            name: 'Joueur Fixture',
            alliance: { id: 900002, name: 'Alliance Fixture' },
            knowledge: {
              identity: { status: 'fresh' },
              alliance: { status: 'fresh' },
              army: { status: 'fresh' },
            },
          },
          stats: {},
          evolution: {},
        }),
      }));
    },
  };
  window.fetch = async input => {
    const url = new URL(String(input), window.location.origin);
    const html = url.pathname === '/alliance' ? allianceHtml
      : url.pathname === '/classement/alliances' ? allianceRankingHtml
        : url.pathname === '/armee' ? activeArmyHtml
          : url.pathname === '/mine' ? mineHtml
            : url.pathname === '/meteo' ? weatherHtml
              : url.pathname.includes('/plus_rm') ? ''
                : journalHtml();
    return { ok: true, status: 200, text: async () => html };
  };

  window.eval(script.replace('await import(url)', 'await globalThis.__import(url)'));
  await waitFor(() => chartConfigs.length === 1 && window.document.querySelector('#wai-army-composition'));

  const section = window.document.querySelector('#wai-army-composition');
  const form = window.document.querySelector('form[action$="/armee/acheter"]');
  const chart = chartConfigs[0];
  assert.equal(section.previousElementSibling, form);
  assert.equal(chart.type, 'doughnut');
  assert.deepEqual([...chart.data.labels], ['Lanciers', 'Chevaliers']);
  assert.deepEqual([...chart.data.datasets[0].data], [106, 99]);
  assert.equal(section.querySelector('.wai-army-composition-total strong').textContent, '205');
  assert.equal(section.querySelector('.wai-army-composition-total span').textContent, 'unités');
  assert.equal(section.querySelectorAll('.wai-army-composition-legend li').length, 4);
  assert.match(section.querySelector('[data-unit="soldats"]').textContent, /0\s*0\s*%/);
  assert.match(section.querySelector('[data-unit="lanciers"]').textContent, /106\s*51,7\s*%/);
  assert.match(chart.options.plugins.tooltip.callbacks.label({ dataIndex: 0 }), /Lanciers : 106 unités \(51,7 %\)/);
  assert.equal(chart.options.plugins.tooltip.callbacks.afterLabel, undefined);
  assert.match(section.querySelector('[data-unit="lanciers"] .wai-army-composition-advice').textContent, /subir d’attaques chaque heure/);
  assert.match(section.querySelector('[data-unit="chevaliers"] .wai-army-composition-advice').textContent, /lancer d’attaques chaque heure/);
  assert.equal(section.querySelector('[data-unit="soldats"] .wai-army-composition-advice'), null);

  const mutation = window.document.createElement('span');
  window.document.body.append(mutation);
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal(chartConfigs.length, 1);
  assert.equal(window.document.querySelectorAll('#wai-army-composition').length, 1);

  activeArmyHtml = armyCompositionHtml(100, 0);
  await poll();
  await waitFor(() => chartConfigs.length === 2);
  assert.equal(destroyedCharts, 1);
  assert.equal(section.querySelector('.wai-army-composition-total strong').textContent, '100');
  assert.deepEqual([...chartConfigs[1].data.datasets[0].data], [100]);
  assert.match(section.querySelector('[data-unit="lanciers"] .wai-army-composition-advice').textContent, /subir d’attaques chaque heure/);
  dom.window.close();
});

test('enrichit Attaquer et un profil, parcourt la pagination AJAX et reprend après une erreur réseau', async () => {
  const attackHtml = `${idOnlyAccountMenu}<table><tbody><tr id="target-row">
    <td><a href="/profil/910001">Cible Fixture</a></td>
    <td><a href="/attaquer/910001">Attaquer</a></td>
  </tr><tr id="unknown-target-row">
    <td><a href="/profil/910002">Cible Sans Preuve</a></td>
    <td><a href="/attaquer/910002">Attaquer</a></td>
  </tr></tbody></table>`;
  const navigationErrors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => navigationErrors.push(error));
  const dom = new JSDOM(attackHtml, { url: 'https://waar.me/profil/910001', runScripts: 'outside-only', virtualConsole });
  const { window } = dom;
  installModuleLoader(window);
  const store = new Map([['waar-alliance-intel:credential:v1', 'a'.repeat(64)]]);
  let poll = null;
  let plusRequests = 0;
  let simulationFails = true;
  let simulationRequests = 0;
  let statusFails = false;
  let statusSourcePlayer = null;
  let activeAllianceHtml = allianceHtml.replace(accountMenu, idOnlyAccountMenu);
  const registrationKeys = [];
  window.console.warn = () => {};
  window.Chart = class { destroy() {} };
  window.setInterval = (callback, delay) => (delay === 120000 && (poll = callback), 0);
  window.GM = {
    getValue: async (key, fallback) => store.has(key) ? store.get(key) : fallback,
    setValue: async (key, value) => store.set(key, value),
    notification: () => {},
    xmlHttpRequest(options) {
      if (respondToModuleRequest(options)) return;
      const payload = JSON.parse(options.data);
      if (/\/register$/.test(new URL(options.url).pathname)) {
        const allianceKey = payload.source_alliance.id
          ? `id:${payload.source_alliance.id}`
          : `solo:${payload.source_player.id}`;
        registrationKeys.push(allianceKey);
        queueMicrotask(() => options.onload({
          status: 200,
          responseText: JSON.stringify({ ok: true, registered: false, source_player_id: 900001, alliance_key: allianceKey }),
        }));
        return;
      }
      if (/\/(?:waar-)?ingest$/.test(new URL(options.url).pathname)) {
        queueMicrotask(() => options.onload({
          status: 200, finalUrl: options.url,
          responseText: JSON.stringify({
            ok: true,
            results: payload.events.map(event => ({ event_id: event.event_id, status: 'ingested' })),
          }),
        }));
        return;
      }
      if (/\/(?:waar-)?status$/.test(new URL(options.url).pathname)) {
        statusSourcePlayer = payload.source_player;
        if (statusFails) {
          queueMicrotask(options.onerror);
          return;
        }
        queueMicrotask(() => options.onload({
          status: 200,
          responseText: JSON.stringify({
            ok: true,
            connection: { status: 'ok', serverVersion: '2' },
            client: { currentVersion: '3.0.0-rc.12' },
            stats: { player: {}, alliance: {}, global: {}, totalReports: 0 },
            currentPlayer: {
              id: 900001,
              name: 'Joueur Fixture',
              alliance: { id: 900002, name: 'Alliance Fixture' },
              knowledge: {},
            },
          }),
        }));
        return;
      }
      simulationRequests += 1;
      if (simulationFails) {
        queueMicrotask(options.onerror);
        return;
      }
      const results = Object.fromEntries(payload.requests.map(request => {
        const hasEvidence = request.target_id === 910001;
        return [`${request.attacker_id}:${request.target_id}`, {
          attacker_id: request.attacker_id,
          target_id: request.target_id,
          target: { id: request.target_id, name: 'Cible Fixture', population: 1000 },
          status: hasEvidence ? 'safe' : 'unknown',
          icon: hasEvidence ? '🟢' : '⚪',
          label: hasEvidence ? 'Simulation disponible' : 'Renseignement indisponible',
          inference: hasEvidence
            ? { composition: { soldats: 1000, lanciers: 0, archers: 0, chevaliers: 0 }, confidence: 'moyenne', origin: 'combat_reports' }
            : { composition: null, confidence: null, origin: 'no_combat_evidence' },
          simulation: hasEvidence ? { defender_defense: 6000, weather: 'clear' } : null,
        }];
      }));
      queueMicrotask(() => options.onload({ status: 200, responseText: JSON.stringify({ ok: true, results }) }));
    },
  };
  window.fetch = async input => {
    const url = new URL(String(input), window.location.origin);
    if (url.pathname.includes('/plus_rm')) plusRequests += 1;
    const html = url.pathname === '/alliance' ? activeAllianceHtml
      : url.pathname === '/classement/alliances' ? allianceRankingHtml.replace(accountMenu, idOnlyAccountMenu)
        : url.pathname === '/armee' ? armyHtml.replace(accountMenu, idOnlyAccountMenu)
          : url.pathname === '/mine' ? mineHtml.replace(accountMenu, idOnlyAccountMenu)
            : url.pathname === '/meteo' ? weatherHtml.replace(accountMenu, idOnlyAccountMenu)
              : url.pathname.includes('/plus_rm') ? ''
                : idOnlyAccountMenu;
    return { ok: true, status: 200, text: async () => html };
  };

  window.eval(script.replace('await import(url)', 'await globalThis.__import(url)'));
  await waitFor(() => simulationRequests > 0 && !window.document.querySelector('#target-row').dataset.waarAttackSimLoading);
  assert.equal(window.document.querySelector('.waar-attack-sim-link'), null);
  assert.ok(plusRequests >= 1);

  simulationFails = false;
  await poll();
  await waitFor(() => window.document.querySelector('.waar-attack-sim-link'));
  const row = window.document.querySelector('#target-row');
  const link = row.querySelector('.waar-attack-sim-link');
  assert.equal(new URL(link.href).searchParams.get('weather'), 'clear');
  assert.ok(link.querySelector('.fa-crosshairs'));
  assert.match(link.getAttribute('aria-label'), /Simul/i);
  assert.equal(row.querySelector('.waar-attack-npc-link'), null);
  const unknownLink = window.document.querySelector('#unknown-target-row .waar-attack-sim-link');
  assert.equal(unknownLink.getAttribute('href'), null);
  assert.equal(unknownLink.getAttribute('aria-disabled'), 'true');
  await waitFor(() => row.querySelector('.waar-profile-sim-link'));
  const profileLink = row.querySelector('.waar-profile-sim-link');
  assert.equal(profileLink.getAttribute('href'), '#wai-simulation');
  assert.ok(profileLink.querySelector('.fa-crosshairs'));
  assert.match(profileLink.getAttribute('aria-label'), /Simul/i);
  await poll();
  assert.equal(window.document.querySelectorAll('.waar-attack-sim-link').length, 2);
  assert.equal(row.querySelectorAll('.waar-attack-npc-link').length, 0);
  assert.equal(row.querySelectorAll('.waar-profile-sim-link').length, 1);
  assert.deepEqual(statusSourcePlayer, { id: 900001, name: null });
  assert.equal(window.document.querySelector('.wai-player-name').textContent, 'Joueur Fixture');
  assert.deepEqual(registrationKeys, ['id:900002']);

  statusFails = true;
  await poll();
  await waitFor(() => window.document.querySelector('.wai-connection-unavailable'));
  assert.equal(window.document.querySelector('.wai-player-name').textContent, 'API indisponible');
  activeAllianceHtml = idOnlyAccountMenu;
  statusFails = false;
  await poll();
  assert.deepEqual(registrationKeys, ['id:900002', 'solo:900001']);
  assert.equal(navigationErrors.length, 0, 'alliance transition resumes without navigating or another MP');
  dom.window.close();
});

for (const scenario of ['absent', 'legacy401', 'legacy403', 'pending']) test(`onboarding automatique ${scenario} : refus visible et secours dans WAI`, async () => {
  const dom = new JSDOM(accountMenu, { url: 'https://waar.me/classement', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const menus = [];
  let calls = 0;
  const store = new Map();
  if (scenario.startsWith('legacy')) store.set('waar-alliance-intel:credential:v1', 'a'.repeat(64));
  if (scenario === 'pending') {
    store.set('waar-alliance-intel:credential:v1:900001', 'a'.repeat(64));
    store.set('waar-alliance-intel:activation:v1:900001', { candidate: 'b'.repeat(64) });
  }
  window.Chart = class { destroy() {} };
  window.console.warn = () => {};
  window.setInterval = () => 0;
  window.alert = () => { throw new Error('Aucune alerte attendue'); };
  Object.defineProperty(window.navigator, 'locks', { value: { request: async (_name, _options, callback) => callback({}) } });
  window.fetch = async () => ({ ok: true, text: async () => accountMenu });
  window.GM = {
    getValue: async (key, fallback) => store.get(key) ?? fallback,
    setValue: async (key, value) => { store.set(key, value); },
    notification: () => {},
    registerMenuCommand: (label, callback) => { menus.push({ label, callback }); },
    xmlHttpRequest: options => {
      calls++;
      if (new URL(options.url).pathname === '/v1/modules' && scenario.startsWith('legacy')) {
        options.onload({ status: scenario === 'legacy401' ? 401 : 403, finalUrl: options.url,
          responseText: JSON.stringify({ error: { code: 'forbidden_scope' } }) });
        return;
      }
      assert.match(options.url, /activation\/request$/);
      assert.equal(window.document.querySelector('.wai-connection').textContent, 'Configuration');
      assert.ok(window.document.querySelector('.wai-connection .fa-spin'));
      assert.equal(window.document.querySelector('dialog'), null);
      options.onload({ status: 403, responseText: JSON.stringify({ error: { code: 'activation_account_blocked', message: 'Compte bloqué <b>fixture</b>' } }) });
    }
  };
  window.eval(script);
  await waitFor(() => window.document.querySelector('.wai-onboarding-message')?.textContent.includes('Compte bloqué'));
  assert.equal(calls, scenario.startsWith('legacy') ? 4 : 1);
  assert.equal(store.has('waar-alliance-intel:credential:v1'), scenario.startsWith('legacy'));
  assert.deepEqual(menus, []);
  assert.equal(window.document.querySelector('.wai-onboarding-actions').hidden, false);
  assert.match(window.document.querySelector('.wai-resume-activation').textContent, /Reprendre/);
  assert.equal(window.document.querySelector('.wai-onboarding-message').textContent, 'Compte bloqué <b>fixture</b>');
  assert.equal(window.document.querySelector('.wai-onboarding-message b'), null);
  assert.doesNotMatch(window.document.querySelector('.wai-player-name').textContent, /API indisponible/);
  let prompted = false;
  window.prompt = () => { prompted = true; return null; };
  window.document.querySelector('.wai-import-credential').click();
  assert.equal(prompted, true, 'the in-panel fallback actually opens the operator import');
  dom.window.close();
});

test('staging without a credential offers manual import and does not call the API', async () => {
  const build = spawnSync(process.execPath, ['tools/build-userscript.mjs', '--staging'], {
    cwd: root, env: { ...process.env, WAI_STAGING_BUILD_NUMBER: '0' }, encoding: 'utf8'
  });
  assert.equal(build.status, 0, build.stderr);
  const stagingScript = fs.readFileSync(path.join(root, 'dist/staging/waar-wai-collector.user.js'), 'utf8');
  const dom = new JSDOM(accountMenu, { url: 'https://waar.me/classement', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  window.Chart = class { destroy() {} };
  window.setInterval = () => 0;
  window.alert = () => { throw new Error('No alert expected'); };
  window.GM = {
    getValue: async (_key, fallback) => fallback,
    setValue: async () => { throw new Error('No credential may be stored'); },
    xmlHttpRequest: () => { throw new Error('No API request without a credential'); },
    notification: () => {}
  };
  window.eval(stagingScript);
  await waitFor(() => window.document.querySelector('.wai-onboarding-actions')?.hidden === false);
  assert.match(window.document.querySelector('.wai-onboarding-message').textContent, /administrateur/);
  assert.equal(window.document.querySelector('.wai-resume-activation').hidden, true);
  assert.equal(window.document.querySelector('.wai-import-credential').hidden, false);
  dom.window.close();
});

test('affiche explicitement un joueur non connecté sans fabriquer de pseudo', async () => {
  const dom = new JSDOM('<main>Page publique Waar</main>', {
    url: 'https://waar.me/classement',
    runScripts: 'outside-only',
  });
  const { window } = dom;
  window.Chart = class { destroy() {} };
  window.setInterval = () => 0;
  window.GM = {
    getValue: async (_key, fallback) => fallback,
    setValue: async () => {},
    notification: () => {},
    xmlHttpRequest() { throw new Error('aucun appel API attendu'); },
  };

  window.eval(script);
  await waitFor(() => window.document.querySelector('.wai-player-name')?.textContent === 'Joueur non connecté');
  assert.equal(window.document.querySelector('.wai-player-name').textContent, 'Joueur non connecté');
  dom.window.close();
});
