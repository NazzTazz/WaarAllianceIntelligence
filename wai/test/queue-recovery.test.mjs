import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const storage = fs.readFileSync(new URL('../src/runtime/storage-client.js', import.meta.url), 'utf8');
const application = fs.readFileSync(new URL('../src/runtime/application.js', import.meta.url), 'utf8');
const current = { source_player_id: 900001, alliance_key: 'id:900002', membership_revision: '1' };
const player = { id: 900001 }, alliance = { id: 900002, name: 'Fixture' };
const event = id => ({ kind: 'combat', event_id: id });
const queueKey = 'queue:900001';

function harness(items, { confirm = true, failBackup = false, switchDuringBackup = false } = {}) {
  const store = new Map([[queueKey, structuredClone(items)]]);
  let valid = true, failSend = false;
  const sent = [];
  const scope = vm.createContext({
    GM: {
      getValue: async (key, fallback) => structuredClone(store.get(key) ?? fallback),
      setValue: async (key, value) => {
        if (key.includes('legacy-backup') && failBackup) throw new Error('Storage unavailable');
        store.set(key, structuredClone(value));
        if (key.includes('legacy-backup') && switchDuringBackup) valid = false;
      }, notification() {}
    },
    window: { confirm: () => confirm }, QUEUE_KEY_PREFIX: 'queue', STATE_KEY_PREFIX: 'state', MAX_QUEUE: 4000,
    storageKey: (prefix, id) => `${prefix}:${id}`, now: () => '2026-09-17T00:00:00Z',
    renderWaiPanel() {}, decorateReportAcks: async () => {},
    valid: () => valid, context: current,
    transport: async payload => {
      sent.push(structuredClone(payload));
      if (failSend) throw new Error('HTTP 500');
      return { ok: true, results: payload.events.map(e => ({ event_id: e.event_id, status: 'ingested' })) };
    }
  });
  vm.runInContext(storage + application.slice(0, application.indexOf('  sourcePlayer = accountFrom(document);')) + `
    collectionContext = {...context};
    ensureRegistered = async () => {};
    sessionIdentityValid = () => valid();
    send = payload => transport(payload);
    globalThis.api = { recoverLegacyQueue, flush };
  `, scope);
  return { api: scope.api, store, sent, failSend: value => { failSend = value; } };
}

test('legacy lots survive HTTP 500, recover with confirmation and leave the queue only after ACK', async () => {
  const old = Array.from({ length: 58 }, (_, i) => event(`fixture:${i}`));
  const h = harness(old);
  await h.api.flush(player, alliance);
  assert.equal(h.sent.length, 0);
  assert.equal(await h.api.recoverLegacyQueue(player, alliance), true);
  const backup = [...h.store].find(([key]) => key.includes('legacy-backup'))[1];
  assert.equal(backup.items.length, 58);
  assert.equal(backup.items[0].collection_context, null);
  h.failSend(true);
  await assert.rejects(h.api.flush(player, alliance), /500/);
  assert.equal(h.store.get(queueKey).length, 58);
  h.failSend(false);
  await h.api.flush(player, alliance);
  assert.equal(h.store.get(queueKey).length, 0);
  assert.deepEqual(h.sent[1].collection_context, current);
  assert.deepEqual(h.sent[1].events, old);
});

test('recovery leaves different players, alliances, known revisions and server quarantines untouched', async () => {
  const items = [
    { event: event('compatible-legacy'), collection_context: { ...current, membership_revision: null } },
    { event: event('other-player'), collection_context: { ...current, source_player_id: 900003, membership_revision: null } },
    { event: event('other-alliance'), collection_context: { ...current, alliance_key: 'id:900004', membership_revision: null } },
    { event: event('old-revision'), collection_context: { ...current, membership_revision: '9' } },
    { event: event('quarantined'), collection_context: null, quarantined: true }
  ];
  const h = harness(items);
  await h.api.recoverLegacyQueue(player, alliance);
  await h.api.flush(player, alliance);
  assert.deepEqual(h.sent[0].events, [event('compatible-legacy')]);
  assert.deepEqual(h.store.get(queueKey), items.slice(1));
});

for (const options of [{ confirm: false }, { failBackup: true }, { switchDuringBackup: true }]) {
  test(`recovery preserves original queue on interruption ${JSON.stringify(options)}`, async () => {
    const old = [event('pending')], h = harness(old, options);
    if (options.confirm === false) assert.equal(await h.api.recoverLegacyQueue(player, alliance), false);
    else await assert.rejects(h.api.recoverLegacyQueue(player, alliance));
    assert.deepEqual(h.store.get(queueKey), old);
    assert.equal(h.sent.length, 0);
  });
}
