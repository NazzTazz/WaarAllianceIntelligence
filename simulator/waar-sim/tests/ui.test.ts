// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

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
});
