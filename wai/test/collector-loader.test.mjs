import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const source = fs.readFileSync(new URL('../src/runtime/module-manager.js', import.meta.url), 'utf8');
const descriptor = version => ({ id: 'wai-collector', version, host_contract_version: 4,
  sha256: (version === '0.1.0' ? 'a' : 'b').repeat(64), role: 'collector', surface: 'background' });
const catalog = modules => ({ status: 200, responseText: JSON.stringify({ ok: true,
  schema_version: 3, host_contract_version: 3, modules }) });

function harness() {
  const dom = new JSDOM('<main></main>', { url: 'https://waar.me/journal_de_bord', runScripts: 'dangerously' });
  const { window } = dom;
  let player = { id: 900001, name: 'Fixture' };
  let modules = [descriptor('0.1.0')];
  let codeReply = null;
  const calls = [], mounts = [], cleanups = [];
  window.__player = () => player;
  window.__request = async path => {
    calls.push(path);
    if (path === '?schema=3') return catalog(modules);
    if (codeReply) return codeReply(path);
    return { status: 200, responseText: 'module', responseHeaders: 'content-type: text/javascript' };
  };
  window.__import = async (_source, item) => ({ mount: host => {
    mounts.push({ version: item.version, host });
    host.bind({ tick() {}, send() {} });
    return () => { cleanups.push(item.version); host.unbind(); };
  } });
  window.eval(`
    let sourcePlayer = { id: 900001, name: 'Fixture' };
    let sourceAlliance = null, sourceArmy = null, sourceWeather = null, sourceBarracks = null;
    let collectorRuntime = null, accessPaused = false, accessGeneration = 0;
    let lastSimulation = null, waiStatus = null;
    const MAX_QUEUE = 4000, STATE_KEY_PREFIX = 'state';
    const GM = { setValue: async () => {} };
    const accountFrom = () => globalThis.__player();
    const credentialToken = async () => 'secret';
    const moduleRequest = (...args) => globalThis.__request(...args);
    const importWaiModule = (...args) => globalThis.__import(...args);
    const loadState = async () => ({}), loadQueue = async () => [];
    const storageKey = () => '', enqueue = async () => {}, flush = async () => {};
    const refreshWaiStatus = async () => {}, ensureRegistered = async () => {};
    const retryActivationCleanup = async () => {};
    const registeredScopes = new Set(), registrationExpires = new Map();
    const closeStatsView = () => {}, renderArmyComposition = () => {};
    const decorateReportAcks = async () => {}, decorateSpyCards = async () => {};
    const decorateAttackPage = async () => {}, decorateCombatCards = async () => {};
    const decorateProfilePage = async () => {};
    const needsAutomaticActivation = async () => false;
    const startAutomaticActivation = async () => {};
    const renderWaiPanel = () => {};
    ${source.replace('function moduleRequest(', 'function unusedModuleRequest(')
    .replace('async function importWaiModule(', 'async function unusedImportWaiModule(')}
    globalThis.hooks = { refreshCollectorModule, deactivateCollectorModule,
      runtime: () => collectorRuntime };
  `);
  return { window, hooks: window.hooks, calls, mounts, cleanups,
    modules: value => { modules = value; }, player: value => { player = value; },
    codeReply: value => { codeReply = value; }, close: () => dom.window.close() };
}

test('background collector loads once, updates from a new server version, and unmounts on revocation', async () => {
  const h = harness();
  try {
    await h.hooks.refreshCollectorModule();
    assert.deepEqual(h.calls, ['?schema=3', '/wai-collector/0.1.0/code']);
    assert.equal(h.mounts.length, 1);
    assert.equal('token' in h.mounts[0].host, false);
    await h.hooks.refreshCollectorModule();
    assert.deepEqual(h.calls.slice(2), ['?schema=3']);
    assert.ok(h.hooks.runtime());
    h.modules([descriptor('0.1.1')]);
    await h.hooks.refreshCollectorModule();
    assert.deepEqual(h.mounts.map(item => item.version), ['0.1.0', '0.1.1']);
    assert.deepEqual(h.cleanups, ['0.1.0']);
    h.modules([]);
    await h.hooks.refreshCollectorModule();
    assert.deepEqual(h.cleanups, ['0.1.0', '0.1.1']);
    assert.equal(h.hooks.runtime(), null);
  } finally { h.close(); }
});

test('account change during code transport never mounts the old collector', async () => {
  const h = harness();
  try {
    let release;
    h.codeReply(() => new Promise(resolve => { release = resolve; }));
    const loading = h.hooks.refreshCollectorModule();
    while (!release) await new Promise(resolve => setTimeout(resolve, 0));
    h.player({ id: 900002, name: 'Other' });
    release({ status: 200, responseText: 'module', responseHeaders: 'content-type: text/javascript' });
    await loading;
    assert.equal(h.mounts.length, 0);
    assert.equal(h.hooks.runtime(), null);
  } finally { h.close(); }
});
