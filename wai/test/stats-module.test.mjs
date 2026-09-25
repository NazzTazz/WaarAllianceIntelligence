import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

test('detailed player charts render without Chart.js in the downloaded module realm', async () => {
  const dom = new JSDOM('<section id="stats"></section>');
  const { document } = dom.window;
  Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() { return this.classList.contains('wai-detail-chart-combats') ? 1060 : 0; },
  });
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
      army: [
        { at: '2026-09-24T12:00:00Z', offense: 90, defense: 70 },
        { at: '2026-09-25T12:00:00Z', offense: 100, defense: 80 },
      ],
      mining: [{ at: '2026-09-25T12:00:00Z', net: 12 }],
      combats: [{ bucket: today, wins: 2, losses: 1 }],
      combatEvents: [],
    }),
  });
  await new Promise(resolve => setTimeout(resolve, 0));

  assert.equal(root.querySelectorAll('.wai-detail-chart svg[role="img"]').length, 3);
  assert.equal(root.querySelectorAll('.wai-detail-army + svg polyline').length, 2);
  assert.equal(root.querySelectorAll('.wai-detail-chart-combats svg rect:not([fill="transparent"])').length, 2);
  const armySvg = root.querySelector('.wai-detail-army + svg');
  armySvg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 210 });
  armySvg.parentElement.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 230 });
  const hitArea = armySvg.querySelector('rect[pointer-events="all"]');
  hitArea.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, clientX: 588, clientY: 100 }));
  const armyTooltip = armySvg.parentElement.querySelector('.wai-detail-svg-tooltip');
  assert.equal(armyTooltip.hidden, false);
  assert.match(armyTooltip.textContent, /Offensive : 100.*Défensive : 80/s);
  const marker = armySvg.querySelector('line[stroke-dasharray]');
  assert.notEqual(marker.style.display, 'none');
  armySvg.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, clientX: 42, clientY: 100 }));
  assert.match(armyTooltip.textContent, /Offensive : 90.*Défensive : 70/s);
  armySvg.dispatchEvent(new dom.window.MouseEvent('pointerleave'));
  assert.equal(armyTooltip.hidden, true);
  assert.equal(marker.style.display, 'none');
  const combatSvg = root.querySelector('.wai-detail-chart-combats svg');
  assert.equal(combatSvg.getAttribute('viewBox'), '0 0 1042 240');
  const bars = [...combatSvg.querySelectorAll('rect:not([fill="transparent"])')];
  assert.equal(bars[0].getAttribute('width'), '14');
  assert.equal(bars[0].getAttribute('x'), bars[1].getAttribute('x'));
  combatSvg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1042, height: 240 });
  combatSvg.parentElement.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1060, height: 290 });
  combatSvg.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, clientX: 1030, clientY: 100 }));
  assert.match(combatSvg.parentElement.querySelector('.wai-detail-svg-tooltip').textContent, /Gagnés : 2.*Perdus : 1/s);
  assert.equal(root.querySelector('.wai-detail-content').hidden, false);
  assert.equal(root.querySelector('.wai-detail-army').parentElement.hidden, false);
  root.querySelector('.wai-range[data-period="14d"]').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(root.querySelectorAll('.wai-detail-chart svg[role="img"]').length, 3);
  assert.equal(root.querySelectorAll('.wai-detail-svg-tooltip').length, 3);
  controller.abort();
  assert.equal(root.childElementCount, 0);
  cleanup();
  dom.window.close();
});
