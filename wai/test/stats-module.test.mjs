import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

test('detailed player charts render without Chart.js in the downloaded module realm', async () => {
  const dom = new JSDOM('<section id="stats"></section>');
  const { document } = dom.window;
  const context = vm.createContext({
    document,
    window: {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  });
  const source = readFileSync(new URL('../modules/stats.mjs', import.meta.url), 'utf8');
  vm.runInContext(source.replace('export default module;', 'globalThis.statsModule = module;'), context);
  assert.equal(context.window.Chart, undefined);

  const controller = new AbortController();
  const root = document.querySelector('#stats');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const cleanup = await context.statsModule.mount({
    contractVersion: 3,
    root,
    signal: controller.signal,
    playerName: 'Joueur Fixture',
    close: () => {},
    requestDetail: async () => ({
      period: { key: '7d', bucketCount: 7, granularity: 'day' },
      army: [{ at: '2026-09-25T12:00:00Z', offense: 100, defense: 80 }],
      mining: [{ at: '2026-09-25T12:00:00Z', net: 12 }],
      combats: [{ bucket: today, wins: 2, losses: 1 }],
      combatEvents: [],
    }),
  });
  await new Promise(resolve => setTimeout(resolve, 0));

  assert.equal(root.querySelectorAll('.wai-detail-chart svg[role="img"]').length, 3);
  assert.equal(root.querySelectorAll('.wai-detail-army + svg polyline').length, 2);
  assert.equal(root.querySelectorAll('.wai-detail-chart-combats svg rect').length, 2);
  assert.equal(root.querySelector('.wai-detail-content').hidden, false);
  assert.equal(root.querySelector('.wai-detail-army').parentElement.hidden, false);
  root.querySelector('.wai-range[data-period="14d"]').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(root.querySelectorAll('.wai-detail-chart svg[role="img"]').length, 3);
  controller.abort();
  assert.equal(root.childElementCount, 0);
  cleanup();
  dom.window.close();
});
