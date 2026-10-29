import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, webcrypto } from 'node:crypto';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const root = path.resolve(import.meta.dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const source = read('modules/admin.mjs');
const manager = read('src/runtime/module-manager.js');
const sha256 = createHash('sha256').update(source).digest('hex');
const descriptor = { id: 'wai-admin', version: '0.6.1', host_contract_version: 2, sha256, role: 'maintainer' };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

for (const staleResult of ['before', 'after', 'error']) {
  test(`admin navigation ignores stale player response (${staleResult})`, async () => {
    const dom = new JSDOM('<div id="contenu_connecte"><nav id="menu_principal"><a class="nav-link active">Journal</a></nav><div id="menu_joueur"></div><article id="native">Waar</article><article id="already-hidden" hidden></article></div><main></main>', { url: 'https://waar.me/', runScripts: 'dangerously' });
    const { window } = dom;
    const root = window.document.querySelector('main');
    const controller = new window.AbortController();
    const reads = [], writes = [];
    window.confirm = () => true;
    window.prompt = () => '';
    const module = window.eval(source.replace('export default module;', 'module;'));
    const cleanup = await module.mount({
      contractVersion: 2, root, signal: controller.signal, playerId: 900001, role: 'maintainer',
      getProof: async () => ({ playerId: 900001, role: 'maintainer' }),
      request: (operation, options) => {
        if (operation === 'mutate') { writes.push(options.body); return Promise.resolve({ ok: true }); }
        return new Promise((resolve, reject) => reads.push({ query: options.query, resolve, reject }));
      }
    });
    try {
      root.querySelector('.wai-admin-poc-toggle').click();
      window.document.querySelector('[data-section="alliances"]').click();
      assert.equal(reads.length, 2, 'navigation starts its own request immediately');
      assert.equal(reads[0].query.days, 30);
      assert.equal(reads[1].query.section, 'alliances');
      const response = (section, item) => ({ section, counts: { blocked_players: 0, denied_alliances: 0, responsibles: 1 }, items: [item], next_cursor: null });
      const stale = () => staleResult === 'error'
        ? reads[0].reject(new Error('Obsolete request failed'))
        : reads[0].resolve(response('players', { player_id: '123', player_name: 'Old player', blocked: false, version: '0' }));
      if (staleResult === 'before') {
        stale(); await tick();
        assert.equal(window.document.querySelector('.wai-admin-row'), null);
      }
      reads[1].resolve(response('alliances', { alliance_id: '456', alliance_name: 'Current alliance', blocked: false, version: '0' }));
      await tick();
      if (staleResult !== 'before') { stale(); await tick(); }
      assert.match(window.document.querySelector('.wai-admin-content').textContent, /Current alliance/);
      assert.doesNotMatch(window.document.body.textContent, /Old player|Obsolete request failed/);
      window.document.querySelector('.wai-admin-row button').click();
      await tick();
      assert.equal(writes.length, 1);
      assert.equal(writes[0].action, 'alliance_access');
      assert.equal(writes[0].target_id, 456);
      const view=window.document.querySelector('.wai-admin-view');
      assert.equal(view.parentElement.id, 'contenu_connecte');
      assert.equal(root.querySelector('.wai-admin-view'), null);
      assert.equal(window.document.querySelector('#native').hidden, true);
      window.document.querySelector('.wai-admin-back').click();
      assert.equal(view.isConnected, false);
      assert.equal(window.document.querySelector('#native').hidden, false);
      assert.equal(window.document.querySelector('#already-hidden').hidden, true);
      root.querySelector('.wai-admin-poc-toggle').click();
      window.document.dispatchEvent(new window.Event('wai:content-view-opening'));
      assert.equal(view.isConnected, false);
      assert.equal(window.document.querySelector('#native').hidden, false);
      root.querySelector('.wai-admin-poc-toggle').click();
      controller.abort();
      assert.equal(view.isConnected, false);
      assert.equal(window.document.querySelector('#native').hidden, false);
    } finally { controller.abort(); cleanup(); window.close(); }
  });
}

test('admin dashboard charts reports and opens player activity', async () => {
  const dom = new JSDOM('<div id="contenu_connecte"><nav id="menu_principal"></nav><div id="menu_joueur"></div><article>Waar</article></div><main></main>', { url: 'https://waar.me/', runScripts: 'dangerously' });
  const { window } = dom, root = window.document.querySelector('main'), controller = new window.AbortController();
  const module = window.eval(source.replace('export default module;', 'module;'));
  const daily = [{ day: '2026-09-22', combat: 1, spy: 2, snapshots: 2 }, { day: '2026-09-23', combat: 2, spy: 1, snapshots: 3 }, { day: '2026-09-24', combat: 3, spy: 4, snapshots: 1 }];
  const traffic = [{ day: '2026-09-22', total: 8, in: 2, out: 5, errors: 1 }, { day: '2026-09-23', total: 10, in: 3, out: 6, errors: 1 }, { day: '2026-09-24', total: 14, in: 4, out: 8, errors: 2 }];
  const served = [{ day: '2026-09-22', estimate: 0, simulation: 1, stats: 2 }, { day: '2026-09-23', estimate: 1, simulation: 2, stats: 1 }, { day: '2026-09-24', estimate: 2, simulation: 3, stats: 2 }];
  const minutes = Array.from({ length: 60 }, (_, index) => ({ at: new Date(Date.UTC(2026, 8, 24, 12, index)).toISOString() }));
  const activity = { minutes: 60,
    traffic: minutes.map((row, index) => ({ ...row, total: index === 59 ? 6 : 0, in: index === 59 ? 2 : 0, out: index === 59 ? 3 : 0, errors: index === 59 ? 1 : 0 })),
    ingestions: minutes.map((row, index) => ({ ...row, combat: index === 59 ? 2 : 0, spy: index === 59 ? 1 : 0, snapshots: index === 59 ? 1 : 0 })),
    served: minutes.map((row, index) => ({ ...row, estimate: index === 59 ? 1 : 0, simulation: index === 59 ? 2 : 0, stats: index === 59 ? 1 : 0 })) };
  const queries = [];
  const cleanup = await module.mount({
    contractVersion: 2, root, signal: controller.signal, playerId: 900001, role: 'maintainer',
    getProof: async () => ({ playerId: 900001, role: 'maintainer' }),
    request: async (operation, options) => {
      if (operation === 'state') return { ok: true, section: 'players', counts: { blocked_players: 0, denied_alliances: 0, responsibles: 1 }, items: [{ player_id: 900001, player_name: 'Fixture', blocked: false, version: '0' }], next_cursor: null };
      queries.push(options.query);
      return options.query.player_id ? { ok: true, scope: 'player', playerId: 900001, identity: { name: 'Fixture', alliance: 'Test', clientVersion: '3.0.0-test', lastSeenAt: '2026-09-24T12:00:00Z' }, totals: { combat: 5, spy: 5 }, daily, usage: [{ day: '2026-09-24', status: 2, ingest: 1 }], versions: [{ version: '3.0.0-test', requests: 2, firstSeenAt: '2026-09-23T12:00:00Z', lastSeenAt: '2026-09-24T12:00:00Z' }], ips: [{ ip: '203.0.113.10', requests: 2, firstSeenAt: '2026-09-23T12:00:00Z', lastSeenAt: '2026-09-24T12:00:00Z' }], ip_capture_enabled: true }
        : { ok: true, scope: 'global', totals: { combat: 5, spy: 5 }, daily, traffic, served, activity, recentErrors10m: true, users: { installed: 3, active30: 2, requests30: 9 }, ip_capture_enabled: true };
    }
  });
  try {
    root.querySelector('.wai-admin-poc-toggle').click();await tick();
    assert.equal(window.document.querySelectorAll('.wai-admin-overview-card').length, 3);
    assert.match(window.document.querySelector('.wai-admin-view').textContent, /Hits API.*Ingestions.*Trames servies/s);
    assert.deepEqual([...window.document.querySelectorAll('.wai-admin-card-heading strong')].map(node => node.textContent), ['6','4','4']);
    assert.match(window.document.querySelector('.wai-admin-dashboard').textContent, /60 derni/);
    assert.equal(window.document.querySelectorAll('.wai-admin-recent-error').length, 1);
    assert.match(window.document.querySelector('.wai-admin-recent-error strong').getAttribute('aria-label'), /erreur.*dix dernières minutes/);
    const lines = [...window.document.querySelectorAll('.wai-admin-chart path.wai-admin-chart-line')];
    assert.equal(lines.length, 10);
    assert.match(window.document.querySelector('.wai-admin-dashboard').textContent, /Estimations/);
    assert.ok(lines.every(line => line.getAttribute('d').includes(' Q ')));
    assert.equal(window.document.querySelectorAll('.wai-admin-chart-grid').length, 0);
    assert.equal(window.document.querySelectorAll('.wai-admin-chart circle,.wai-admin-chart text,.wai-admin-chart line').length, 0);
    const errorArea = window.document.querySelector('.wai-admin-chart-error-area');
    assert.equal(window.document.querySelectorAll('.wai-admin-chart-error-area').length, 1);
    assert.equal(errorArea.parentElement.firstElementChild, errorArea, 'the red area stays behind every line');
    assert.equal(errorArea.nextElementSibling.getAttribute('stroke'), '#c33b4b', 'the red line stays behind the other lines');
    assert.match(errorArea.getAttribute('d'), / Z$/);
    assert.equal(window.document.querySelector('.wai-admin-chart-key span').style.getPropertyValue('--series-color'), '#17212d');
    window.document.querySelector('.wai-admin-chart-open').click();await tick();
    assert.equal(window.document.querySelectorAll('.wai-admin-chart-axis').length, 3);
    assert.equal(window.document.querySelectorAll('.wai-admin-chart-marker').length, 1);
    assert.equal(window.document.querySelectorAll('.wai-admin-chart text').length, 6);
    assert.equal(window.document.querySelectorAll('.wai-admin-chart polyline').length, 4);
    const detailChart = window.document.querySelector('.wai-admin-chart-panel .wai-admin-chart');
    detailChart.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 180 });
    detailChart.parentElement.getBoundingClientRect = () => ({ left: 0, top: 0, width: 620, height: 210 });
    detailChart.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 576, clientY: 90 }));
    assert.match(detailChart.parentElement.querySelector('.wai-admin-chart-tooltip').textContent, /2026-09-24.*Total : 14.*Erreurs : 2/s);
    const period = window.document.querySelector('[aria-label="Période des statistiques"]');
    assert.equal(period.getAttribute('role'), 'group');
    assert.deepEqual([...period.querySelectorAll('button')].map(button => button.textContent), ['7 j','30 j','90 j']);
    assert.equal(period.querySelector('[data-days="30"]').getAttribute('aria-current'), 'true');
    period.querySelector('[data-days="90"]').click();await tick();
    assert.deepEqual(queries.slice(0, 3).map(query => query.days), [30, 30, 90]);
    assert.equal(window.document.querySelector('.wai-admin-chart').getAttribute('aria-label'), 'Hits API · 90 jours');
    const selectedPeriod = window.document.querySelector('[aria-label="Période des statistiques"]');
    assert.equal(selectedPeriod.querySelector('[data-days="90"]').getAttribute('aria-current'), 'true');
    selectedPeriod.querySelector('[data-days="90"]').click();await tick();
    assert.equal(queries.length, 3, 'clicking the active period does not reload the chart');
    window.document.querySelector('[data-section="players"]').click();await tick();
    window.document.querySelector('.wai-admin-row button').click();await tick();
    assert.match(window.document.querySelector('.wai-admin-view').textContent, /3\.0\.0-test/);
    assert.match(window.document.querySelector('.wai-admin-view').textContent, /203\.0\.113\.10/);
  } finally { controller.abort();cleanup();window.close(); }
});

test('Operations keeps context, explains uncertainty and replays one reminder intention safely', async () => {
  const dom = new JSDOM('<div id="contenu_connecte"><nav id="menu_principal"></nav><div id="menu_joueur"></div><article>Waar</article></div><main></main>', { url: 'https://waar.me/', runScripts: 'dangerously' });
  const { window } = dom, root = window.document.querySelector('main'), controller = new window.AbortController();
  Object.defineProperty(window, 'crypto', { value: webcrypto });
  const module = window.eval(source.replace('export default module;', 'module;'));
  const calls = [], confirmations = [];
  const operations = { ok: true, schema_version: 1, generated_at: '2026-09-26T10:00:00Z', target: { version: '3.1.0-rc.2', url: 'https://static.waar-tools.fr/wai/waar-wai-collector.user.js' }, category: 'updates', period: '24h', total: 2, confirmed_outdated: 1, ghost_count: 0, next_cursor: 'next',
    coverage: { started_at: '2026-09-20T00:00:00Z', available: true, recovery_available: true, last_error_gap: null, onboarding: 'prospective', errors: 'prospective', historical_challenges: 'not_reconstructable' },
    availability: { updates: { available: true, reason: null }, ghosts: { available: null, reason: 'not_checked' }, errors: { available: null, reason: 'not_checked' } },
    items: [
      { player_id: 810001, player_name: 'Fixture Alpha', client_version: '3.0.0', version_at: '2026-09-25T12:00:00Z', last_activity_at: '2026-09-26T09:00:00Z', state: 'outdated', reminder_state: null, retry_after: null, reminder_available: true, reason: null },
      { player_id: 810002, player_name: 'Fixture Beta', client_version: null, version_at: null, last_activity_at: '2026-09-25T09:00:00Z', state: 'unknown', reminder_state: null, retry_after: null, reminder_available: false, reason: 'unknown' }
    ] };
  const categoryReply = query => query.category === 'ghosts' ? { ...operations, category: 'ghosts', total: 100, ghost_count: 2, next_cursor: null, items: [{ player_id: 810010, player_name: 'Fixture Ghost', evidence: 'unconfirmed', stage: 'credential_missing', first_sent_at: null, delivery_confirmed_at: null, last_sent_at: null, uncertain_at: '2026-09-25T08:00:00Z', origin: 'activation' }] }
    : query.category === 'errors' ? { ...operations, category: 'errors', total: 1, next_cursor: null, items: [{ player_id: 810020, last_24h: 3, last_7d: 4, errors_4xx: 2, errors_5xx: 1, first_at: '2026-09-25T08:00:00Z', last_at: '2026-09-26T08:00:00Z', distribution: { top: [], other_count: 0 }, samples: [] }] }
      : operations;
  let reminderAttempts = 0;
  window.confirm = text => { confirmations.push(text); return true; };
  const cleanup = await module.mount({ contractVersion: 2, root, signal: controller.signal, playerId: 900001, role: 'maintainer',
    getProof: async () => ({ playerId: 900001, role: 'maintainer' }),
    request: async (operation, options) => {
      calls.push({ operation, options });
      if (operation === 'analytics') return { ok: true, scope: 'global', totals: { combat: 0, spy: 0 }, daily: [], traffic: [], served: [], activity: { minutes: 60, traffic: [], ingestions: [], served: [] }, recentErrors10m: false, users: { installed: 0, active30: 0, requests30: 0 }, ip_capture_enabled: false };
      if (operation === 'operations-reminder') {
        reminderAttempts++;
        if (reminderAttempts === 1) throw new Error('Réseau interrompu');
        if (reminderAttempts === 3) { const error = new Error('Persistance interrompue'); error.code = 'internal_error'; error.status = 500; throw error; }
        if (reminderAttempts === 5) { const error = new Error('Compte WaarTools occupé'); error.code = 'waartools_busy'; error.status = 429; throw error; }
        return { ok: true, request_id: options.body.request_id, state: reminderAttempts === 2 ? 'uncertain' : 'sent', retry_after: '2026-09-27T10:00:00Z' };
      }
      return categoryReply(options.query);
    } });
  try {
    root.querySelector('.wai-admin-poc-toggle').click(); await tick();
    window.document.querySelector('[data-section="operations"]').click(); await tick();
    assert.equal(window.document.querySelectorAll('.wai-operations-summary button').length, 3);
    assert.equal(window.document.querySelector('[data-category="updates"] strong').textContent, '1', 'the update KPI excludes current and unknown observations');
    assert.match(window.document.querySelector('.wai-operations-context').textContent, /2 compte\(s\) dans le diagnostic/);
    assert.match(window.document.querySelector('.wai-operations').textContent, /Version publiée 3\.1\.0-rc\.2/);
    assert.match(window.document.querySelector('.wai-operations').textContent, /Non vérifié/);
    const alpha = window.document.querySelector('[data-operation-id="810001"]'); alpha.focus(); alpha.click(); await tick();
    assert.equal(window.document.activeElement.classList.contains('wai-operation-back'), true);
    assert.match(window.document.querySelector('.wai-operation-detail').textContent, /Fixture Alpha.*Version observée.*3\.0\.0.*Version cible.*3\.1\.0-rc\.2/s);
    window.document.querySelector('.wai-operation-action').click(); await tick(); await tick();
    assert.match(window.document.querySelector('.wai-admin-feedback').textContent, /MP a pu être envoyé.*même intention/s);
    assert.match(confirmations[0], /Fixture Alpha \(#810001\).*3\.1\.0-rc\.2/s);
    const first = calls.find(call => call.operation === 'operations-reminder').options.body;
    window.document.querySelector('.wai-operation-action').click(); await tick(); await tick();
    const reminders = calls.filter(call => call.operation === 'operations-reminder');
    assert.equal(reminders.length, 2); assert.equal(reminders[1].options.body.request_id, first.request_id, 'a retry replays the same human intention');
    assert.match(window.document.querySelector('.wai-admin-feedback').textContent, /Résultat incertain.*Ne renvoyez pas/s);
    window.document.querySelector('.wai-operation-action').click(); await tick(); await tick();
    let later = calls.filter(call => call.operation === 'operations-reminder');
    assert.notEqual(later[2].options.body.request_id, first.request_id, 'a persisted uncertain result closes the previous intention');
    assert.match(window.document.querySelector('.wai-admin-feedback').textContent, /MP a pu être envoyé/);
    window.document.querySelector('.wai-operation-action').click(); await tick(); await tick();
    later = calls.filter(call => call.operation === 'operations-reminder');
    assert.equal(later[3].options.body.request_id, later[2].options.body.request_id, 'a 500 after a possible send replays the same intention');
    assert.match(window.document.querySelector('.wai-admin-feedback').textContent, /Rappel envoyé.*pas encore confirmé à jour/s);
    window.document.querySelector('.wai-operation-action').click(); await tick(); await tick();
    later = calls.filter(call => call.operation === 'operations-reminder');
    assert.notEqual(later[4].options.body.request_id, later[3].options.body.request_id, 'a sent result permits a fresh intention after a later eligible reload');
    assert.match(window.document.querySelector('.wai-admin-feedback').textContent, /Respectez le délai/);
    window.document.querySelector('.wai-operation-action').click(); await tick(); await tick();
    later = calls.filter(call => call.operation === 'operations-reminder');
    assert.notEqual(later[5].options.body.request_id, later[4].options.body.request_id, 'a certain 429 refusal permits a later fresh intention');
    window.document.querySelector('.wai-operation-action').click(); await tick(); await tick();
    later = calls.filter(call => call.operation === 'operations-reminder');
    assert.notEqual(later[6].options.body.request_id, later[5].options.body.request_id, 'a sent result closes its intention');
    window.document.querySelector('.wai-operation-back').click(); await tick();
    assert.equal(window.document.activeElement.dataset.operationId, '810001');
    window.document.querySelector('.wai-admin-pager button').click(); await tick();
    assert.equal(window.document.activeElement.dataset.operationId, '810001', 'pagination focuses the first result without selecting it');
    const search = window.document.querySelector('.wai-operations-controls input'); search.value = 'Beta'; window.document.querySelector('.wai-operations-controls').requestSubmit(); await tick();
    assert.equal(calls.at(-1).options.query.q, 'Beta'); assert.equal(calls.at(-1).options.query.cursor, undefined);
    assert.equal(window.document.activeElement, window.document.querySelector('.wai-operations-controls input'));
    window.document.querySelector('[data-category="ghosts"]').click(); await tick();
    assert.equal(window.document.activeElement.dataset.category, 'ghosts');
    assert.equal(window.document.querySelector('[data-category="ghosts"] strong').textContent, '2', 'the ghost KPI excludes unconfirmed journeys');
    assert.match(window.document.querySelector('.wai-operations-list').textContent, /Envoi devenu incertain.*25\/09\/2026/s);
    window.document.querySelector('[data-operation-id="810010"]').click(); await tick();
    assert.equal(window.document.querySelector('.wai-operation-detail a').getAttribute('href'), '/profil/810010');
    assert.match(window.document.querySelector('.wai-operation-detail').textContent, /Envoi devenu incertain.*25\/09\/2026/s);
    window.document.querySelector('.wai-operation-back').click(); await tick(); window.document.querySelector('[data-category="errors"]').click(); await tick();
    window.document.querySelector('[data-operation-id="810020"]').click(); await tick();
    assert.equal(window.document.querySelector('.wai-operation-detail a').getAttribute('href'), '/profil/810020');
  } finally { controller.abort(); cleanup(); window.close(); }
});

function harness({ urlFields } = {}) {
  const dom = new JSDOM('<div id="contenu_connecte"><nav id="menu_principal"></nav><article>Waar</article></div><aside id="wai-panel"><div class="wai-panel-body"></div></aside>', { url: 'https://waar.me/', runScripts: 'dangerously' });
  const { window } = dom;
  let player = { id: 900001 };
  let resolveCredential = async () => 'a'.repeat(64);
  const requests = [];
  const imported = [];
  const revoked = [];
  const blobs = new Map();
  Object.defineProperty(window, 'crypto', { value: webcrypto });
  window.TextEncoder = TextEncoder;
  window.Blob = Blob;
  window.URL.createObjectURL = blob => { const url = 'blob:fixture-' + blobs.size; blobs.set(url, blob); return url; };
  window.URL.revokeObjectURL = url => revoked.push(url);
  // JSDOM has no native module loader. This seam tests transport/lifecycle only;
  // the real import expression is exercised by tools/module-probe.mjs in Tampermonkey.
  window.__import = async url => {
    imported.push(url);
    const downloaded = await blobs.get(url).text();
    return { default: window.eval(downloaded.replace('export default module;', 'module;')) };
  };
  let reply = request => {
    const pathname = new URL(request.url).pathname;
    const body = pathname.endsWith('/code') ? source : JSON.stringify(pathname.endsWith('/proof') ? {
      ok: true, module: descriptor.id, module_version: descriptor.version, host_contract_version: 2,
      player_id: 900001, role: descriptor.role
    } : pathname.endsWith('/api/analytics') ? {
      ok: true, scope: 'global', totals: { combat: 0, spy: 0 }, daily: [], traffic: [], served: [],
      activity: { minutes: 60, traffic: [], ingestions: [], served: [] }, recentErrors10m: false,
      users: { installed: 1, active30: 0, requests30: 0 }, ip_capture_enabled: false
    } : { ok: true, schema_version: 2, host_contract_version: 2, modules: [descriptor] });
    queueMicrotask(() => request.onload({ status: 200, finalUrl: request.url, responseText: body, responseHeaders: 'content-type: text/javascript; charset=utf-8' }));
  };
  window.GM = { xmlHttpRequest(request) {
    requests.push(request);
    let aborted = false;
    reply({ ...request, onload: response => {
      if (!aborted) request.onload(urlFields ? { ...response, finalUrl: undefined, ...urlFields(request.url) } : response);
    } });
    return { abort() { aborted = true; request.onabort(); } };
  } };
  window.__player = () => player;
  window.__credential = () => resolveCredential();
  window.eval(`
    const MODULE_DISCOVERY_API_URL = 'https://api.waar-tools.fr/v1/modules';
    const MODULE_HOST_CONTRACT_VERSION = 2;
    const MODULE_DISCOVERY_REFRESH_MS = 30000;
    const sourcePlayer = { id: 900001 };
    const accountFrom = () => globalThis.__player();
    const credentialToken = () => globalThis.__credential();
    ${manager.replace('await import(url)', 'await globalThis.__import(url)')}
    globalThis.hooks = { refreshAuthorizedModules, deactivateWaiModules, active: () => activeWaiModule };
  `);
  return { window, requests, imported, revoked, hooks: window.hooks,
    respond: fn => { reply = fn; }, player: p => { player = p; }, credential: fn => { resolveCredential = fn; },
    close() { window.hooks.deactivateWaiModules(); dom.window.close(); }
  };
}
const discovery = (request, modules) => request.onload({ status: 200, finalUrl: request.url, responseText: JSON.stringify({ ok: true, schema_version: 2, host_contract_version: 2, modules }) });

test('authorized client downloads code before importing and mounting; revalidation does not redownload', async () => {
  const env = harness();
  try {
    await env.hooks.refreshAuthorizedModules();
    assert.ok(env.hooks.active());
    assert.deepEqual(env.requests.map(r => new URL(r.url).pathname), [
      '/v1/modules', '/v1/modules/wai-admin/0.6.1/code', '/v1/modules/wai-admin/proof'
    ]);
    assert.equal(env.imported.length, 1);
    assert.deepEqual(env.revoked, env.imported);
    for (const r of env.requests) {
      assert.equal(r.redirect, 'error'); assert.equal(r.anonymous, true);
      assert.equal(r.headers.Authorization, 'Bearer ' + 'a'.repeat(64));
      assert.equal(r.url.includes('a'.repeat(64)), false);
    }
    env.window.document.querySelector('.wai-admin-poc-toggle').click();
    assert.equal(env.window.document.querySelector('.wai-admin-poc-view').hidden, false);
    await tick();
    assert.equal(new URL(env.requests.at(-1).url).pathname, '/v1/modules/wai-admin/api/analytics');
    assert.equal(env.requests.at(-1).method, 'GET');
    await env.hooks.refreshAuthorizedModules();
    assert.equal(env.imported.length, 1);
    env.respond(r => discovery(r, []));
    await env.hooks.refreshAuthorizedModules();
    assert.equal(env.hooks.active(), null);
    assert.equal(env.window.document.querySelector('[data-wai-module]'), null);
  } finally { env.close(); }
});

for (const field of ['finalUrl', 'responseURL']) {
  test(`module lifecycle accepts the matching ${field} transport URL`, async () => {
    const env = harness({ urlFields: url => ({ [field]: url }) });
    try {
      await env.hooks.refreshAuthorizedModules();
      assert.ok(env.hooks.active());
      assert.equal(env.imported.length, 1);
      env.window.document.querySelector('.wai-admin-poc-toggle').click();
      await tick();
      assert.equal(new URL(env.requests.at(-1).url).pathname, '/v1/modules/wai-admin/api/analytics');
      assert.ok(env.window.document.querySelector('.wai-admin-poc-view'));
    } finally { env.close(); }
  });
}

for (const [name, urlFields] of [
  ['missing URL', () => ({})],
  ['empty Safari URL', () => ({ responseURL: '' })],
  ['null Safari URL', () => ({ responseURL: null })],
  ['Safari redirect', () => ({ responseURL: 'https://example.invalid/modules' })],
  ['same-origin redirect', url => ({ responseURL: url + '/other' })],
  ['conflicting Safari URL', url => ({ finalUrl: url, responseURL: 'https://example.invalid/modules' })],
  ['conflicting Tampermonkey URL', url => ({ finalUrl: 'https://example.invalid/modules', responseURL: url })]
]) {
  test(`module transport refuses ${name} before downloading code`, async () => {
    const env = harness({ urlFields });
    try {
      await env.hooks.refreshAuthorizedModules();
      assert.equal(env.requests.length, 1);
      assert.equal(env.imported.length, 0);
      assert.equal(env.hooks.active(), null);
    } finally { env.close(); }
  });
}

test('ordinary player never downloads or imports code', async () => {
  const env = harness();
  try {
    env.respond(r => discovery(r, []));
    await env.hooks.refreshAuthorizedModules();
    assert.equal(env.requests.length, 1);
    assert.equal(env.imported.length, 0);
    assert.equal(env.hooks.active(), null);
  } finally { env.close(); }
});

for (const failure of ['tamper', 'redirect', 'mime', 'forbidden', 'network', 'version', 'path']) {
  test(`refuses ${failure} before import`, async () => {
    const env = harness();
    try {
      env.respond(r => {
        if (r.url.endsWith('/v1/modules')) {
          discovery(r, [{ ...descriptor,
            ...(failure === 'version' ? { host_contract_version: 99 } : {}),
            ...(failure === 'path' ? { id: '../other-origin' } : {})
          }]);
        } else if (failure === 'network') r.onerror();
        else r.onload({ status: failure === 'forbidden' ? 403 : 200,
          finalUrl: failure === 'redirect' ? 'https://example.invalid/code' : r.url,
          responseText: failure === 'tamper' ? source + '\n// changed' : source,
          responseHeaders: failure === 'mime' ? 'content-type: text/html' : 'content-type: text/javascript'
        });
      });
      await env.hooks.refreshAuthorizedModules();
      assert.equal(env.imported.length, 0);
      assert.equal(env.hooks.active(), null);
    } finally { env.close(); }
  });
}

test('an import rejected by the native loader revokes the blob and leaves no UI', async () => {
  const env = harness();
  try {
    env.window.__import = async () => { throw new TypeError('CSP'); };
    await env.hooks.refreshAuthorizedModules();
    assert.equal(env.revoked.length, 1);
    assert.equal(env.hooks.active(), null);
    assert.equal(env.window.document.querySelector('[data-wai-module]'), null);
  } finally { env.close(); }
});

test('account changed while download is pending aborts and never imports', async () => {
  const env = harness();
  try {
    let deliver;
    env.respond(r => {
      if (r.url.endsWith('/v1/modules')) discovery(r, [descriptor]);
      else deliver = () => r.onload({ status: 200, finalUrl: r.url, responseText: source, responseHeaders: 'content-type: text/javascript' });
    });
    const pending = env.hooks.refreshAuthorizedModules();
    await tick();
    assert.equal(typeof deliver, 'function');
    env.player({ id: 900002 });
    env.hooks.deactivateWaiModules();
    deliver();
    await pending;
    assert.equal(env.imported.length, 0);
    assert.equal(env.hooks.active(), null);
  } finally { env.close(); }
});

test('deactivation during credential lookup prevents a stale network request', async () => {
  const env = harness();
  try {
    let resolve;
    env.credential(() => new Promise(r => { resolve = r; }));
    const pending = env.hooks.refreshAuthorizedModules();
    env.hooks.deactivateWaiModules();
    resolve('a'.repeat(64));
    await pending;
    assert.equal(env.requests.length, 0);
  } finally { env.close(); }
});

test('a module forbidden after downloading never leaves a mounted view', async () => {
  const env = harness();
  try {
    env.respond(r => {
      if (r.url.endsWith('/v1/modules')) discovery(r, [descriptor]);
      else r.onload({ status: r.url.endsWith('/proof') ? 403 : 200, finalUrl: r.url,
        responseText: source, responseHeaders: 'content-type: text/javascript' });
    });
    await env.hooks.refreshAuthorizedModules();
    assert.equal(env.imported.length, 1);
    assert.equal(env.hooks.active(), null);
    assert.equal(env.window.document.querySelector('[data-wai-module]'), null);
  } finally { env.close(); }
});

test('a late native import after deactivation is discarded without calling mount', async () => {
  const env = harness();
  try {
    let deliver;
    let entered;
    const importing = new Promise(resolve => { entered = resolve; });
    let mounted = false;
    env.window.__import = () => new Promise(resolve => {
      deliver = () => resolve({ default: { id: descriptor.id, version: descriptor.version,
        hostContractVersion: 2, mount() { mounted = true; } } });
      entered();
    });
    const pending = env.hooks.refreshAuthorizedModules();
    await importing;
    env.hooks.deactivateWaiModules();
    deliver();
    await pending;
    assert.equal(mounted, false);
    assert.equal(env.revoked.length, 1);
    assert.equal(env.hooks.active(), null);
  } finally { env.close(); }
});

test('network failure on revalidation removes a previously mounted module', async () => {
  const env = harness();
  try {
    await env.hooks.refreshAuthorizedModules();
    assert.ok(env.hooks.active());
    env.respond(r => r.onerror());
    await env.hooks.refreshAuthorizedModules();
    assert.equal(env.hooks.active(), null);
    assert.equal(env.window.document.querySelector('[data-wai-module]'), null);
  } finally { env.close(); }
});

test('the common runtime contains no administrative module knowledge or executable fallback', () => {
  const sharedUi = ['ui.js', 'ui-stats.js', 'ui-panel.js', 'ui-styles.js', 'view-loader.js']
    .map(file => read('src/runtime/' + file)).join('\n');
  assert.doesNotMatch(manager + read('src/runtime/config.js') + sharedUi, /wai-admin|administrator|maintainer|Admin WAI|WAI_ADMIN_MODULE/);
  assert.doesNotMatch(manager, /\beval\s*\(|new\s+Function\s*\(|unsafeWindow|postMessage|createElement\(['"]script/);
  assert.match(manager, /await import\(url\)/);
  // Diagnostic labels may mention a missing credential; the module must not
  // handle a credential or token value or perform its own dynamic import.
  assert.doesNotMatch(source, /Authorization|\b(?:credential|token)\s*[=:.(]|\bimport\s*\(/i);
});
