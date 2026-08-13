// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(async () => {
  history.replaceState({}, '', '?a-bonus=1.08&a-barracks-level=10&a-boost=1&a-morale=1.1');
  const html = readFileSync('index.html', 'utf8');
  document.open();
  document.write(html);
  document.close();
  await import('../src/main');
});

describe('test d’interface du simulateur public', () => {
  it('présente les deux camps et les seuls réglages autorisés', () => {
    expect(document.getElementById('a-soldier')).toBeTruthy();
    expect(document.getElementById('b-soldier')).toBeTruthy();
    expect(document.getElementById('a-morale')).toBeTruthy();
    expect(document.getElementById('a-barracks')).toBeTruthy();
    expect(document.getElementById('a-boost')).toBeTruthy();
    expect(document.getElementById('run')).toBeTruthy();
    expect(document.getElementById('iterations')).toBeNull();
    expect(document.getElementById('seed')).toBeNull();
    expect(document.querySelectorAll('.weather-option')).toHaveLength(0);
  });

  it('démarre avec deux armées vides hors lien WAI', () => {
    for (const id of ['a-soldier', 'a-lancer', 'a-archer', 'a-knight', 'b-soldier', 'b-lancer', 'b-archer', 'b-knight']) {
      expect((document.getElementById(id) as HTMLInputElement).value).toBe('0');
    }
  });

  it('honore le multiplicateur exact, le moral et le boost transmis par WAI', () => {
    expect((document.getElementById('a-morale') as HTMLInputElement).value).toBe('1.1');
    expect((document.getElementById('a-boost') as HTMLInputElement).checked).toBe(true);
    expect(document.getElementById('context-note')?.textContent).toContain('caserne A ×1.080');
  });

  it('recalcule la composition PNJ à partir de la population', () => {
    const npc = document.getElementById('b-npc') as HTMLInputElement;
    const population = document.getElementById('b-population') as HTMLInputElement;
    npc.click();
    population.value = '3001';
    population.dispatchEvent(new Event('input', { bubbles: true }));
    expect((document.getElementById('b-soldier') as HTMLInputElement).value).toBe('1801');
    expect((document.getElementById('b-lancer') as HTMLInputElement).value).toBe('900');
    expect((document.getElementById('b-knight') as HTMLInputElement).value).toBe('300');
  });

  it('lance les simulations parallèles pour toutes les météos', async () => {
    vi.useFakeTimers();
    const button = document.getElementById('run') as HTMLButtonElement;
    button.click();
    expect(button.disabled).toBe(true);
    await vi.runAllTimersAsync();
    expect(button.disabled).toBe(false);
    expect(document.getElementById('result-badge')?.textContent).toContain('combats');
    const resultText = document.getElementById('result')?.textContent ?? '';
    expect(resultText).toContain('Résultats par météo');
    expect(resultText).toContain('Attaque A');
    expect(resultText).toContain('Défense A');
    expect(resultText).toContain('Attaque B estimée');
    expect(resultText).toContain('Défense B estimée');
    expect(document.querySelectorAll('.weather-row:not(.header)')).toHaveLength(11);
    vi.useRealTimers();
  });
});
