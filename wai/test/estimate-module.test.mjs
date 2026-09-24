import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import estimateModule from '../modules/estimate.mjs';

test('estimate view exposes only inferred quantities and an unfilled external simulator link', async () => {
  const dom = new JSDOM('<main id="root"></main>', { url: 'https://waar.me/profil/42' });
  const previousDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const root = dom.window.document.querySelector('#root');
    const calls = [];
    const cleanup = await estimateModule.mount({
      contractVersion: 3, root, signal: new AbortController().signal,
      playerId: 958, targetId: 42, close() {},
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
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(calls, [{ operation: 'calculate', options: {
      method: 'POST', body: { source_player_id: 958, target_id: 42 }
    } }]);
    assert.match(root.textContent, /Soldats\s*10/);
    assert.match(root.textContent, /Chevaliers\s*40/);
    assert.match(root.textContent, /Intervalle indicatif à 95 %/);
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
    cleanup();
    assert.equal(root.childElementCount, 0);
  } finally {
    globalThis.document = previousDocument;
    dom.window.close();
  }
});
