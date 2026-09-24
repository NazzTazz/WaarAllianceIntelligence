import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const source = fs.readFileSync(new URL('../src/runtime/storage-client.js', import.meta.url), 'utf8');
const key = 'waar-alliance-intel:credential:v1';
const oldToken = 'a'.repeat(64);
const newToken = 'b'.repeat(64);
function client({ stored = oldToken, candidate = newToken, status = 200, sharedStore, playerId = 900001 } = {}) {
  const store = sharedStore ?? new Map(stored ? [[key, stored]] : []);
  const calls = [];
  const alerts = [];
  let reloads = 0;
  const context = vm.createContext({
    activationRunning: false,
    GM: {
      getValue: async (name, fallback) => store.get(name) ?? fallback,
      setValue: async (name, value) => store.set(name, value),
      xmlHttpRequest: options => calls.push(options)
    },
    window: { prompt: () => candidate, alert: text => alerts.push(text), location: { reload: () => reloads++ } },
    document: { querySelectorAll: () => [] }, accountFrom: () => ({ id: playerId }),
    fetchDocument: async () => ({}), allianceFrom: () => ({ id: 900002 }),
    REGISTER_API_URL: 'https://example.invalid/v1/register',
    API_URL: 'https://example.invalid/v1/ingest',
    STATUS_API_URL: 'https://example.invalid/v1/status',
    SIMULATE_API_URL: 'https://example.invalid/v1/simulate',
    CLIENT_VERSION: 'fixture', CREDENTIAL_KEY: key,
    sourcePlayer: { id: playerId }, sourceAlliance: { id: 900002 },
    renderWaiPanel: () => {}, closeStatsView: () => {}, waiLastSuccessAt: null,
    lastSimulation: null, waiStatus: null, sourceArmy: null
  });
  vm.runInContext(`${source}\nglobalThis.api = { credentialToken, ensureRegistered, configureWaiAccess, requestWaiStatus };`, context);
  const respond = (options, responseStatus = status) => options.onload({
    status: responseStatus,
    responseText: JSON.stringify({ ok: true, registered: false, source_player_id: playerId, alliance_key: 'id:900002' })
  });
  vm.runInContext('Object.assign(globalThis.api, { resumeWaiAccess, sessionIdentityValid });', context);
  return { context, api: context.api, store, calls, alerts, respond, reloads: () => reloads };
}
async function pendingCall(c) {
  for (let i = 0; i < 20 && !c.calls.length; i++) await Promise.resolve();
  assert.ok(c.calls.length);
  return c.calls.shift();
}
test('absence de credential : aucun token généré, aucune inscription réseau répétée', async () => {
  const c = client({ stored: null });
  for (let i = 0; i < 3; i++) {
    await assert.rejects(c.api.ensureRegistered({ id: 900001 }, { id: 900002 }), /activer/);
  }
  assert.equal(c.store.size, 0);
  assert.equal(c.calls.length, 0);
});
test('import vérifié avant stockage GM puis rechargement ; registered:false accepté', async () => {
  const c = client();
  const importing = c.api.configureWaiAccess();
  const request = await pendingCall(c);
  assert.equal(request.headers.Authorization, `Bearer ${newToken}`);
  assert.equal(c.store.get(key), oldToken);
  c.respond(request);
  await importing;
  assert.equal(c.store.get(key), oldToken);
  assert.equal(c.store.get(`${key}:900001`), newToken);
  assert.equal(c.reloads(), 1);
});

test('switching players selects their own credential and preserves the legacy fallback', async () => {
  const sharedStore = new Map([[key,oldToken],[`${key}:900002`,'c'.repeat(64)]]);
  const first = client({sharedStore});
  const importing = first.api.configureWaiAccess();
  first.respond(await pendingCall(first));
  await importing;
  for (const [playerId,expected] of [[900001,newToken],[900002,'c'.repeat(64)],[900003,oldToken],[900001,newToken]]) {
    const next = client({sharedStore,playerId});
    assert.equal(await next.api.credentialToken(),expected);
    assert.equal(next.calls.length,0);
  }
  assert.equal(sharedStore.get(key),oldToken);
  assert.equal(sharedStore.get(`${key}:900002`),'c'.repeat(64));
});
for (const status of [401, 403]) {
  test(`import HTTP ${status} : accès précédent préservé`, async () => {
    const c = client({ status });
    const importing = c.api.configureWaiAccess();
    c.respond(await pendingCall(c));
    await importing;
    assert.equal(await c.api.credentialToken(), oldToken);
    assert.equal(c.reloads(), 0);
  });
}
test('import annulé ou format invalide : aucune écriture ni requête', async () => {
  for (const candidate of [null, 'invalid']) {
    const c = client({ candidate });
    await c.api.configureWaiAccess();
    assert.equal(c.store.get(key), oldToken);
    assert.equal(c.calls.length, 0);
  }
});
test('refus de scope : pas de retry ni remplacement du token', async () => {
  const c = client({ status: 403 });
  const registering = c.api.ensureRegistered({ id: 900001 }, { id: 900002 });
  c.respond(await pendingCall(c));
  await assert.rejects(registering);
  await assert.rejects(c.api.ensureRegistered({ id: 900001 }, { id: 900002 }));
  assert.equal(c.calls.length, 0);
  assert.equal(c.store.get(key), oldToken);
});
test('import réussi : ancienne requête de statut ignorée', async () => {
  const c = client();
  const reading = c.api.requestWaiStatus({});
  c.respond(await pendingCall(c));
  const oldRequest = await pendingCall(c);
  const importing = c.api.configureWaiAccess();
  c.respond(await pendingCall(c));
  await importing;
  c.respond(oldRequest);
  await assert.rejects(reading, /activer/);
});
test('changement de compte pendant une lecture : ancien résultat ignoré', async () => {
  const c = client();
  const reading = c.api.requestWaiStatus({});
  c.respond(await pendingCall(c));
  const request = await pendingCall(c);
  c.context.accountFrom = () => ({ id: 900003 });
  c.respond(request);
  await assert.rejects(reading, /Compte changé/);
});

test('changement de compte pendant une pause : rechargement sans requête avec l’ancien token', async () => {
  const c = client({ status: 403 });
  const registering = c.api.ensureRegistered({ id: 900001 }, { id: 900002 });
  c.respond(await pendingCall(c));
  await assert.rejects(registering);
  c.context.accountFrom = () => ({ id: 900003 });
  assert.equal(c.api.sessionIdentityValid(), false);
  assert.equal(c.reloads(), 1);
  assert.equal(c.api.sessionIdentityValid(), false);
  assert.equal(c.reloads(), 1);
  assert.equal(c.calls.length, 0);
  assert.equal(c.store.get(key), oldToken);
});
test('identité modifiée pendant l’import : accès précédent conservé', async () => {
  const c = client();
  const importing = c.api.configureWaiAccess();
  const request = await pendingCall(c);
  c.context.allianceFrom = () => ({ id: 900003 });
  c.respond(request);
  await importing;
  assert.equal(c.store.get(key), oldToken);
  assert.equal(c.reloads(), 0);
});
test('échec du stockage GM : l’accès précédent reste utilisable', async () => {
  const c = client();
  c.context.GM.setValue = async () => { throw new Error('Stockage indisponible'); };
  const importing = c.api.configureWaiAccess();
  c.respond(await pendingCall(c));
  await importing;
  assert.equal(await c.api.credentialToken(), oldToken);
});

for (const status of [401, 403]) {
  test(`refus ${status} : réponse concurrente tardive rejetée et nouvelles lectures bloquées`, async () => {
    const c = client();
    const first = c.api.requestWaiStatus({});
    c.respond(await pendingCall(c));
    const firstRequest = await pendingCall(c);
    const second = c.api.requestWaiStatus({});
    const secondRequest = await pendingCall(c);
    const firstRejected = assert.rejects(first);
    const secondRejected = assert.rejects(second);
    c.respond(firstRequest, status);
    c.respond(secondRequest, 200);
    await Promise.all([firstRejected, secondRejected]);
    await assert.rejects(c.api.requestWaiStatus({}));
    assert.equal(c.calls.length, 0);
    assert.equal(c.context.waiStatus.connection.status, 'auth_required');
    assert.equal(c.store.get(key), oldToken);
  });
}

test('refus : retrait des rapports, liens et détails avec restauration de la page native', async () => {
  const c = client();
  const dom = new JSDOM('<main hidden>Waar</main><article class="wai-injected-report">Rapport</article><a class="waar-sim-link">Simulation</a><div class="wai-report-status">Renseignement</div><section id="wai-stats-view">Détails</section>');
  c.context.document = dom.window.document;
  const ui = fs.readFileSync(new URL('../src/runtime/ui-stats.js', import.meta.url), 'utf8');
  const closeFunction = ui.match(/  function closeStatsView\(\) \{[\s\S]*?\n  \}/)[0];
  c.context.statsHiddenSiblings = [{ element: dom.window.document.querySelector('main'), hidden: false }];
  c.context.evolutionCharts = [];
  const destroyFunction = ui.match(/  function destroyEvolutionCharts\(\) \{[\s\S]*?\n  \}/)[0];
  vm.runInContext(destroyFunction + '\n' + closeFunction, c.context);
  c.context.lastSimulation = { sensitive: true };
  c.context.sourceArmy = { sensitive: true };
  const reading = c.api.requestWaiStatus({});
  c.respond(await pendingCall(c));
  const request = await pendingCall(c);
  const rejected = assert.rejects(reading);
  c.respond(request, 403);
  await rejected;
  assert.equal(dom.window.document.querySelector('.wai-injected-report, .waar-sim-link, .wai-report-status, #wai-stats-view'), null);
  assert.equal(dom.window.document.querySelector('main').hidden, false);
  assert.equal(c.context.lastSimulation, null);
  assert.equal(c.context.sourceArmy, null);
  dom.window.close();
});

for (const scenario of [
  { status: 503, serverCode: 'membership_pending', clientCode: 'configuration', panel: 'configuring', delay: 30000 },
  { status: 403, serverCode: 'activation_alliance_denied', clientCode: 'auth', panel: 'auth_required', delay: 60000 },
  { status: 403, serverCode: 'activation_account_blocked', clientCode: 'auth', panel: 'auth_required', delay: 60000 }
]) {
  test(`${scenario.serverCode} : contrôle léger puis reprise sans MP ni remplacement du credential`, async () => {
    const c = client();
    let clock = Date.now();
    c.context.Date = class extends Date { static now() { return clock; } };
    const registering = c.api.ensureRegistered({ id: 900001 }, { id: 900002 });
    const rejected = assert.rejects(registering, error => error.code === scenario.clientCode);
    (await pendingCall(c)).onload({
      status: scenario.status,
      responseText: JSON.stringify({ ok: false, error: { code: scenario.serverCode, message: 'Message public' } })
    });
    await rejected;
    assert.equal(c.context.waiStatus.connection.status, scenario.panel);
    assert.equal(await c.api.resumeWaiAccess(), false);
    assert.equal(c.calls.length, 0);
    clock += scenario.delay + 1;
    const resuming = c.api.resumeWaiAccess();
    c.respond(await pendingCall(c));
    assert.equal(await resuming, true);
    assert.equal(c.store.get(key), oldToken);
    assert.equal(c.reloads(), 0);
    assert.deepEqual(c.alerts, []);
  });
}

test('credential révoqué : aucun contrôle ne renouvelle automatiquement la preuve MP', async () => {
  const c = client();
  const registering = c.api.ensureRegistered({ id: 900001 }, { id: 900002 });
  const rejected = assert.rejects(registering);
  (await pendingCall(c)).onload({ status: 401, responseText: JSON.stringify({ error: { code: 'unauthorized' } }) });
  await rejected;
  c.context.Date = class extends Date { static now() { return Date.now() + 3600000; } };
  assert.equal(await c.api.resumeWaiAccess(), false);
  assert.equal(c.calls.length, 0);
  assert.equal(c.store.get(key), oldToken);
});

test('mise à jour requise : état dédié, aucune boucle réseau et credential conservé', async () => {
  const c = client();
  const reading = c.api.requestWaiStatus({});
  c.respond(await pendingCall(c));
  const rejected = assert.rejects(reading, error => error.code === 'update');
  (await pendingCall(c)).onload({ status: 426, responseText: JSON.stringify({
    error: { code: 'client_update_required', message: 'Mettez WAI à jour.' }
  }) });
  await rejected;
  assert.equal(c.context.waiStatus.connection.status, 'update_required');
  assert.equal(await c.api.resumeWaiAccess(), false);
  assert.equal(c.store.get(key), oldToken);
});
