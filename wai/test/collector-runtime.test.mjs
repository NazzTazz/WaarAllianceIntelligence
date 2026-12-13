import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/modules/collector-runtime.js', import.meta.url), 'utf8');
const report = { kind: 'combat', event_id: 'combat:42', observed_at: '2026-09-24T00:00:00Z', data: { report_id: 42 } };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('state write failure after enqueue keeps the report available for the next collector tick', async () => {
  const queue = new Map();
  let state = { reportAckVersion: 1, seenReports: [], reportAcks: {}, journalBackfillComplete: false,
    lastArmy: 'same', lastMine: 'same', lastArmyData: null, lastWeather: null, lastAlliance: null };
  let failState = true, flushes = 0, errors = 0, runtime;
  const host = {
    playerId: 900001, signal: new AbortController().signal, maxQueue: 4000,
    current: () => true, ready: async () => {}, generation: () => 0,
    context: () => ({ source_player_id: 900001, alliance_key: 'solo:900001', membership_revision: '1' }),
    loadState: async () => structuredClone(state),
    saveState: async value => { if (failState) { failState = false; throw new Error('storage failed'); } state = structuredClone(value); },
    loadQueue: async () => [...queue.values()],
    enqueue: async events => { for (const event of events) queue.set(event.event_id, event); },
    flush: async () => { flushes++; }, refreshStatus: async () => {},
    register: async () => {}, retryActivationCleanup: async () => {},
    publish() {}, allianceChanged() {}, decorate() {},
    onError: async () => { errors++; },
    bind: value => { runtime = value; }, unbind: () => { runtime = null; },
    request: async () => ({ ok: true })
  };
  const scope = vm.createContext({
    host, document: { addEventListener() {}, removeEventListener() {} }, sourcePlayer: null, sourceAlliance: null, sourceArmy: null,
    sourceWeather: null, sourceBarracks: null, REPORT_ACK_VERSION: 1,
    accountFrom: () => ({ id: 900001, name: 'Fixture' }), resolvePlayerName: async () => {},
    fetchDocument: async () => ({}), allianceFrom: () => ({ id: null, name: null, key: 'solo:900001' }),
    allianceBarracksFrom: () => null, collectJournal: async () => ({ events: [structuredClone(report)], backfillComplete: true }),
    parseArmyData: () => ({ soldats: 1 }), parseMineData: () => ({ niveau: 1 }),
    parseWeather: () => ({ current: null }), simpleHash: () => 'same',
    parseCombat: () => null, parseSpy: () => null, now: () => '2026-09-24T00:00:00Z',
    norm: value => String(value ?? ''), console
  });
  vm.runInContext(`${source}\nglobalThis.cleanup = startCollector();`, scope);
  while (errors === 0) await tick();
  assert.deepEqual([...queue.keys()], ['combat:42']);
  assert.equal(flushes, 0);
  assert.equal(state.journalBackfillComplete, false);
  await runtime.tick();
  assert.equal(flushes, 1);
  assert.deepEqual([...queue.keys()], ['combat:42']);
  assert.equal(state.journalBackfillComplete, true);
  scope.cleanup();
});

const parsersSource = fs.readFileSync(new URL('../src/modules/collector-parsers.js', import.meta.url), 'utf8');
const MINUTE = 60000;

// Runs the collection loop against a controllable clock and a scripted Waar.
function pacingHarness({ hidden = false, waar = async () => ({}) } = {}) {
  const clock = { now: 1000000 };
  const listeners = new Map();
  const document = {
    hidden,
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: type => listeners.delete(type)
  };
  let runtime, reads = 0;
  const errors = [];
  const state = { reportAckVersion: 1, seenReports: [], reportAcks: {}, journalBackfillComplete: true,
    lastArmy: 'same', lastMine: 'same', lastArmyData: null, lastWeather: null, lastAlliance: null };
  const host = {
    playerId: 900001, signal: new AbortController().signal, maxQueue: 4000,
    current: () => true, ready: async () => {}, generation: () => 0, context: () => null,
    loadState: async () => structuredClone(state), saveState: async () => {},
    loadQueue: async () => [], enqueue: async () => {}, flush: async () => {}, refreshStatus: async () => {},
    register: async () => {}, retryActivationCleanup: async () => {},
    publish() {}, allianceChanged() {}, decorate() {},
    onError: async error => { errors.push(error); },
    bind: value => { runtime = value; }, unbind: () => { runtime = null; },
    request: async () => ({ ok: true })
  };
  const scope = vm.createContext({
    host, document, Date: { now: () => clock.now }, sourcePlayer: null, sourceAlliance: null, sourceArmy: null,
    sourceWeather: null, sourceBarracks: null, REPORT_ACK_VERSION: 1,
    accountFrom: () => ({ id: 900001, name: 'Fixture' }), resolvePlayerName: async () => {},
    fetchDocument: async path => { if (path === '/alliance') reads++; return waar(path); },
    allianceFrom: () => ({ id: null, name: null, key: 'solo:900001' }), allianceBarracksFrom: () => null,
    collectJournal: async () => ({ events: [], backfillComplete: true }),
    parseArmyData: () => ({ soldats: 1 }), parseMineData: () => ({ niveau: 1 }),
    parseWeather: () => ({ current: null }), simpleHash: () => 'same',
    parseCombat: () => null, parseSpy: () => null, now: () => '2026-12-13T00:00:00Z',
    norm: value => String(value ?? ''), console
  });
  vm.runInContext(`${source}\nglobalThis.cleanup = startCollector();`, scope);
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  return {
    clock, document, errors, settle,
    reads: () => reads,
    advance: async ms => { clock.now += ms; await runtime.tick(); await settle(); },
    show: async () => { document.hidden = false; listeners.get('visibilitychange')?.(); await settle(); },
    listening: () => listeners.has('visibilitychange'),
    cleanup: () => scope.cleanup()
  };
}

test('a visible tab reads Waar on every tick', async () => {
  const h = pacingHarness();
  await h.settle();
  assert.equal(h.reads(), 1);
  await h.advance(2 * MINUTE);
  await h.advance(2 * MINUTE);
  assert.equal(h.reads(), 3);
  h.cleanup();
  assert.equal(h.listening(), false, 'the visibility listener is removed with the module');
});

test('a hidden tab reads Waar at most every ten minutes and catches up when shown', async () => {
  const h = pacingHarness({ hidden: true });
  await h.settle();
  assert.equal(h.reads(), 0, 'a page opened in the background does not read Waar at once');
  for (let i = 0; i < 4; i++) await h.advance(2 * MINUTE);
  assert.equal(h.reads(), 0);
  await h.advance(2 * MINUTE);
  assert.equal(h.reads(), 1, 'one cycle after ten hidden minutes');
  await h.advance(2 * MINUTE);
  assert.equal(h.reads(), 1);
  h.clock.now += 30000;
  await h.show();
  assert.equal(h.reads(), 2, 'coming back after more than two minutes catches up at once');
  h.document.hidden = true;
  h.clock.now += 20000;
  await h.show();
  assert.equal(h.reads(), 2, 'switching tabs back and forth does not add cycles');
  h.cleanup();
});

test('a page first shown after its load reads Waar immediately', async () => {
  const h = pacingHarness({ hidden: true });
  await h.settle();
  h.clock.now += 10000;
  await h.show();
  assert.equal(h.reads(), 1);
  h.cleanup();
});

test('repeated Waar failures back off up to thirty minutes, then recover', async () => {
  let failing = true;
  const h = pacingHarness({ waar: async path => {
    if (failing) throw Object.assign(new Error(`${path}: HTTP 500`), { waar: 'unavailable' });
    return {};
  } });
  await h.settle();
  assert.equal(h.reads(), 1);
  const attemptsAt = [0];
  for (let minute = 2; minute <= 120; minute += 2) {
    const before = h.reads();
    await h.advance(2 * MINUTE);
    if (h.reads() > before) attemptsAt.push(minute);
  }
  assert.deepEqual(attemptsAt, [0, 2, 6, 14, 30, 60, 90, 120]);
  assert.equal(h.errors.length, attemptsAt.length, 'every failed cycle is still reported to the host');
  failing = false;
  await h.advance(30 * MINUTE);
  const recovered = h.reads();
  await h.advance(2 * MINUTE);
  assert.equal(h.reads(), recovered + 1, 'a successful cycle restores the normal pace');
  h.cleanup();
});

test('an expired Waar session stops the page until it is reloaded', async () => {
  const h = pacingHarness({ waar: async path => {
    throw Object.assign(new Error(`Session Waar expirée (${path})`), { waar: 'session' });
  } });
  await h.settle();
  assert.equal(h.reads(), 1);
  assert.equal(h.errors.length, 1);
  for (let i = 0; i < 40; i++) await h.advance(2 * MINUTE);
  h.document.hidden = true;
  await h.show();
  assert.equal(h.reads(), 1, 'no further read of Waar from this page');
  h.cleanup();
});

// Evaluates the page readers with a scripted fetch.
function readers(fetch) {
  const scope = vm.createContext({
    fetch, WAAR_CLIENT: 'wai-collector/9.9.9', location: { origin: 'https://waar.me' }, URL, URLSearchParams,
    AbortSignal, JOURNAL_PAGE_SIZE: 10, sourcePlayer: null,
    DOMParser: class { parseFromString(text) { return { text }; } },
    accountFrom: doc => doc.text === 'player' ? { id: 900001, name: 'Fixture' } : null
  });
  vm.runInContext(`${parsersSource}\nglobalThis.api = { fetchDocument, fetchJournalFragment, resolvePlayerName };`, scope);
  return scope.api;
}
const page = (url, text = 'player', status = 200) => ({ ok: status >= 200 && status < 300, status, url, text: async () => text });

test('every Waar page read by the collector declares the WAI client', async () => {
  const calls = [];
  const api = readers(async (path, options) => { calls.push({ path, options }); return page(`https://waar.me${path}`); });
  await api.fetchDocument('/armee', 900001);
  await api.fetchJournalFragment(10, 0);
  await api.resolvePlayerName({ id: 900001, name: null });
  assert.deepEqual(calls.map(call => call.path), ['/armee', '/journal_de_bord/plus_rm?number=10&rmOffset=10&rcOffset=0', '/profil/900001']);
  for (const call of calls) {
    assert.equal(call.options.headers['X-Waar-Client'], 'wai-collector/9.9.9');
    assert.equal(call.options.credentials, 'include');
    assert.equal(call.options.cache, 'no-store');
  }
  assert.ok(calls[2].options.signal, 'the profile lookup keeps its timeout');
});

test('the login page is reported as an expired session, other failures as unavailable', async () => {
  const kind = async (fetch, read = api => api.fetchDocument('/alliance', 900001)) => {
    try { await read(readers(fetch)); return 'ok'; } catch (error) { return error.waar ?? 'untagged'; }
  };
  assert.equal(await kind(async () => page('https://waar.me/login', 'login form')), 'session');
  assert.equal(await kind(async () => page('https://waar.me/login', 'login form'), api => api.fetchJournalFragment(0, 0)), 'session');
  assert.equal(await kind(async () => page('https://waar.me/alliance', 'error', 500)), 'unavailable');
  assert.equal(await kind(async () => page('https://waar.me/alliance', 'someone else')), 'unavailable');
  assert.equal(await kind(async () => { throw new TypeError('Failed to fetch'); }), 'unavailable');
  assert.equal(await kind(async () => page('https://example.org/login', 'player')), 'ok', 'only a same-origin login page counts');
  assert.equal(await kind(async () => page(undefined, 'player')), 'ok', 'a missing final URL is not a failure');
});
