import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const source = fs.readFileSync(new URL('../src/runtime/view-loader.js', import.meta.url), 'utf8');
const hash = 'a'.repeat(64);
const descriptor = { id: 'wai-stats', version: '0.1.0', host_contract_version: 3, role: 'player', sha256: hash, surface: 'menu', label: 'Stats' };
const discovery = modules => ({ status: 200, responseText: JSON.stringify({ ok: true, schema_version: 3, host_contract_version: 3, modules }) });
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function harness() {
  const dom = new JSDOM('<main id="contenu_connecte"><nav id="menu_principal"><a class="nav-link active">Journal</a><a class="wai-stats-nav-link">Stats</a></nav><article id="native">Waar</article></main>',
    { url: 'https://waar.me/journal_de_bord', runScripts: 'dangerously' });
  const { window } = dom;
  const calls = [];
  let player = { id: 900001, name: 'Fixture' };
  let request = async path => path === '?schema=3' ? discovery([descriptor])
    : { status: 200, responseText: 'module', responseHeaders: 'content-type: text/javascript; charset=utf-8' };
  let mounted = null;
  window.__account = () => player;
  window.__request = (...args) => { calls.push(args[0]); return request(...args); };
  window.__import = async () => ({ mount: async host => { mounted = host; return () => { mounted = null; }; } });
  window.eval(`
    const sourcePlayer = { id: 900001, name: 'Fixture' };
    const sourceAlliance = { id: 900100, key: 'id:900100' };
    const CLIENT_VERSION = '3.0.0-rc.30';
    const accountFrom = () => globalThis.__account();
    const sessionIdentityValid = () => true;
    const credentialToken = async () => 'secret';
    const moduleRequest = (...args) => globalThis.__request(...args);
    const importWaiModule = (...args) => globalThis.__import(...args);
    const requestWaiStatus = async value => ({ ok: true, detail: value });
    ${source}
    globalThis.hooks = { openStatsView, openRemoteView, closeStatsView, revalidateStatsView, refreshRemoteViewCatalog };
  `);
  return { window, calls, hooks: window.hooks, player: value => { player = value; },
    request: fn => { request = fn; }, mounted: () => mounted, close: () => dom.window.close() };
}

test('statistics code is requested only after opening, and host exposes no credential', async () => {
  const env = harness();
  try {
    assert.deepEqual(env.calls, []);
    await env.hooks.openStatsView();
    assert.deepEqual(env.calls, ['?schema=3', '/wai-stats/0.1.0/code']);
    assert.equal(env.window.document.querySelector('#native').hidden, true);
    assert.equal(env.mounted().playerName, 'Fixture');
    assert.equal('token' in env.mounted(), false);
    await assert.rejects(env.mounted().request('invalid/path'), /Requête de module invalide/);
    const detail = await env.mounted().requestDetail('7d');
    assert.equal(detail.action, 'evolution_detail');
    await assert.rejects(env.mounted().requestDetail('not-a-period'), /Période invalide/);
    env.hooks.closeStatsView();
    assert.equal(env.window.document.querySelector('#native').hidden, false);
    assert.equal(env.mounted(), null);
  } finally { env.close(); }
});

test('closing before discovery resolves prevents download and restores Waar', async () => {
  const env = harness();
  try {
    let release;
    env.request(() => new Promise(resolve => { release = resolve; }));
    const opening = env.hooks.openStatsView();
    await tick();
    env.hooks.closeStatsView();
    release(discovery([descriptor]));
    await opening;
    assert.deepEqual(env.calls, ['?schema=3']);
    assert.equal(env.window.document.querySelector('#native').hidden, false);
    assert.equal(env.window.document.querySelector('#wai-stats-view'), null);
  } finally { env.close(); }
});

test('missing descriptor shows a recoverable error without importing code', async () => {
  const env = harness();
  try {
    env.request(async () => discovery([]));
    await env.hooks.openStatsView();
    assert.deepEqual(env.calls, ['?schema=3']);
    assert.match(env.window.document.querySelector('[role="alert"]').textContent, /indisponible/);
    env.window.document.querySelector('#wai-stats-view button:last-child').click();
    assert.equal(env.window.document.querySelector('#native').hidden, false);
  } finally { env.close(); }
});

test('account switch invalidates an open view before another detail request', async () => {
  const env = harness();
  try {
    await env.hooks.openStatsView();
    const oldHost = env.mounted();
    env.player({ id: 900002, name: 'Another player' });
    await env.hooks.revalidateStatsView();
    assert.equal(env.mounted(), null);
    assert.match(env.window.document.querySelector('[role="alert"]').textContent, /Compte changé/);
    await assert.rejects(oldHost.requestDetail('7d'), /Vue annulée/);
  } finally { env.close(); }
});

test('a new version is loaded from the server descriptor without changing the core', async () => {
  const env = harness();
  try {
    env.request(async path => path === '?schema=3'
      ? discovery([{ ...descriptor, version: '0.1.1', sha256: 'b'.repeat(64) }])
      : { status: 200, responseText: 'module', responseHeaders: 'content-type: text/javascript' });
    await env.hooks.openStatsView();
    assert.deepEqual(env.calls, ['?schema=3', '/wai-stats/0.1.1/code']);
    assert.ok(env.mounted());
  } finally { env.close(); }
});

test('a newly authorized menu module appears without downloading its code until clicked', async () => {
  const env = harness();
  try {
    const chat = { ...descriptor, id: 'wai-chat', version: '1.0.0', label: 'Chat' };
    env.request(async path => path === '?schema=3'
      ? discovery([descriptor, chat])
      : { status: 200, responseText: 'module', responseHeaders: 'content-type: text/javascript' });
    await env.hooks.refreshRemoteViewCatalog();
    const link = env.window.document.querySelector('[data-wai-module-id="wai-chat"]');
    assert.equal(link.textContent, 'Chat');
    assert.deepEqual(env.calls, ['?schema=3']);
    link.click();
    await tick();
    assert.ok(env.calls.includes('/wai-chat/1.0.0/code'));
    assert.equal(env.mounted().requestDetail, undefined);
  } finally { env.close(); }
});

test('a contextual estimate has no navigation link and requires a report target', async () => {
  const env = harness();
  try {
    const panel = env.window.document.createElement('aside');
    panel.id = 'wai-panel';
    panel.innerHTML = '<section class="wai-estimate-slot" hidden></section>';
    env.window.document.body.append(panel);
    const estimate = { ...descriptor, id: 'wai-estimate', version: '0.1.2',
      surface: 'contextual', label: 'Calcul d’armée adverse' };
    env.request(async path => path === '?schema=3'
      ? discovery([descriptor, estimate])
      : { status: 200, responseText: 'module', responseHeaders: 'content-type: text/javascript' });
    await env.hooks.refreshRemoteViewCatalog();
    assert.equal(env.window.document.querySelector('[data-wai-module-id="wai-estimate"]'), null);
    await env.hooks.openRemoteView('wai-estimate');
    assert.deepEqual(env.calls, ['?schema=3']);
    await env.hooks.openRemoteView('wai-estimate', 42);
    assert.ok(env.calls.includes('/wai-estimate/0.1.2/code'));
    assert.equal(env.mounted().targetId, 42);
    assert.ok(panel.querySelector('#wai-estimate-view'));
  } finally { env.close(); }
});

test('a missing contextual estimate gives an update instruction', async () => {
  const env = harness();
  try {
    const panel = env.window.document.createElement('aside');
    panel.id = 'wai-panel';
    panel.innerHTML = '<section class="wai-estimate-slot" hidden></section>';
    env.window.document.body.append(panel);
    await env.hooks.openRemoteView('wai-estimate', 42);
    assert.match(panel.querySelector('[role="alert"]').textContent, /Mettez à jour le userscript WAI staging/);
  } finally { env.close(); }
});

test('a stale catalog response cannot remove a newer authorized menu', async () => {
  const env = harness();
  try {
    const releases = [];
    env.request(() => new Promise(resolve => releases.push(resolve)));
    const older = env.hooks.refreshRemoteViewCatalog();
    const newer = env.hooks.refreshRemoteViewCatalog();
    await tick();
    releases[1](discovery([{ ...descriptor, id: 'wai-chat', label: 'Chat' }]));
    await newer;
    releases[0](discovery([]));
    await older;
    assert.ok(env.window.document.querySelector('[data-wai-module-id="wai-chat"]'));
  } finally { env.close(); }
});
