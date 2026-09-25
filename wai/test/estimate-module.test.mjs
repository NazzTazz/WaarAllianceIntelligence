import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import estimateModule from '../modules/estimate.mjs';

test('estimate view exposes only inferred quantities and an unfilled external simulator link', async () => {
  const dom = new JSDOM(`<article class="carte-jdb" waar-type="rc"><table><thead><tr>
    <th>Joueur</th><th><img src="/img/soldat.png"></th><th><img src="/img/lancier.png"></th>
    <th><img src="/img/archer.png"></th><th><img src="/img/chevalier.png"></th>
    </tr></thead></table></article>
    <article class="carte-jdb" waar-type="rm"><div class="toast-header"><strong><a href="/profil/42">Cible</a></strong></div></article>
    <aside id="wai-panel"><div class="wai-panel-body"><section id="root" class="wai-contextual-module" hidden></section></div></aside>`, { url: 'https://waar.me/journal_de_bord' });
  const previousDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const root = dom.window.document.querySelector('#root');
    const calls = [];
    const cleanup = await estimateModule.mount({
      contractVersion: 3, root, signal: new AbortController().signal,
      playerId: 958,
      async request(operation, options) {
        calls.push({ operation, options });
        return { ok: true, target_id: 42, target: { name: 'Cible' }, source_spy_report_id: 9,
          estimate: { composition: { soldats: 10, lanciers: 20, archers: 30, chevaliers: 40 },
            confidence: 'moyenne', valid_at: '2026-09-24T00:00:00Z',
            confidence_interval: { level: 0.95, bounds: { soldats: { minimum: 5, maximum: 16 } } },
            evidence: { combats: 2, spy_observed_at: '2026-09-24T00:00:00Z',
              combats_detail: [{ report_id: 11, observed_at: '2026-09-25T00:00:00Z' },
                { report_id: 10, observed_at: '2026-09-23T00:00:00Z' }] } } };
      }
    });
    assert.equal(calls.length, 0);
    root.ownerDocument.querySelector('.wai-report-estimate-action').click();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(calls, [{ operation: 'calculate', options: {
      method: 'POST', body: { source_player_id: 958, target_id: 42 }
    } }]);
    assert.match(root.textContent, /Soldats.*10/s);
    assert.match(root.textContent, /Chevaliers.*40/s);
    assert.equal(root.querySelector('.wai-estimate-unit-icon img')?.getAttribute('src'), '/img/soldat.png');
    assert.equal(root.querySelectorAll('.wai-estimate-unit-icon img').length, 4);
    assert.equal(root.querySelector('.wai-estimate-form'), null);
    assert.equal(root.querySelector('.wai-estimate-change'), null);
    assert.equal(root.querySelector('.wai-estimate-evidence').open, false);
    assert.equal(root.querySelector('.wai-estimate-evidence summary').textContent, 'Sources et observation');
    assert.equal(root.hidden, false);
    assert.equal(root.querySelector('.wai-estimate-header strong')?.textContent, 'Calcul d’armée');
    assert.match(root.textContent, /indicatif à 95 %/);
    assert.match(root.textContent, /5\s*–\s*16/);
    assert.match(root.textContent, /Rapport n°11/);
    assert.match(root.textContent, /Rapport n°10/);
    assert.match(root.textContent, /espionnage n°9/i);
    assert.match(root.textContent, /24\/09\/2026/);
    assert.match(root.textContent, /25\/09\/2026/);
    assert.doesNotMatch(root.textContent, /ratio|victoire|défaite|pertes prévues/i);
    const link = root.querySelector('a[href*="sim.waar-tools.fr"]');
    assert.equal(link.href, 'https://sim.waar-tools.fr/');
    assert.equal(link.search, '');
    root.querySelector('.wai-estimate-close').click();
    assert.equal(root.hidden, true);
    cleanup();
    assert.equal(root.childElementCount, 0);
    assert.equal(dom.window.document.querySelector('.wai-report-estimate-action'), null);
  } finally {
    globalThis.document = previousDocument;
    dom.window.close();
  }
});

test('an already installed sidebar host keeps its contextual click during rollout', async () => {
  const dom = new JSDOM('<main id="root"></main>', { url: 'https://waar.me/journal_de_bord' });
  const root = dom.window.document.querySelector('#root');
  const requests = [];
  let closed = false;
  const cleanup = await estimateModule.mount({
    contractVersion: 3, root, signal: new AbortController().signal,
    playerId: 958, targetId: 42, close() { closed = true; },
    async request(operation, options) {
      requests.push({ operation, options });
      return { ok: true, target_id: 42, estimate: null, reason: 'Preuves insuffisantes' };
    }
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(requests[0].options.body.target_id, 42);
  assert.match(root.textContent, /Preuves insuffisantes/);
  root.querySelector('.wai-estimate-close').click();
  assert.equal(closed, true);
  cleanup();
  dom.window.close();
});
