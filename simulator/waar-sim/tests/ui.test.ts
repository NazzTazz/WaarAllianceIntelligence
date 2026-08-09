// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(async () => {
  const html = readFileSync('index.html', 'utf8');
  document.open();
  document.write(html);
  document.close();
  await import('../src/main');
});

describe('public simulator smoke test', () => {
  it('hydrates the maintainable UI and renders a seeded fight', () => {
    expect(document.querySelectorAll('#unit-table tr')).toHaveLength(4);
    expect(document.querySelectorAll('.weather-option')).toHaveLength(7);
    document.getElementById('run-one')?.click();
    expect(document.getElementById('result-badge')?.textContent).toBe('Combat unique');
    expect(document.getElementById('result')?.textContent).toContain('Pertes A');
  });

  it('recomputes the canonical NPC composition from population', () => {
    const npc = document.getElementById('b-npc') as HTMLInputElement;
    const population = document.getElementById('b-population') as HTMLInputElement;
    npc.click();
    population.value = '3001';
    population.dispatchEvent(new Event('input', { bubbles: true }));
    expect((document.getElementById('b-soldier') as HTMLInputElement).value).toBe('1801');
    expect((document.getElementById('b-knight') as HTMLInputElement).value).toBe('300');
  });
  it('renders the seven legacy weather SVG icons', () => {
    const icons = document.querySelectorAll('.weather-option svg.weather-icon');
    expect(icons).toHaveLength(7);
    icons.forEach(icon => {
      expect(icon.getAttribute('aria-label')).toBeTruthy();
      expect(icon.querySelector('path')?.getAttribute('d')).toBeTruthy();
    });
  });

  it('runs Monte Carlo in yielding batches and restores controls', async () => {
    vi.useFakeTimers();
    const iterations = document.getElementById('iterations') as HTMLInputElement;
    const button = document.getElementById('run-many') as HTMLButtonElement;
    const progress = document.getElementById('progress')!;
    iterations.value = '120';
    button.click();
    expect(button.disabled).toBe(true);
    expect(progress.classList.contains('on')).toBe(true);
    expect(document.getElementById('progress-text')?.textContent).not.toBe('100 %');
    await vi.runAllTimersAsync();
    expect(button.disabled).toBe(false);
    expect(progress.classList.contains('on')).toBe(false);
    expect(document.getElementById('progress-text')?.textContent).toBe('100 %');
    expect(document.getElementById('result-badge')?.textContent).toBe('120 simulations');
    vi.useRealTimers();
  });

});
