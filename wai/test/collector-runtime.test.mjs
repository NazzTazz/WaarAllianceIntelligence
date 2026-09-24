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
    host, document: {}, sourcePlayer: null, sourceAlliance: null, sourceArmy: null,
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
