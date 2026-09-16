import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { webcrypto } from 'node:crypto';

const source = fs.readFileSync(new URL('../src/runtime/activation.js', import.meta.url), 'utf8');
test('failed challenge is cleared with only the declared GM permissions', async () => {
  const metadata = fs.readFileSync(new URL('../src/userscript.meta.js', import.meta.url), 'utf8');
  const store = new Map([['waar-alliance-intel:activation:v1:900001', {candidate:'a'.repeat(64),challenge:{state:'failed',expires_at:new Date(Date.now()+600000).toISOString()}}],['credential','old']]);
  const apis = {getValue:async k=>store.get(k),deleteValue:async k=>store.delete(k)};
  const GM = Object.fromEntries(Object.entries(apis).filter(([name])=>metadata.includes(`GM.${name}`)));
  const alerts=[];
  const c=vm.createContext({GM,CREDENTIAL_KEY:'credential',configuringAccess:false,document:{},navigator:{locks:{request:async(_,__,f)=>f({})}},accountFrom:()=>({id:900001}),accessAlliance:async()=>({id:900100}),window:{alert:m=>alerts.push(m)}});
  vm.runInContext(source+'\nglobalThis.run=activateWai;',c);
  await c.run();
  assert.equal(store.has('waar-alliance-intel:activation:v1:900001'),false);
  assert.equal(store.get('credential'),'old');
  assert.equal(alerts.length,1);assert.doesNotMatch(alerts[0],/not a function/);
});
const challenge = { challenge_id: '1'.repeat(32), expires_at: '2026-09-15T19:00:00.000Z' };
const code = '2'.repeat(32);
const body = `[WAI-ACTIVATION-V1]\nChallenge: ${challenge.challenge_id}\nCode: ${code}\nExpiration: ${challenge.expires_at}\nIgnorez ce message si vous n'avez pas demandé l'activation de WAI.`;
const context = vm.createContext({});
vm.runInContext(source + '\nglobalThis.proof = activationProof;', context);
function message({ author = 900099, content = body.replaceAll('\n', '<br>'), extra = '' } = {}) {
  return `<div class="dm-conversation"><div class="message"><div class="username"><a href="/profil/${author}">BotFixture</a></div><div class="bubble"><p>${content}</p></div>${extra}</div></div>`;
}
const read = html => context.proof(new JSDOM(html).window.document, challenge, 900099);
test('MP exact : id auteur, challenge, expiration et corps stricts', () => {
  assert.equal(read(message()), code);
  assert.equal(read(message({ author: 900001 })), null);
  assert.equal(read(message({ content: body.replace(challenge.challenge_id, '3'.repeat(32)).replaceAll('\n', '<br>') })), null);
  assert.equal(read(message({ content: body.replace(challenge.expires_at, '2026-09-15T19:01:00.000Z').replaceAll('\n', '<br>') })), null);
});
test('citations, liens, HTML injecté, transfert et plusieurs codes sont refusés', () => {
  for (const wrapper of ['blockquote', 'a', 'script', 'span']) assert.equal(read(message({ content: `<${wrapper}>${body}</${wrapper}>` })), null);
  assert.equal(read(message({ content: 'Transféré : ' + body.replaceAll('\n', '<br>') })), null);
  assert.equal(read(message() + message({ content: body.replace(code, '4'.repeat(32)).replaceAll('\n', '<br>') })), null);
});
test('le lecteur borne les discussions et ignore les liens de suppression dans le MP', () => {
  assert.equal(read(message({ author: 900001 }).repeat(20) + message()), null);
  assert.equal(read(message({ content: body.replaceAll('\n', '<br>') + '<a href="/messages/leave_discussion/900123">Supprimer</a>' })), null);
});

test('refus automatique : candidat séparé, credential actif conservé et aucun token dans le corps', async () => {
  const old = 'a'.repeat(64), store = new Map([['credential', old]]), calls = [], alerts = [];
  const c = vm.createContext({
    crypto: webcrypto, navigator: { locks: { request: async (_key, _options, callback) => callback({}) } },
    accountFrom: () => ({ id: 900001 }), accessAlliance: async () => ({ id: 900100 }),
    document: {}, configuringAccess: false, CREDENTIAL_KEY: 'credential', CLIENT_VERSION: 'fixture',
    window: { alert: message => alerts.push(message) },
    GM: { getValue: async (key, fallback) => store.get(key) ?? fallback, setValue: async (key, value) => store.set(key, value),
      xmlHttpRequest: options => { calls.push(options); options.onload({ status: 403, responseText: JSON.stringify({ ok: false, error: { message: 'Refus fixture' } }) }); } }
  });
  vm.runInContext(source + '\nglobalThis.run = activateWai;', c);
  await c.run();
  assert.equal(store.get('credential'), old);
  assert.equal(calls.length, 1);
  const candidate = calls[0].headers.Authorization.slice(7);
  assert.match(candidate, /^[0-9a-f]{64}$/); assert.notEqual(candidate, old);
  assert.ok(!calls[0].data.includes(candidate));
  assert.equal(store.get('waar-alliance-intel:activation:v1:900001').candidate, candidate);
  assert.deepEqual(alerts, ['Refus fixture']);
});

function automaticFixture({ refusal, beforeLock, changeAccount = false, hidden = false, requestStates = [], registrationErrors = [], confirmErrors = [], manual = false, duringWait, cleanup = false, cleanupFailure = false, saveFailure = false } = {}) {
  const dom = new JSDOM('<main></main>', { url: 'https://waar.me/', pretendToBeVisual: true });
  const store = new Map([['credential', 'a'.repeat(64)]]), calls = [], states = [], waits = [], alerts = [];
  let registrations = 0;
  const deletions = [];
  let deleted = false;
  dom.window.HTMLDialogElement.prototype.showModal = function() {};
  dom.window.HTMLDialogElement.prototype.close = function() {};
  const pending = { challenge_id: '1'.repeat(32), bot_player_id: 900099, expires_at: new Date(Date.now()+600000).toISOString(), state: 'sent' };
  let reloads = 0, playerId = 900001;
  Object.defineProperty(dom.window.document, 'hidden', { get: () => hidden });
  const proof = body.replace(challenge.expires_at, pending.expires_at);
  const c = vm.createContext({
    crypto: webcrypto, URL, AbortSignal, DOMParser: dom.window.DOMParser,
    document: dom.window.document, location: { origin: 'https://waar.me' },
    navigator: { locks: { request: async (_key, options, callback) => { assert.equal(options.ifAvailable, manual ? true : undefined); beforeLock?.(store); return callback({}); } } },
    accountFrom: () => ({ id: playerId }), accessAlliance: async () => ({ id: null }),
    configuringAccess: false, accessPaused: false, waiStatus: null, CREDENTIAL_KEY: 'credential', CLIENT_VERSION: 'fixture',
    credentialPromise: Promise.resolve('a'.repeat(64)), norm: value => String(value ?? '').trim(),
    blockWaiAccess: () => {},
    renderWaiPanel: model => states.push(model.connection),
    window: { alert: message => { if (!manual) assert.fail('No alert during automatic activation'); alerts.push(message); }, location: { reload: () => reloads++ }, setTimeout: (callback, ms) => {
      assert.equal(ms, 30000); waits.push(ms); duringWait?.({ store, dom, context: c }); callback();
    } },
    fetch: async path => {
      if (path !== '/messages') {
        assert.equal(path, '/messages/leave_discussion/900123');
        assert.ok(store.get('credential:900001'), 'credential must be saved before cleanup');
        assert.ok(registrations > 0, 'server registration must precede cleanup');
        deletions.push(path);
        if (cleanupFailure) throw new Error('Network unavailable');
        deleted = true;
      }
      if (changeAccount) playerId = 900002;
      let html = deleted ? '' : message({ content: proof.replaceAll('\n', '<br>') });
      if (cleanup && !deleted) html = html.replace('class="dm-conversation"', 'class="dm-conversation" id="discussion-900123"').replace('<div class="message">', '<span class="dm-count">1</span><a class="dm-action" title="Quitter cette discussion" href="/messages/leave_discussion/900123"></a><div class="message">');
      return { ok: true, url: 'https://waar.me/messages', text: async () => html };
    },
    registerInstallation: async () => {
      registrations++;
      const error = registrationErrors.shift();
      if (error) throw Object.assign(new Error('Configuration'), error);
      return { source_player_id: 900001, alliance_key: 'solo:900001' };
    },
    GM: {
      getValue: async (k, fallback) => store.get(k) ?? fallback,
      setValue: async (k, value) => { if (saveFailure && k === 'credential:900001') throw new Error('Storage unavailable'); return store.set(k, value); }, deleteValue: async k => store.delete(k),
      xmlHttpRequest: options => {
        calls.push(options);
        if (!manual) {
          assert.equal(dom.window.document.querySelector('dialog'), null);
          assert.equal(states.at(-1).status, 'configuring');
        }
        const error = options.url.endsWith('/confirm') && confirmErrors.shift();
        if (error) { options.onload({ status: error.status, responseText: JSON.stringify({ error }) }); return; }
        const data = options.url.endsWith('/request') ? {...pending,state:requestStates.shift() ?? pending.state} : { ok: true, source_player_id: 900001, alliance_key: 'solo:900001' };
        options.onload({ status: refusal ? 403 : 200, responseText: JSON.stringify(refusal ? {error:refusal} : {ok:true,...data}) });
      }
    }
  });
  vm.runInContext(source+'\nglobalThis.resume=resumePendingActivation; globalThis.needs=needsAutomaticActivation; globalThis.run=()=>activateWai({automatic:'+!manual+'});',c);
  return { run: c.run, resume: c.resume, needs: c.needs, store, calls, states, waits, alerts, deletions, registrations: () => registrations, reloads: () => reloads, show: () => { hidden = false; dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange')); }, close: () => dom.window.close() };
}

const membershipPending = { status: 503, code: 'configuration', serverCode: 'membership_pending' };

test('fresh page resumes confirmed activation automatically without a new MP', async () => {
  const f = automaticFixture({ registrationErrors: [membershipPending] });
  try {
    f.store.set('waar-alliance-intel:activation:v1:900001', {
      candidate: 'b'.repeat(64), challenge: { ...challenge, bot_player_id: 900099, state: 'sent' },
      confirmed: { source_player_id: 900001, alliance_key: 'solo:900001' }
    });
    assert.equal(await f.resume(), true);
    assert.equal(f.calls.length, 0);
    assert.equal(f.registrations(), 2);
    assert.equal(f.store.get('credential:900001'), 'b'.repeat(64));
    assert.equal(f.reloads(), 1);
  } finally { f.close(); }
});

test('only rejected legacy credentials trigger migration; policy refusal and individual revocation stay refused', async () => {
  const f = automaticFixture();
  try {
    assert.equal(await f.needs({ code: 'auth', status: 403, serverCode: 'forbidden_scope' }), true);
    assert.equal(await f.needs({ code: 'auth', status: 401 }), true);
    assert.equal(await f.needs({ code: 'auth', status: 403, serverCode: 'activation_account_blocked' }), false);
    f.store.set('credential:900001', 'b'.repeat(64));
    assert.equal(await f.needs({ code: 'auth', status: 401 }), false);
    assert.equal(await f.needs({ code: 'auth', status: 403, serverCode: 'forbidden_scope' }), false);
  } finally { f.close(); }
});

for (const scenario of [
  { name: 'success', options: {}, deleted: 1, saved: true },
  { name: 'server revocation', options: { registrationErrors: [{ code: 'auth', status: 401 }] }, deleted: 0, saved: false },
  { name: 'storage failure', options: { saveFailure: true }, deleted: 0, saved: false },
  { name: 'cleanup network failure', options: { cleanupFailure: true }, deleted: 1, saved: true }
]) test(`MP cleanup ordering: ${scenario.name}`, async () => {
  const f = automaticFixture({ cleanup: true, ...scenario.options });
  try {
    await f.run();
    assert.equal(f.deletions.length, scenario.deleted);
    assert.equal(f.store.has('credential:900001'), scenario.saved);
    assert.equal(f.reloads(), scenario.saved ? 1 : 0);
    assert.equal(f.store.has('waar-alliance-intel:activation:v1:900001:cleanup'), Boolean(scenario.options.cleanupFailure));
  } finally { f.close(); }
});

test('cleanup refuses unrelated messages, replies, ambiguous targets and foreign delete URLs', () => {
  const c = vm.createContext({ norm: value => String(value ?? '').trim() });
  vm.runInContext(source + '\nglobalThis.target=activationCleanupTarget;', c);
  const html = message().replace('class="dm-conversation"', 'class="dm-conversation" id="discussion-900123"')
    .replace('<div class="message">', '<span class="dm-count">1</span><a class="dm-action" title="Quitter cette discussion" href="/messages/leave_discussion/900123"></a><div class="message">');
  const target = markup => { const dom = new JSDOM(markup); try { return c.target(dom.window.document, { ...challenge, bot_player_id: 900099 }); } finally { dom.window.close(); } };
  assert.equal(target(html), '/messages/leave_discussion/900123');
  for (const unsafe of [html + html, html.replace('dm-count">1', 'dm-count">2'), html.replace('/profil/900099', '/profil/900098'), html.replace('href="/messages/leave', 'href="https://evil.example/messages/leave'), html.replace('discussion-900123', 'discussion-900124'), html.replace('class="bubble"', 'class="message"'), html.replace(challenge.challenge_id, '3'.repeat(32))]) assert.equal(target(unsafe), null);
});
for (const manual of [false, true]) {
  test(`post-confirmation membership wait completes without another MP or confirmation (manual=${manual})`, async () => {
    const f = automaticFixture({ manual, registrationErrors: [membershipPending] });
    try {
      await f.run();
      assert.deepEqual(f.calls.map(call => call.url.split('/').at(-1)), ['request','confirm']);
      assert.equal(f.registrations(), 2);
      assert.deepEqual(f.waits, [30000]);
      assert.deepEqual(f.alerts, []);
      assert.equal(f.reloads(), 1);
      assert.notEqual(f.store.get('credential:900001'), 'a'.repeat(64));
      assert.equal(f.store.has('waar-alliance-intel:activation:v1:900001'), false);
    } finally { f.close(); }
  });
}

test('confirmation retries the same proof after shared-worker contention', async () => {
  const f = automaticFixture({ confirmErrors: [{status:503,code:'membership_pending',message:'Configuration'}] });
  try {
    await f.run();
    assert.deepEqual(f.calls.map(call => call.url.split('/').at(-1)), ['request','confirm','confirm']);
    assert.equal(f.calls[1].data, f.calls[2].data);
    assert.equal(f.reloads(), 1);
    assert.deepEqual(f.waits, [30000]);
  } finally { f.close(); }
});

test('closing a pending finalization preserves the confirmed candidate, resumable after MP expiry', async () => {
  const f = automaticFixture({ manual: true, registrationErrors: [membershipPending], duringWait: ({dom}) => dom.window.document.querySelector('dialog button').click() });
  try {
    await f.run();
    assert.equal(f.reloads(), 0);
    assert.equal(f.store.has('credential:900001'), false);
    const pending = f.store.get('waar-alliance-intel:activation:v1:900001');
    assert.equal(pending.confirmed.source_player_id, 900001);
    assert.ok(!JSON.stringify(pending).includes('"code"'));
    pending.challenge.expires_at = new Date(0).toISOString();
    await f.run();
    assert.deepEqual(f.calls.map(call => call.url.split('/').at(-1)), ['request','confirm']);
    assert.equal(f.store.get('credential:900001'), pending.candidate);
    assert.equal(f.reloads(), 1);
  } finally { f.close(); }
});

test('membership wait is bounded and preserves the previous credential and confirmed candidate', async () => {
  const f = automaticFixture({ manual: true, registrationErrors: Array(6).fill(membershipPending) });
  try {
    await f.run();
    assert.equal(f.registrations(), 6); assert.equal(f.waits.length, 5);
    assert.equal(f.reloads(), 0); assert.deepEqual(f.alerts, []);
    assert.equal(f.store.get('credential'), 'a'.repeat(64));
    assert.equal(f.store.has('credential:900001'), false);
    assert.ok(f.store.get('waar-alliance-intel:activation:v1:900001').confirmed);
    assert.equal(f.states.at(-1).status, 'configuration_error');
  } finally { f.close(); }
});

test('revocation during finalization is terminal and never commits the candidate', async () => {
  const f = automaticFixture({ registrationErrors: [{status:401,code:'auth'}] });
  try {
    await f.run();
    assert.equal(f.registrations(), 1); assert.equal(f.waits.length, 0);
    assert.equal(f.store.has('credential:900001'), false);
    assert.equal(f.states.at(-1).status, 'auth_required');
  } finally { f.close(); }
});

test('account change during membership wait never commits the former player credential', async () => {
  const f = automaticFixture({ registrationErrors: [membershipPending], duringWait: ({context}) => { context.accountFrom = () => ({id:900002}); } });
  try {
    await f.run();
    assert.equal(f.registrations(), 1); assert.equal(f.reloads(), 0);
    assert.equal(f.store.has('credential:900001'), false);
    assert.equal(f.store.has('credential:900002'), false);
  } finally { f.close(); }
});

test('automatic MP proof commits a verified solo credential without dialog or player action', async () => {
  const f = automaticFixture();
  try {
    await f.run();
    assert.deepEqual(f.calls.map(call => call.url.split('/').at(-1)), ['request','confirm']);
    assert.equal(f.store.get('credential'), 'a'.repeat(64));
    assert.match(f.store.get('credential:900001'), /^[0-9a-f]{64}$/);
    assert.notEqual(f.store.get('credential:900001'), 'a'.repeat(64));
    assert.equal(f.reloads(), 1);
  } finally { f.close(); }
});

test('automatic onboarding replaces a cached failed challenge and finishes without a click', async () => {
  const f = automaticFixture();
  f.store.set('waar-alliance-intel:activation:v1:900001',{candidate:'c'.repeat(64),challenge:{state:'failed',expires_at:new Date(Date.now()+600000).toISOString()}});
  try {
    await f.run();
    assert.deepEqual(f.calls.map(call=>call.url.split('/').at(-1)),['request','confirm']);
    assert.notEqual(f.calls[0].headers.Authorization,'Bearer '+'c'.repeat(64));
    assert.equal(f.reloads(),1);
  } finally { f.close(); }
});

for (const state of ['failed','expired']) {
  test(`automatic onboarding renews a ${state} challenge returned by the server`, async () => {
    const f = automaticFixture({requestStates:[state,'sent']});
    try {
      await f.run();
      assert.deepEqual(f.calls.map(call=>call.url.split('/').at(-1)),['request','request','confirm']);
      assert.notEqual(f.calls[0].headers.Authorization,f.calls[1].headers.Authorization);
      assert.equal(f.reloads(),1);
    } finally { f.close(); }
  });
}

test('automatic renewal is bounded if the replacement challenge also fails', async () => {
  const f = automaticFixture({requestStates:['failed','failed']});
  try {
    await f.run();
    assert.equal(f.calls.length,2);
    assert.equal(f.reloads(),0);
    assert.equal(f.store.get('credential'),'a'.repeat(64));
    assert.equal(f.states.at(-1).status,'configuration_error');
  } finally { f.close(); }
});

test('uncertain delivery is confirmed without requesting another MP', async () => {
  const f = automaticFixture({requestStates:['uncertain']});
  try {
    await f.run();
    assert.deepEqual(f.calls.map(call=>call.url.split('/').at(-1)),['request','confirm']);
    assert.equal(f.reloads(),1);
  } finally { f.close(); }
});

test('automatic refusal stays in panel, preserves credential and is cached across reloads', async () => {
  const f = automaticFixture({refusal:{code:'activation_alliance_denied',message:'Alliance non autorisée'}});
  try {
    await f.run(); await f.run();
    assert.equal(f.calls.length, 1);
    assert.equal(f.states.at(-1).status, 'auth_required');
    assert.equal(f.states.at(-1).message, 'Alliance non autorisée');
    assert.equal(f.store.get('credential'), 'a'.repeat(64));
  } finally { f.close(); }
});

test('an activation completed in another tab reloads without requesting another MP', async () => {
  const f = automaticFixture({beforeLock:store=>store.set('credential:900001','b'.repeat(64))});
  try {
    await f.run();
    assert.equal(f.calls.length, 0);
    assert.equal(f.reloads(), 1);
  } finally { f.close(); }
});

test('account switch during automatic mailbox reading never saves credentials', async () => {
  const f = automaticFixture({changeAccount:true});
  try {
    await f.run();
    assert.equal(f.store.get('credential'), 'a'.repeat(64));
    assert.equal(f.calls.length, 1);
    assert.equal(f.reloads(), 0);
    assert.equal(f.states.at(-1).status, 'configuration_error');
  } finally { f.close(); }
});

test('hidden tab releases the lock and resumes when visible without requiring a click', async () => {
  const f = automaticFixture({hidden:true});
  try {
    await f.run();
    assert.equal(f.calls.length,0);
    f.show();
    for (let i=0;i<50 && !f.reloads();i++) await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(f.reloads(),1);
    assert.equal(f.calls.length,2);
  } finally { f.close(); }
});
