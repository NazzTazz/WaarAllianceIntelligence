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
  const c=vm.createContext({GM,configuringAccess:false,document:{},navigator:{locks:{request:async(_,__,f)=>f({})}},accountFrom:()=>({id:900001}),accessAlliance:async()=>({id:900100}),window:{alert:m=>alerts.push(m)}});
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
test('le lecteur borne les discussions et ne suit aucune action de messagerie', () => {
  assert.equal(read(message({ author: 900001 }).repeat(20) + message()), null);
  assert.ok(!source.includes('leave_discussion'));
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
